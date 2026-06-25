# -*- coding: utf-8 -*-
"""
conformer_model.py — Single Responsibility: the Sign Language Conformer
neural network architecture and its CTC decoding logic.

Public API
----------
SignLanguageConformer
    The full Conformer model (output_size = vocab_size + 1, blank at index 0).

ctc_greedy_decode(logits, idx2word, blank_id=0)
    CTC greedy decoding → (gloss_string, blank_ratio).

run_inference_on_chunk(features, model, idx2word)
    Run the Conformer on a single normalised (T, 172) feature array.
    Returns (gloss_string, blank_ratio).
"""

import math
import logging

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

logger = logging.getLogger(__name__)

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"


# ── Positional Encoding ───────────────────────────────────────────────────────

class PositionalEncoding(nn.Module):
    def __init__(self, d_model: int, dropout: float = 0.1, max_len: int = 5000):
        super().__init__()
        self.dropout = nn.Dropout(p=dropout)
        pe = torch.zeros(max_len, 1, d_model)
        position = torch.arange(max_len).unsqueeze(1)
        div_term = torch.exp(
            torch.arange(0, d_model, 2) * (-math.log(10000.0) / d_model)
        )
        pe[:, 0, 0::2] = torch.sin(position * div_term)
        pe[:, 0, 1::2] = torch.cos(position * div_term)
        self.register_buffer("pe", pe)

    def forward(self, x):
        return self.dropout(x + self.pe[:x.size(0)])


# ── Convolutional Subsampling (4× time reduction) ─────────────────────────────

