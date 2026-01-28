import torch
import torch.nn as nn
from torch.amp import autocast, GradScaler
from torch.utils.data import DataLoader
from tqdm.auto import tqdm
import os
from metrics import calculate_wer


def train(model: nn.Module, train_loader: DataLoader, dev_loader: DataLoader, epochs: int = 20, grad_accum_steps: int = 2, lr: float = 0.0001, save_dir: str = "checkpoints"):
    # Clear GPU cache/memory before starting training
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
        torch.cuda.ipc_collect()
        torch.cuda.synchronize()  # Ensure all operations complete before proceeding
    
    # --- 1. Static Setup ---
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model.to(device)
    max_lr = lr
    clip_value = 1.0  # Prevents exploding gradients

    # Initialize core tools
    scaler = GradScaler(device)  # For Mixed Precision
    criterion = nn.CTCLoss(blank=0, zero_infinity=True)
    optimizer = torch.optim.AdamW(model.parameters(), lr=max_lr)

    # FIX: Calculate actual optimizer steps per epoch (accounting for gradient accumulation)
    # With grad_accum_steps=2 and 10 batches, we only call optimizer.step() 5 times per epoch
    optimizer_steps_per_epoch = len(train_loader) // grad_accum_steps
    
    # Scheduler: Adjusts LR every OPTIMIZER step (not every batch)
    scheduler = torch.optim.lr_scheduler.OneCycleLR(
        optimizer, 
        max_lr=max_lr, 
        steps_per_epoch=optimizer_steps_per_epoch,  # Fixed: use actual optimizer steps
        epochs=epochs
    )

    # Create save directory if it doesn't exist
    os.makedirs(save_dir, exist_ok=True)

    # Initialize history tracking
    history = {
        'train_loss': [],
        'train_acc': [],
        'train_wer': [],
        'val_loss': [],
        'val_acc': [],
        'val_wer': []
    }

    # --- 2. Training Loop ---
    for epoch in range(epochs):
        model.train()
        total_train_loss = 0
        train_correct_sentences = 0
        train_total_sentences = 0
        train_wer_metrics = {
            'total_words': 0,
            'total_errors': 0,
            'total_substitutions': 0,
            'total_insertions': 0,
            'total_deletions': 0
        }
        
        optimizer.zero_grad()  # Zero gradients at start of epoch
        
        pbar = tqdm(train_loader, desc=f"Epoch {epoch+1}")
        for batch_idx, batch in enumerate(pbar):
            inputs, labels, label_lengths = batch
            inputs = inputs.to(device, non_blocking=True)
            labels = labels.to(device, non_blocking=True)
            label_lengths = label_lengths.to(device, non_blocking=True)

            # A. Forward Pass with Mixed Precision
            with autocast(device):
                outputs = model(inputs) # (Batch, Time, Classes)
                
                # Prep lengths and log_probs for CTC
                input_lengths = torch.full((inputs.size(0),), outputs.size(1), dtype=torch.long, device=device)
                log_probs = torch.nn.functional.log_softmax(outputs, dim=2).permute(1, 0, 2)
                
                loss = criterion(log_probs, labels, input_lengths, label_lengths)
                loss = loss / grad_accum_steps

            # B. Backward Pass with Scaling
            scaler.scale(loss).backward()

            # C. Update Weights (Gradient Accumulation)
            if (batch_idx + 1) % grad_accum_steps == 0:
                # Unscale gradients before clipping
                scaler.unscale_(optimizer)
                torch.nn.utils.clip_grad_norm_(model.parameters(), clip_value)
                
                # IMPORTANT: optimizer.step() MUST come before scheduler.step()
                scaler.step(optimizer)
                scaler.update()
                scheduler.step()  # Now correctly after optimizer.step()
                optimizer.zero_grad()

            total_train_loss += loss.item() * grad_accum_steps
            
            # Calculate training accuracy and WER (on accumulated batch)
            with torch.no_grad():
                # Greedy CTC Decoding for accuracy
                preds = torch.argmax(outputs, dim=2) # (Batch, Time)
                
                for i in range(preds.size(0)):
                    # Logic: Get unique consecutive elements, then filter out the blank (0)
                    p = preds[i].unique_consecutive()
                    decoded_pred = p[p != 0].tolist()
                    
                    # FIX: Use label_lengths to get true label (not filtering by !=0)
                    length = label_lengths[i].item()
                    truth = labels[i][:length].tolist()
                    
                    if decoded_pred == truth:
                        train_correct_sentences += 1
                    train_total_sentences += 1
                
                # Calculate WER for this batch (now with label_lengths parameter)
                batch_wer = calculate_wer(outputs, labels, label_lengths, blank_id=0)
                train_wer_metrics['total_words'] += batch_wer['total_words']
                train_wer_metrics['total_errors'] += batch_wer['total_errors']
                train_wer_metrics['total_substitutions'] += batch_wer['total_substitutions']
                train_wer_metrics['total_insertions'] += batch_wer['total_insertions']
                train_wer_metrics['total_deletions'] += batch_wer['total_deletions']
            
            pbar.set_postfix({"loss": loss.item() * grad_accum_steps, "lr": optimizer.param_groups[0]['lr']})
        
        # Calculate training metrics
        avg_train_loss = total_train_loss / len(train_loader)
        train_acc = (train_correct_sentences / train_total_sentences) * 100 if train_total_sentences > 0 else 0.0
        train_wer = train_wer_metrics['total_errors'] / train_wer_metrics['total_words'] if train_wer_metrics['total_words'] > 0 else 1.0
        
        # Store training history
        history['train_loss'].append(avg_train_loss)
        history['train_acc'].append(train_acc)
        history['train_wer'].append(train_wer)

        # --- 3. Validation ---
        model.eval()
        val_correct_sentences = 0
        val_total_sentences = 0
        total_val_loss = 0
        val_wer_metrics = {
            'total_words': 0,
            'total_errors': 0,
            'total_substitutions': 0,
            'total_insertions': 0,
            'total_deletions': 0
        }
        
        with torch.no_grad():
            for batch in dev_loader:
                inputs, labels, label_lengths = batch
                inputs = inputs.to(device, non_blocking=True)
                labels = labels.to(device, non_blocking=True)
                label_lengths = label_lengths.to(device, non_blocking=True)
                
                with autocast(device):
                    outputs = model(inputs)
                    
                    # Calculate validation loss
                    input_lengths = torch.full((inputs.size(0),), outputs.size(1), dtype=torch.long, device=device)
                    log_probs = torch.nn.functional.log_softmax(outputs, dim=2).permute(1, 0, 2)
                    val_loss = criterion(log_probs, labels, input_lengths, label_lengths)
                    total_val_loss += val_loss.item()
                
                # Greedy CTC Decoding: Argmax -> Remove Duplicates -> Remove Blanks
                preds = torch.argmax(outputs, dim=2) # (Batch, Time)
                
                for i in range(preds.size(0)):
                    # Logic: Get unique consecutive elements, then filter out the blank (0)
                    p = preds[i].unique_consecutive()
                    decoded_pred = p[p != 0].tolist()
                    
                    # FIX: Use label_lengths to get true label (not filtering by !=0)
                    length = label_lengths[i].item()
                    truth = labels[i][:length].tolist()
                    
                    if decoded_pred == truth:
                        val_correct_sentences += 1
                    val_total_sentences += 1
                
                # Calculate WER for this batch (now with label_lengths parameter)
                batch_wer = calculate_wer(outputs, labels, label_lengths, blank_id=0)
                val_wer_metrics['total_words'] += batch_wer['total_words']
                val_wer_metrics['total_errors'] += batch_wer['total_errors']
                val_wer_metrics['total_substitutions'] += batch_wer['total_substitutions']
                val_wer_metrics['total_insertions'] += batch_wer['total_insertions']
                val_wer_metrics['total_deletions'] += batch_wer['total_deletions']

        # Calculate validation metrics
        avg_val_loss = total_val_loss / len(dev_loader)
        val_acc = (val_correct_sentences / val_total_sentences) * 100 if val_total_sentences > 0 else 0.0
        val_wer = val_wer_metrics['total_errors'] / val_wer_metrics['total_words'] if val_wer_metrics['total_words'] > 0 else 1.0
        
        # Store validation history
        history['val_loss'].append(avg_val_loss)
        history['val_acc'].append(val_acc)
        history['val_wer'].append(val_wer)
        
        # Print epoch summary
        print(f"--- Epoch {epoch+1} Summary ---")
        print(f"Train: Loss {avg_train_loss:.4f} | Acc: {train_acc:.2f}% | WER: {train_wer:.4f}")
        print(f"Val:   Loss {avg_val_loss:.4f} | Acc: {val_acc:.2f}% | WER: {val_wer:.4f}")
        
        # Save model after each epoch
        checkpoint_path = os.path.join(save_dir, f"epoch_{epoch+1}.pt")
        torch.save({
            'epoch': epoch + 1,
            'model_state_dict': model.state_dict(),
            'optimizer_state_dict': optimizer.state_dict(),
            'scheduler_state_dict': scheduler.state_dict(),
            'train_loss': avg_train_loss,
            'train_acc': train_acc,
            'train_wer': train_wer,
            'val_loss': avg_val_loss,
            'val_acc': val_acc,
            'val_wer': val_wer,
            'history': history
        }, checkpoint_path)
        print(f"Model saved to {checkpoint_path}")
    
    return history