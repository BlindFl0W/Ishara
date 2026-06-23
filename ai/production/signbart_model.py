# -*- coding: utf-8 -*-
"""
signbart_model.py — Single Responsibility: the SignBart sign language recognition
architecture, its keypoint normalization helpers, and inference logic.

Architecture: BART-style encoder-decoder Transformer that takes X and Y coordinate
sequences of 83 body keypoints separately, encodes the X stream, decodes using the
Y stream as the target, and classifies via masked mean-pooling over the decoder output.

Public API
----------
SignBart
    The full SignBart model (num_classes = 100 ASL top-k glosses).

run_signbart_inference(keypoints, model, idx2gloss, max_frames=128)
    Run SignBart on a single raw (T, 83, 2) keypoint array.
    Returns the predicted ASL gloss string, or "" on failure.

Normalization helpers (also used by video_processor):
    compute_bbox_with_margin(kps_flat, margin=0.05)
    advanced_part_normalize(keypoints)
    split_xy(keypoints)
"""

import math
import logging

import numpy as np
import torch
import torch.nn as nn

logger = logging.getLogger(__name__)

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"

# ── Keypoint index constants ───────────────────────────────────────────────────
# These select which MediaPipe landmarks to keep for each body part.
# Must match exactly what was used during training.

# 8 Pose landmarks (subset of MediaPipe Pose's 33 landmarks)
POSE_INDICES = [11, 12, 13, 14, 15, 16, 23, 24]

# 33 Face Mesh landmarks (subset of MediaPipe Face Mesh's 468 landmarks)
FACE_INDICES = [
    0, 13, 14, 17, 37, 39, 40, 61, 78, 80, 81, 82, 84, 87, 88, 91, 95,
    146, 178, 181, 185, 191, 267, 269, 270, 291, 308, 310, 311, 312, 314, 317, 318,
]

# Total: 8 Pose + 33 Face + 21 Left Hand + 21 Right Hand = 83 keypoints
# Layout: [0:8] Pose | [8:41] Face | [41:62] Left Hand | [62:83] Right Hand


# ── Normalization helpers ──────────────────────────────────────────────────────

def compute_bbox_with_margin(kps_flat: np.ndarray, margin: float = 0.05):
    """
    Compute bounding box of valid (non-zero) keypoints with a percentage margin.

    Parameters
    ----------
    kps_flat : np.ndarray, shape (N, 2)
    margin   : float — fractional expansion applied to each side

    Returns
    -------
    (xmin, ymin, xmax, ymax) with margin applied
    """
    valid_mask = ~np.all(kps_flat == 0, axis=1)
    valid = kps_flat[valid_mask]

    if len(valid) == 0:
        return 0.0, 0.0, 1.0, 1.0

    xmin, ymin = valid[:, 0].min(), valid[:, 1].min()
    xmax, ymax = valid[:, 0].max(), valid[:, 1].max()

    w = xmax - xmin
    h = ymax - ymin

    return (
        xmin - margin * w,
        ymin - margin * h,
        xmax + margin * w,
        ymax + margin * h,
    )


def advanced_part_normalize(keypoints: np.ndarray) -> np.ndarray:
    """
    Independently normalize Body, Left Hand, and Right Hand blocks
    using their own bounding boxes with a 5% margin.

    Parameters
    ----------
    keypoints : np.ndarray, shape (T, 83, 2) — raw MediaPipe coordinates

    Returns
    -------
    np.ndarray, shape (T, 83, 2) — normalized coordinates in [0, 1] per part
    """
    normed = keypoints.copy().astype(np.float32)
    parts = {
        "body":       (0, 41),   # 8 pose + 33 face = 41 points
        "left_hand":  (41, 62),  # 21 points
        "right_hand": (62, 83),  # 21 points
    }

    for _name, (s, e) in parts.items():
        part = keypoints[:, s:e, :]          # (T, K_part, 2)
        flat = part.reshape(-1, 2)

        xmin, ymin, xmax, ymax = compute_bbox_with_margin(flat, margin=0.05)
        bw = max(xmax - xmin, 1e-6)
        bh = max(ymax - ymin, 1e-6)

        valid_mask = ~np.all(part == 0, axis=2)   # (T, K_part)

        normed[:, s:e, 0][valid_mask] = (part[:, :, 0][valid_mask] - xmin) / bw
        normed[:, s:e, 1][valid_mask] = (part[:, :, 1][valid_mask] - ymin) / bh

    return normed


