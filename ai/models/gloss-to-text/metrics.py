import torch
import sacrebleu

def calculate_accuracy(logits, targets):
    preds = torch.argmax(logits, dim=-1)
    mask = (targets != 0)
    return ((preds == targets) & mask).sum().item() / mask.sum().item()

def calculate_bleu(logits, targets, vocab):
    preds = torch.argmax(logits, dim=-1).tolist()
    trgs = targets.tolist()

    cand_sentences, ref_sentences = [], []

    for p, t in zip(preds, trgs):
        # Convert IDs to words, skipping PAD, SOS, EOS
        p_w = " ".join([vocab.index2word[i] for i in p if i not in [0, 1, 2]])
        t_w = " ".join([vocab.index2word[i] for i in t if i not in [0, 1, 2]])

        # SacreBLEU expects a list of candidates and a list of list of references
        cand_sentences.append(p_w if p_w.strip() else "")
        ref_sentences.append([t_w])

    # Use the specific corpus_bleu function from the module
    score = sacrebleu.corpus_bleu(cand_sentences, ref_sentences)

    # Return score as a decimal (0.0 to 1.0)
    return score.score / 100.0
