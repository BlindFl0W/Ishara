import torch

def calculate_accuracy(logits, targets):
    preds = torch.argmax(logits, dim=-1)
    mask = (targets != 0)
    return ((preds == targets) & mask).sum().item() / mask.sum().item()