def split_xy(keypoints: np.ndarray):
    """
    Split (T, K, 2) keypoints into separate X and Y coordinate arrays.

    Returns
    -------
    (Ix, Iy) — each shape (T, K)
    """
    return keypoints[:, :, 0], keypoints[:, :, 1]


# ── Model architecture ─────────────────────────────────────────────────────────

class CoordProjection(nn.Module):
    """Project K keypoint coordinates to d_model, followed by LayerNorm."""

    def __init__(self, K: int, d_model: int):
        super().__init__()
        self.proj = nn.Linear(K, d_model)
        self.norm = nn.LayerNorm(d_model)

    def forward(self, x):
        # x: (B, T, K) → (B, T, d_model)
        return self.norm(self.proj(x))


class PositionalEncoding(nn.Module):
    """Standard sinusoidal positional encoding (batch-first)."""

    def __init__(self, d_model: int, max_len: int = 512, dropout: float = 0.1):
        super().__init__()
        self.dropout = nn.Dropout(dropout)
        pe  = torch.zeros(max_len, d_model)
        pos = torch.arange(max_len).unsqueeze(1).float()
        div = torch.exp(
            torch.arange(0, d_model, 2).float() * (-math.log(10000.0) / d_model)
        )
        pe[:, 0::2] = torch.sin(pos * div)
        pe[:, 1::2] = torch.cos(pos * div)
        self.register_buffer("pe", pe.unsqueeze(0))  # (1, max_len, d_model)

    def forward(self, x):
        # x: (B, T, d_model)
        return self.dropout(x + self.pe[:, :x.size(1)])


