import torch

def translate(model, gloss, g_vocab, t_vocab, device):
    model.eval()
    tokens = g_vocab.tokenize_encoder(gloss)
    src = torch.tensor(tokens).unsqueeze(0).to(device)
    trg = [t_vocab.word2index["<SOS>"]]
    
    for _ in range(50):
        trg_t = torch.tensor(trg).unsqueeze(0).to(device)
        with torch.no_grad():
            out = model(src, trg_t)
        pred = out.argmax(2)[:, -1].item()
        trg.append(pred)
        if pred == t_vocab.word2index["<EOS>"]: break
        
    return " ".join([t_vocab.index2word[i] for i in trg if i not in [0,1,2]])
