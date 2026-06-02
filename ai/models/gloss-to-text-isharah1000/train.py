import os
import torch
import torch.nn as nn
from torch.utils.data import DataLoader
from torch.cuda.amp import autocast, GradScaler
from metrics import calculate_accuracy

def train(model: nn.Module, train_loader: DataLoader, val_loader: DataLoader, epochs: int = 20, lr: float = 1e-4, save_dir: str = "checkpoints"):
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model.to(device)
    
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr)
    criterion = nn.CrossEntropyLoss(ignore_index=0)
    scaler = GradScaler()

    history = {'train_loss': [], 'train_acc': [], 'val_loss': [], 'val_acc': []}
    best_v_loss = float('inf')

    if not os.path.exists(save_dir): 
        os.makedirs(save_dir)

    for epoch in range(epochs):
        model.train()
        t_loss, t_acc = 0, 0
        for src, tgt in train_loader:
            src, tgt = src.to(device), tgt.to(device)
            tgt_in, tgt_out = tgt[:, :-1], tgt[:, 1:]
            
            optimizer.zero_grad()
            with autocast():
                logits = model(src, tgt_in)
                loss = criterion(logits.reshape(-1, logits.size(-1)), tgt_out.reshape(-1))
            
            scaler.scale(loss).backward()
            scaler.step(optimizer)
            scaler.update()
            
            t_loss += loss.item()
            t_acc += calculate_accuracy(logits, tgt_out)

        model.eval()
        v_loss, v_acc = 0, 0
        with torch.no_grad():
            for src, tgt in val_loader:
                src, tgt = src.to(device), tgt.to(device)
                tgt_in, tgt_out = tgt[:, :-1], tgt[:, 1:]
                
                with autocast():
                    logits = model(src, tgt_in)
                    loss = criterion(logits.reshape(-1, logits.size(-1)), tgt_out.reshape(-1))
                v_loss += loss.item()
                v_acc += calculate_accuracy(logits, tgt_out)

        # Record History
        n_t, n_v = len(train_loader), len(val_loader)
        history['train_loss'].append(t_loss/n_t)
        history['train_acc'].append(t_acc/n_t)
        history['val_loss'].append(v_loss/n_v)
        history['val_acc'].append(v_acc/n_v)
        
        avg_v_loss = v_loss/n_v

        # Save Checkpoints
        torch.save(model.state_dict(), os.path.join(save_dir, f"epoch_{epoch+1}.pth"))
        
        if avg_v_loss < best_v_loss:
            best_v_loss = avg_v_loss
            torch.save(model.state_dict(), os.path.join(save_dir, "best_model.pth"))

        print(f"Epoch {epoch+1:02d} | Train Loss: {t_loss/n_t:.3f} | Val Loss: {avg_v_loss:.3f} | Val Acc: {v_acc/n_v:.4f}")
    
    return history
