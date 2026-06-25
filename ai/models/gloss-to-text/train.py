import os
import torch
import torch.nn as nn
from torch.utils.data import DataLoader
from torch.cuda.amp import autocast, GradScaler

from gloss_dataset import Vocabulary, load_gloss_text_pairs, collate_fn
from models import GlossToTextTransformer
from metrics import calculate_accuracy, calculate_bleu
from plot_history import plot_metrics

def translate_gloss(model, gloss_sentence, g_vocab, t_vocab, device, max_len=50):
    model.eval()

    tokens = g_vocab.tokenize_encoder(gloss_sentence)
    src_indexes = torch.tensor(tokens).unsqueeze(0).to(device)

    trg_indexes = [t_vocab.word2index["<SOS>"]]

    with torch.no_grad():
        for i in range(max_len):
            trg_tensor = torch.tensor(trg_indexes).unsqueeze(0).to(device)

            output = model(src_indexes, trg_tensor)

            pred_token = output.argmax(2)[:, -1].item()

            trg_indexes.append(pred_token)

            if pred_token == t_vocab.word2index["<EOS>"]:
                break

    translated_words = [t_vocab.index2word[idx] for idx in trg_indexes if idx not in [0, 1, 2]]
    return " ".join(translated_words)

def main():
    pairs = load_gloss_text_pairs()
    
    # Can also slice if testing with fewer data, but kept as is from original script
    # except we do the slice in train_data and val_data creation

    g_vocab, t_vocab = Vocabulary("Gloss"), Vocabulary("Text")
    for g, t in pairs:
        g_vocab.add_sentence(g)
        t_vocab.add_sentence(t)

    print(f"Text vocabulary size: {t_vocab.n_words}")

    # Using the slices provided in original script
    train_data = [(g_vocab.tokenize_encoder(g), t_vocab.tokenize_decoder(t)) for g, t in pairs[0:5000]]
    val_data = [(g_vocab.tokenize_encoder(g), t_vocab.tokenize_decoder(t)) for g, t in pairs[5000:7500]]

    train_loader = DataLoader(train_data, batch_size=16, shuffle=True, collate_fn=collate_fn)
    val_loader = DataLoader(val_data, batch_size=16, collate_fn=collate_fn)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = GlossToTextTransformer(g_vocab.n_words, t_vocab.n_words).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=1e-4)
    criterion = nn.CrossEntropyLoss(ignore_index=0)
    scaler = GradScaler()

    history = {
        'train_loss': [], 'train_acc': [], 'train_bleu': [],
        'val_loss': [], 'val_acc': [], 'val_bleu': []
    }
    best_val_loss = float('inf')
    num_epochs = 20

    for epoch in range(num_epochs):
        # --- TRAINING PHASE ---
        model.train()
        t_loss, t_acc, t_bleu = 0, 0, 0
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
            t_acc += calculate_accuracy(logits, tgt_out) # Track accuracy
            t_bleu += calculate_bleu(logits, tgt_out, t_vocab)

        # --- VALIDATION PHASE ---
        model.eval()
        v_loss, v_acc, v_bleu = 0, 0, 0
        with torch.no_grad():
            for src, tgt in val_loader:
                src, tgt = src.to(device), tgt.to(device)
                tgt_in, tgt_out = tgt[:, :-1], tgt[:, 1:]

                logits = model(src, tgt_in)
                loss = criterion(logits.reshape(-1, logits.size(-1)), tgt_out.reshape(-1))

                v_loss += loss.item()
                v_acc += calculate_accuracy(logits, tgt_out) # Track accuracy
                v_bleu += calculate_bleu(logits, tgt_out, t_vocab)

        # --- PRINT SUMMARY ---
        n_train = len(train_loader)
        n_val = len(val_loader)
        history['train_loss'].append(t_loss/n_train)
        history['train_acc'].append(t_acc/n_train)
        history['val_loss'].append(v_loss/n_val)
        history['val_acc'].append(v_acc/n_val)

        checkpoint_dir = 'checkpoints'
        if not os.path.exists(checkpoint_dir):
            os.makedirs(checkpoint_dir)

        torch.save(model.state_dict(), os.path.join(checkpoint_dir, f"epoch_{epoch+1}.pth"))

        if (v_loss/n_val) < best_val_loss:
            best_val_loss = v_loss/n_val
            torch.save(model.state_dict(), os.path.join(checkpoint_dir, "best_model.pth"))
            print(f"--> Saved new best model to {checkpoint_dir}!")

        print(f"Epoch {epoch+1}")
        print(f"TRAIN | Loss: {t_loss/n_train:.3f} | Acc: {t_acc/n_train:.4f} | BLEU: {t_bleu/n_train:.4f}")
        print(f"VAL   | Loss: {v_loss/n_val:.3f} | Acc: {v_acc/n_val:.4f} | BLEU: {v_bleu/n_val:.4f}")
        print("-" * 60)

    plot_metrics(history)

    # Testing
    print("Evaluating samples...")
    glosses = [(sample_gloss, sample_text) for sample_gloss, sample_text in pairs[5000:5040]]
    counter = 0
    for sample_gloss, sample_text in glosses:
        prediction = translate_gloss(model, sample_gloss, g_vocab, t_vocab, device)
        counter += 1
        print(f"Input Gloss: {sample_gloss}")
        print(f"Real Arabic: {sample_text}")
        print(f"Model Pred:  {prediction}")
        print("----------------------------")
    print(counter)

if __name__ == "__main__":
    main()
