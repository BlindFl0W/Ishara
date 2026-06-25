import os
import torch
from torch.nn.utils.rnn import pad_sequence

class Vocabulary:
    def __init__(self, name):
        self.name = name
        self.word2index = {"<PAD>": 0, "<SOS>": 1, "<EOS>": 2, "<UNK>": 3}
        self.index2word = {0: "<PAD>", 1: "<SOS>", 2: "<EOS>", 3: "<UNK>"}
        self.n_words = 4

    def add_sentence(self, sentence):
        for word in sentence.split():
            self.add_word(word)

    def add_word(self, word):
        if word not in self.word2index:
            self.word2index[word] = self.n_words
            self.index2word[self.n_words] = word
            self.n_words += 1

    def tokenize_decoder(self, sentence):
        return [self.word2index["<SOS>"]] + \
               [self.word2index.get(word, self.word2index["<UNK>"]) for word in sentence.split()] + \
               [self.word2index["<EOS>"]]  
               
    def tokenize_encoder(self, sentence):
        return [self.word2index.get(word, self.word2index["<UNK>"]) for word in sentence.split()]

def load_pairs(file_path):
    """Loads (Gloss, Text) pairs from Isharah SI format."""
    pairs = []
    if not os.path.exists(file_path):
        print(f"⚠️ Warning: File not found {file_path}")
        return []
    with open(file_path, 'r', encoding='utf-8') as f:
        next(f) # Skip header line
        for line in f:
            parts = line.strip().split('|')
            if len(parts) >= 3:
                gloss = parts[1]
                text = parts[2]
                pairs.append((gloss, text))
    return pairs

def collate_fn(batch):
    src = pad_sequence([torch.tensor(i[0]) for i in batch], batch_first=True, padding_value=0)
    tgt = pad_sequence([torch.tensor(i[1]) for i in batch], batch_first=True, padding_value=0)
    return src, tgt