class SignBart(nn.Module):
    """
    SignBart: BART-style encoder-decoder Transformer for sign language recognition.

    - Encoder processes the X-coordinate stream (spatial structure).
    - Decoder processes the Y-coordinate stream attending to encoder memory.
    - Masked mean-pooling over decoder output → linear classifier.

    Parameters
    ----------
    K           : int — number of keypoints (83)
    d_model     : int — model dimension (128)
    ff_dim      : int — feedforward dimension (512)
    n_heads     : int — attention heads (4)
    num_enc     : int — encoder layers (2)
    num_dec     : int — decoder layers (2)
    num_classes : int — output vocabulary size (100)
    max_len     : int — maximum sequence length for positional encoding (128)
    dropout     : float — dropout rate (0.1)
    """

    def __init__(
        self,
        K:           int   = 83,
        d_model:     int   = 128,
        ff_dim:      int   = 512,
        n_heads:     int   = 4,
        num_enc:     int   = 2,
        num_dec:     int   = 2,
        num_classes: int   = 100,
        max_len:     int   = 128,
        dropout:     float = 0.1,
    ):
        super().__init__()
        self.proj_x = CoordProjection(K, d_model)
        self.proj_y = CoordProjection(K, d_model)
        self.pe_x   = PositionalEncoding(d_model, max_len, dropout)
        self.pe_y   = PositionalEncoding(d_model, max_len, dropout)

        enc_layer = nn.TransformerEncoderLayer(
            d_model=d_model, nhead=n_heads, dim_feedforward=ff_dim,
            dropout=dropout, batch_first=True, norm_first=True,
        )
        self.encoder = nn.TransformerEncoder(enc_layer, num_layers=num_enc)

        dec_layer = nn.TransformerDecoderLayer(
            d_model=d_model, nhead=n_heads, dim_feedforward=ff_dim,
            dropout=dropout, batch_first=True, norm_first=True,
        )
        self.decoder = nn.TransformerDecoder(dec_layer, num_layers=num_dec)

        self.norm       = nn.LayerNorm(d_model)
        self.classifier = nn.Linear(d_model, num_classes)

    def forward(self, Ix, Iy, mask=None):
        """
        Parameters
        ----------
        Ix   : Tensor (B, T, K) — X-coordinate stream
        Iy   : Tensor (B, T, K) — Y-coordinate stream
        mask : Tensor (B, T)  bool — True for valid frames, False for padding

        Returns
        -------
        logits : Tensor (B, num_classes)
        """
        pad_mask = ~mask if mask is not None else None   # True = ignore (padding)

        x_emb = self.pe_x(self.proj_x(Ix))              # (B, T, d_model)
        y_emb = self.pe_y(self.proj_y(Iy))              # (B, T, d_model)

        enc_out = self.encoder(x_emb, src_key_padding_mask=pad_mask)

        dec_out = self.decoder(
            tgt=y_emb, memory=enc_out,
            tgt_key_padding_mask=pad_mask,
            memory_key_padding_mask=pad_mask,
        )

        dec_out = self.norm(dec_out)

        # Masked mean-pooling over valid frames only
        if mask is not None:
            m      = mask.unsqueeze(-1).float()          # (B, T, 1)
            pooled = (dec_out * m).sum(1) / m.sum(1).clamp(min=1e-6)
        else:
            pooled = dec_out.mean(1)

        return self.classifier(pooled)                   # (B, num_classes)


# ── Inference helper ───────────────────────────────────────────────────────────

def run_signbart_inference(
    keypoints:  np.ndarray,
    model:      SignBart,
    idx2gloss:  dict,
    max_frames: int = 128,
) -> str:
    """
    Run SignBart on a single raw keypoint sequence and return the predicted gloss.

    Parameters
    ----------
    keypoints  : np.ndarray, shape (T, 83, 2) — raw normalized MediaPipe coordinates
    model      : SignBart in eval mode, on DEVICE
    idx2gloss  : dict mapping class index → ASL gloss string
    max_frames : int — pad/trim target length (must match training; default 128)

    Returns
    -------
    str — predicted ASL gloss word (e.g. "book"), or "" if keypoints are empty
    """
    if keypoints is None or len(keypoints) == 0:
        return ""

    # 1. Part-wise bounding-box normalization (mirrors training preprocessing)
    normed = advanced_part_normalize(keypoints)   # (T, 83, 2)

    T, K, _ = normed.shape

    # 2. Pad or trim to max_frames, build boolean mask (True = valid frame)
    mask_np = np.zeros(max_frames, dtype=bool)
    if T >= max_frames:
        normed = normed[:max_frames]
        mask_np[:max_frames] = True
    else:
        pad    = np.zeros((max_frames - T, K, 2), dtype=np.float32)
        normed = np.concatenate([normed, pad], axis=0)
        mask_np[:T] = True

    # 3. Split into X and Y streams
    Ix_np, Iy_np = split_xy(normed)              # each (max_frames, 83)

    # 4. Convert to tensors and run inference
    Ix   = torch.from_numpy(Ix_np).unsqueeze(0).to(DEVICE)    # (1, T, 83)
    Iy   = torch.from_numpy(Iy_np).unsqueeze(0).to(DEVICE)    # (1, T, 83)
    mask = torch.from_numpy(mask_np).unsqueeze(0).to(DEVICE)  # (1, T)

    with torch.no_grad():
        logits = model(Ix, Iy, mask=mask)         # (1, num_classes)

    pred_idx = logits.argmax(dim=-1).item()
    return idx2gloss.get(pred_idx, "<unk>")
