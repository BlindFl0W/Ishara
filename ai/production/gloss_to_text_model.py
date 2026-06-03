# -*- coding: utf-8 -*-
"""
gloss_to_text_model.py — Single Responsibility: the Gloss-to-Text Transformer
architecture and its autoregressive translation inference.

Public API
----------
Vocabulary
    Holds word2index / index2word mappings with <UNK> fallback tokenisation.

GlossToTextTransformer
    Lightweight 2-layer, 2-head seq2seq Transformer (d_model=256).

translate_glosses(gloss_string, model, g_vocab, t_vocab, max_len=50)
    Translate a space-separated gloss string into natural text.
    Returns the decoded string (empty string if model is None or input is empty).
"""

import math
import logging

import torch
import torch.nn as nn

logger = logging.getLogger(__name__)

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"


# ── Vocabulary ────────────────────────────────────────────────────────────────

class Vocabulary:
    def __init__(self, name: str, word2index: dict, index2word: dict, n_words: int):
        self.name       = name
        self.word2index = word2index
        self.index2word = index2word
        self.n_words    = n_words

    def tokenize_encoder(self, sentence: str) -> list[int]:
        unk_idx = self.word2index.get("<UNK>", 3)
        return [self.word2index.get(word, unk_idx) for word in sentence.split()]


# ── Positional Encoding (batch-first) ────────────────────────────────────────

class PositionalEncoding(nn.Module):
    def __init__(self, d_model: int, max_len: int = 150):
        super().__init__()
        pe       = torch.zeros(max_len, d_model)
        position = torch.arange(0, max_len, dtype=torch.float).unsqueeze(1)
        div_term = torch.exp(
            torch.arange(0, d_model, 2).float() * (-math.log(10000.0) / d_model)
        )
        pe[:, 0::2] = torch.sin(position * div_term)
        pe[:, 1::2] = torch.cos(position * div_term)
        self.register_buffer("pe", pe.unsqueeze(0))  # (1, max_len, d_model)

    def forward(self, x):
        return x + self.pe[:, :x.size(1), :]


# ── Gloss-to-Text Transformer ─────────────────────────────────────────────────

class GlossToTextTransformer(nn.Module):
    def __init__(
        self,
        gloss_vocab_size: int,
        text_vocab_size: int,
        d_model: int = 256,
        nhead: int = 2,
        num_layers: int = 2,
    ):
        super().__init__()
        self.d_model  = d_model
        self.gloss_emb = nn.Embedding(gloss_vocab_size, d_model)
        self.text_emb  = nn.Embedding(text_vocab_size,  d_model)
        self.pos_enc   = PositionalEncoding(d_model)
        self.transformer = nn.Transformer(
            d_model=d_model, nhead=nhead,
            num_encoder_layers=num_layers, num_decoder_layers=num_layers,
            batch_first=True, dropout=0.1,
        )
        self.generator = nn.Linear(d_model, text_vocab_size)

    def forward(self, src, tgt):
        src_mask     = (src == 0)
        tgt_pad_mask = (tgt == 0)
        tgt_mask     = self.transformer.generate_square_subsequent_mask(
            tgt.size(1)
        ).to(src.device)
        src_emb = self.pos_enc(self.gloss_emb(src) * math.sqrt(self.d_model))
        tgt_emb = self.pos_enc(self.text_emb(tgt)  * math.sqrt(self.d_model))
        output  = self.transformer(
            src_emb, tgt_emb,
            tgt_mask=tgt_mask,
            src_key_padding_mask=src_mask,
            tgt_key_padding_mask=tgt_pad_mask,
        )
        return self.generator(output)


# ── Inference ─────────────────────────────────────────────────────────────────

def translate_glosses(
    gloss_string: str,
    model: GlossToTextTransformer,
    g_vocab: Vocabulary,
    t_vocab: Vocabulary,
    max_len: int = 50,
) -> str:
    """
    Translate a space-separated gloss string into natural text using greedy
    autoregressive decoding.

    Returns an empty string if the model or vocabs are not loaded, or if
    the input gloss string is empty.
    """
    if not gloss_string or not gloss_string.strip():
        return ""
    if model is None or g_vocab is None or t_vocab is None:
        logger.warning("translate_glosses called with unloaded model/vocab — returning input.")
        return gloss_string

    model.eval()
    tokens = g_vocab.tokenize_encoder(gloss_string)
    src    = torch.tensor(tokens).unsqueeze(0).to(DEVICE)

    sos_idx = t_vocab.word2index.get("<SOS>", 1)
    eos_idx = t_vocab.word2index.get("<EOS>", 2)
    trg     = [sos_idx]

    for _ in range(max_len):
        trg_t = torch.tensor(trg).unsqueeze(0).to(DEVICE)
        with torch.no_grad():
            out = model(src, trg_t)
        pred = out.argmax(2)[:, -1].item()
        trg.append(pred)
        if pred == eos_idx:
            break

    # Filter out special tokens: <PAD>=0, <SOS>=1, <EOS>=2, <UNK>=3
    special = {0, 1, 2, 3}
    result  = " ".join([t_vocab.index2word[i] for i in trg if i not in special])
    return result