class ConvSubsampling(nn.Module):
    """Two stride-2 Conv1d layers → 4× time reduction."""

    def __init__(self, input_dim: int, output_dim: int):
        super().__init__()
        self.conv1 = nn.Conv1d(input_dim, output_dim, kernel_size=3, stride=2, padding=1)
        self.conv2 = nn.Conv1d(output_dim, output_dim, kernel_size=3, stride=2, padding=1)
        self.act   = nn.SiLU()

    def forward(self, x):
        x = x.permute(0, 2, 1)
        x = self.act(self.conv1(x))
        x = self.act(self.conv2(x))
        return x.permute(0, 2, 1)

    @staticmethod
    def compute_output_length(L):
        L = ((L - 1) // 2) + 1
        L = ((L - 1) // 2) + 1
        if isinstance(L, torch.Tensor):
            return L.clamp(min=1)
        return max(int(L), 1)


# ── Multi-Head Self-Attention ─────────────────────────────────────────────────

class MultiHeadSelfAttention(nn.Module):
    def __init__(self, d_model: int, num_heads: int, dropout: float = 0.1):
        super().__init__()
        assert d_model % num_heads == 0
        self.d_k       = d_model // num_heads
        self.num_heads = num_heads
        self.W_q = nn.Linear(d_model, d_model)
        self.W_k = nn.Linear(d_model, d_model)
        self.W_v = nn.Linear(d_model, d_model)
        self.W_o = nn.Linear(d_model, d_model)
        self.dropout = nn.Dropout(dropout)

    def forward(self, x, mask=None):
        B, T, _ = x.shape
        q = self.W_q(x).view(B, T, self.num_heads, self.d_k).transpose(1, 2)
        k = self.W_k(x).view(B, T, self.num_heads, self.d_k).transpose(1, 2)
        v = self.W_v(x).view(B, T, self.num_heads, self.d_k).transpose(1, 2)
        scores = torch.matmul(q, k.transpose(-2, -1)) / math.sqrt(self.d_k)
        if mask is not None:
            scores = scores.masked_fill(~mask, torch.finfo(scores.dtype).min)
        attn    = self.dropout(F.softmax(scores, dim=-1))
        context = torch.matmul(attn, v).transpose(1, 2).contiguous().view(B, T, -1)
        return self.W_o(context)


# ── Conformer Conv Module ─────────────────────────────────────────────────────

class ConformerConvModule(nn.Module):
    def __init__(self, d_model: int, kernel_size: int, dropout: float):
        super().__init__()
        self.norm        = nn.LayerNorm(d_model)
        self.pointwise_1 = nn.Conv1d(d_model, d_model * 2, kernel_size=1)
        self.glu         = nn.GLU(dim=1)
        self.depthwise   = nn.Conv1d(
            d_model, d_model, kernel_size, padding=kernel_size // 2, groups=d_model
        )
        self.inner_norm  = nn.LayerNorm(d_model)
        self.silu        = nn.SiLU()
        self.pointwise_2 = nn.Conv1d(d_model, d_model, kernel_size=1)
        self.dropout     = nn.Dropout(dropout)

    def _conv_inner(self, x, pad_mask=None):
        x = self.norm(x).permute(0, 2, 1)
        x = self.glu(self.pointwise_1(x))
        x = self.depthwise(x)
        x = self.inner_norm(x.permute(0, 2, 1)).permute(0, 2, 1)
        x = self.dropout(self.pointwise_2(self.silu(x)))
        if pad_mask is not None:
            x = x.masked_fill(~pad_mask.unsqueeze(1), 0.0)
        return x.permute(0, 2, 1)

    def forward_residual(self, x, pad_mask=None):
        return self._conv_inner(x, pad_mask)


# ── Stochastic Depth ──────────────────────────────────────────────────────────

class DropPath(nn.Module):
    def __init__(self, drop_prob: float = 0.0):
        super().__init__()
        self.drop_prob = drop_prob

    def forward(self, x):
        if not self.training or self.drop_prob == 0.0:
            return x
        keep  = 1 - self.drop_prob
        shape = (x.shape[0],) + (1,) * (x.ndim - 1)
        rt    = torch.rand(shape, dtype=x.dtype, device=x.device)
        rt    = torch.floor(rt + keep)
        return x * rt / keep


# ── Conformer Block ───────────────────────────────────────────────────────────

class ConformerBlock(nn.Module):
    def __init__(self, d_model, num_heads, conv_kernel_size, dropout, drop_path_rate=0.0):
        super().__init__()
        self.ffn1_norm = nn.LayerNorm(d_model)
        self.ffn1 = nn.Sequential(
            nn.Linear(d_model, d_model * 4), nn.SiLU(), nn.Dropout(dropout),
            nn.Linear(d_model * 4, d_model), nn.Dropout(dropout),
        )
        self.attn_norm  = nn.LayerNorm(d_model)
        self.attention  = MultiHeadSelfAttention(d_model, num_heads, dropout)
        self.conv_module = ConformerConvModule(d_model, conv_kernel_size, dropout)
        self.ffn2_norm  = nn.LayerNorm(d_model)
        self.ffn2 = nn.Sequential(
            nn.Linear(d_model, d_model * 4), nn.SiLU(), nn.Dropout(dropout),
            nn.Linear(d_model * 4, d_model), nn.Dropout(dropout),
        )
        self.final_norm = nn.LayerNorm(d_model)
        self.dropout    = nn.Dropout(dropout)
        self.drop_path  = DropPath(drop_path_rate)

    def forward(self, x, attn_mask=None, pad_mask=None):
        x = x + self.drop_path(0.5 * self.ffn1(self.ffn1_norm(x)))
        x = x + self.drop_path(self.attention(self.attn_norm(x), attn_mask))
        x = x + self.drop_path(self.conv_module.forward_residual(x, pad_mask))
        x = x + self.drop_path(0.5 * self.ffn2(self.ffn2_norm(x)))
        return self.dropout(self.final_norm(x))


# ── Full Conformer Model ──────────────────────────────────────────────────────

class SignLanguageConformer(nn.Module):
    """Full Conformer — output_size = vocab_size + 1 (blank at index 0)."""

    def __init__(self, vocab_size: int, cfg: dict):
        super().__init__()
        d, h   = cfg["d_model"], cfg["num_heads"]
        do, k  = cfg["dropout"], cfg["conv_kernel_size"]
        self.output_size = vocab_size + 1

        self.input_proj  = nn.Sequential(nn.Linear(cfg["input_dim"], d), nn.LayerNorm(d))
        self.subsampling = ConvSubsampling(d, d)
        self.pos_encoding = PositionalEncoding(d, do)

        dpr_max = cfg.get("stochastic_depth_rate", 0.0)
        dpr = [dpr_max * i / max(cfg["num_layers"] - 1, 1) for i in range(cfg["num_layers"])]
        self.blocks = nn.ModuleList([
            ConformerBlock(d, h, k, do, drop_path_rate=dpr[i])
            for i in range(cfg["num_layers"])
        ])
        self.classifier = nn.Sequential(
            nn.LayerNorm(d), nn.Linear(d, d * 4), nn.SiLU(),
            nn.Dropout(do), nn.Linear(d * 4, self.output_size),
        )

    def forward(self, x, input_lengths=None):
        x = self.input_proj(x)
        if input_lengths is not None:
            pre_mask = torch.arange(x.shape[1], device=x.device).unsqueeze(0).lt(
                input_lengths.unsqueeze(1)
            )
            x = x.masked_fill(~pre_mask.unsqueeze(-1), 0.0)

        x     = self.subsampling(x)
        T_sub = x.shape[1]

        sub_len = attn_mask = pad_mask = None
        if input_lengths is not None:
            sub_len  = ConvSubsampling.compute_output_length(input_lengths)
            pad_mask = torch.arange(T_sub, device=x.device).unsqueeze(0).lt(
                sub_len.unsqueeze(1)
            )
            attn_mask = pad_mask.unsqueeze(1).unsqueeze(2)

        x = self.pos_encoding(x.permute(1, 0, 2)).permute(1, 0, 2)

        for block in self.blocks:
            x = block(x, attn_mask=attn_mask, pad_mask=pad_mask)

        return self.classifier(x), sub_len


# ── CTC Greedy Decode ─────────────────────────────────────────────────────────

def ctc_greedy_decode(
    logits: torch.Tensor,
    idx2word: dict,
    blank_id: int = 0,
) -> tuple[str, float]:
    """
    CTC greedy decoding.

    Returns (decoded_gloss_string, blank_ratio).
    """
    preds      = torch.argmax(logits, dim=-1).squeeze(0)  # (T,)
    total      = preds.numel()
    n_blank    = (preds == blank_id).sum().item()
    blank_ratio = n_blank / max(total, 1)

    collapsed = preds.unique_consecutive()
    tokens    = collapsed[collapsed != blank_id].tolist()

    words = []
    for idx in tokens:
        word = idx2word.get(idx, "<unk>")
        if word not in ("<blank>", "<unk>"):
            words.append(word)

    return " ".join(words), blank_ratio


# ── Inference Helper ──────────────────────────────────────────────────────────

def run_inference_on_chunk(
    features: np.ndarray,
    model: nn.Module,
    idx2word: dict,
) -> tuple[str, float]:
    """
    Run the Conformer on a single normalised feature chunk.

    Parameters
    ----------
    features : np.ndarray, shape (T, 172)
    model    : SignLanguageConformer (eval mode, on DEVICE)
    idx2word : index → word mapping

    Returns
    -------
    (gloss_string, blank_ratio)
    """
    x       = torch.from_numpy(features).unsqueeze(0).to(DEVICE)  # (1, T, 172)
    lengths = torch.tensor([features.shape[0]], dtype=torch.long, device=DEVICE)

    with torch.no_grad():
        logits, _ = model(x, lengths)

    return ctc_greedy_decode(logits, idx2word, blank_id=0)
