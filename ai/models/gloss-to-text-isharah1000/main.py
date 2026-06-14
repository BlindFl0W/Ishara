import os
import random
import torch
from torch.utils.data import DataLoader

from gloss_dataset import load_pairs, Vocabulary, collate_fn
from models import GlossToTextTransformer
from train import train
from inference import translate

def main():
    base_path = "/kaggle/input/datasets/ziadnasser19/isharah1000/Annotations/Annotations/isharah1000/SI"

    # 1. Data Loading
    train_raw = load_pairs(os.path.join(base_path, "test.txt"))
    val_raw   = load_pairs(os.path.join(base_path, "dev.txt"))
    
    print(f"🚀 Loaded {len(train_raw)} training samples. Validating on {len(val_raw)} samples.")

    # 2. Build Vocab
    g_vocab, t_vocab = Vocabulary("Gloss"), Vocabulary("Text")
    for g, t in train_raw + val_raw:
        g_vocab.add_sentence(g)
        t_vocab.add_sentence(t)

    # 3. Prepare DataLoaders
    train_set = [(g_vocab.tokenize_encoder(g), t_vocab.tokenize_decoder(t)) for g, t in train_raw]
    val_set   = [(g_vocab.tokenize_encoder(g), t_vocab.tokenize_decoder(t)) for g, t in val_raw]

    train_loader = DataLoader(train_set, batch_size=32, shuffle=True, collate_fn=collate_fn)
    val_loader   = DataLoader(val_set,   batch_size=32, collate_fn=collate_fn)

    # 4. Model Init
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = GlossToTextTransformer(g_vocab.n_words, t_vocab.n_words).to(device)

    # 5. Training
    print("Starting Training...")
    history = train(model, train_loader, val_loader, epochs=20, lr=1e-4, save_dir="checkpoints")

    # 6. Inference Test
    print("\n--- INFERENCE ON DEV SET ---")
    if val_raw:
        for i in range(10):
            g, r = val_raw[random.randint(0, len(val_raw)-1)]
            p = translate(model, g, g_vocab, t_vocab, device)
            print(f"Input Gloss: {g}\nGround Truth: {r}\nModel Pred:   {p}\n" + "-"*30)
    else:
        print("No validation data available for inference test.")

if __name__ == "__main__":
    main()
