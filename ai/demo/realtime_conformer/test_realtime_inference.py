# -*- coding: utf-8 -*-
"""
Real-time camera feed inference script for the Isharah-1000 Conformer.
Uses a sliding window buffer of 72 frames to continuously run inference in real-time.

Features:
    - In-frame Arabic rendering using Pillow + ArabicReshaper + Python-Bidi
    - Optional Tkinter-based external display window for dual-screen or fallback rendering

Controls:
    R      — Reset the frame buffer and history
    Q/ESC  — Quit

Usage:
    python test_realtime_inference.py
    python test_realtime_inference.py --external-window
"""

import os
import sys
import math
import argparse
import collections
import time
import numpy as np
import cv2
import torch
import torch.nn as nn
import torch.nn.functional as F
import tkinter as tk
import threading

# Fix Windows console encoding for Arabic text output
if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if sys.stderr and hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

import mediapipe as mp

# Try importing PIL and Arabic processing tools for in-frame Arabic text
try:
    from PIL import Image, ImageDraw, ImageFont
    import arabic_reshaper
    from bidi.algorithm import get_display
    HAS_PIL_ARABIC = True
except ImportError:
    HAS_PIL_ARABIC = False

# ╔══════════════════════════════════════════════════════════════════════╗
# ║                         CONSTANTS                                  ║
# ╚══════════════════════════════════════════════════════════════════════╝

TARGET_FPS = 24
_LEFT_SHOULDER_IDX  = 72
_RIGHT_SHOULDER_IDX = 73

# 19 Face Mesh lip indices matching the Kaggle PKL lip block (slots 42-60).
FACE_MESH_LIP_INDICES = [
    61, 146, 91, 181, 84, 17, 314, 405, 321, 375,
    291, 308, 324, 318, 402, 317, 14, 87, 178,
]

POSE_LANDMARK_COUNT = 25

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"

# ╔══════════════════════════════════════════════════════════════════════╗
# ║              MEDIAPIPE EXTRACTION + CROP SIMULATION                ║
# ╚══════════════════════════════════════════════════════════════════════╝

def _compute_crop_params(w: int, h: int):
    crop = float(min(w, h))
    return w / crop, h / crop, (w - crop) / (2.0 * crop), (h - crop) / (2.0 * crop)


def extract_86_keypoints(results, w: int, h: int) -> np.ndarray:
    """Extract 86 keypoints with 1:1 square center-crop coordinate simulation."""
    sx, sy, ox, oy = _compute_crop_params(w, h)
    kp = np.zeros((86, 2), dtype=np.float32)

    # Right hand → rows 0-20
    if results.right_hand_landmarks:
        for i, lm in enumerate(results.right_hand_landmarks.landmark):
            kp[i, 0] = lm.x * sx - ox
            kp[i, 1] = lm.y * sy - oy

    # Left hand → rows 21-41
    if results.left_hand_landmarks:
        for i, lm in enumerate(results.left_hand_landmarks.landmark):
            kp[21 + i, 0] = lm.x * sx - ox
            kp[21 + i, 1] = lm.y * sy - oy

    # Lips → rows 42-60
    if Math_Lips := results.face_landmarks:
        fl = results.face_landmarks.landmark
        n = len(fl)
        for slot, fi in enumerate(FACE_MESH_LIP_INDICES):
            if fi < n:
                kp[42 + slot, 0] = fl[fi].x * sx - ox
                kp[42 + slot, 1] = fl[fi].y * sy - oy

    # Body → rows 61-85
    if results.pose_landmarks:
        for i in range(POSE_LANDMARK_COUNT):
            lm = results.pose_landmarks.landmark[i]
            kp[61 + i, 0] = lm.x * sx - ox
            kp[61 + i, 1] = lm.y * sy - oy

    return kp


def normalise_sequence(kp: np.ndarray) -> np.ndarray:
    """
    Body-centric normalisation — exact replica of preprocess_pkl_sample().

    Input:  (T, 86, 2) crop-space coordinates
    Output: (T, 172)   normalised and flattened
    """
    skeleton = kp.astype(np.float32)
    l_sh = skeleton[:, _LEFT_SHOULDER_IDX, :]   # (T, 2)
    r_sh = skeleton[:, _RIGHT_SHOULDER_IDX, :]  # (T, 2)
    chest = ((l_sh + r_sh) / 2.0)[:, np.newaxis, :]       # (T, 1, 2)
    sh_w = np.linalg.norm(l_sh - r_sh, axis=1)            # (T,)
    sh_w = sh_w[:, np.newaxis, np.newaxis].clip(min=1e-6)  # (T, 1, 1)
    normed = (skeleton - chest) / sh_w
    normed = np.nan_to_num(normed, nan=0.0, posinf=0.0, neginf=0.0)
    return normed.reshape(normed.shape[0], -1).astype(np.float32)  # (T, 172)

# ╔══════════════════════════════════════════════════════════════════════╗
# ║              CONFORMER MODEL ARCHITECTURE (self-contained)         ║
# ╚══════════════════════════════════════════════════════════════════════╝

class PositionalEncoding(nn.Module):
    def __init__(self, d_model: int, dropout: float = 0.1, max_len: int = 5000):
        super().__init__()
        self.dropout = nn.Dropout(p=dropout)
        pe = torch.zeros(max_len, 1, d_model)
        position = torch.arange(max_len).unsqueeze(1)
        div_term = torch.exp(torch.arange(0, d_model, 2) * (-math.log(10000.0) / d_model))
        pe[:, 0, 0::2] = torch.sin(position * div_term)
        pe[:, 0, 1::2] = torch.cos(position * div_term)
        self.register_buffer("pe", pe)

    def forward(self, x):
        return self.dropout(x + self.pe[:x.size(0)])


class ConvSubsampling(nn.Module):
    """Two stride-2 Conv1d → 4× time reduction."""
    def __init__(self, input_dim: int, output_dim: int):
        super().__init__()
        self.conv1 = nn.Conv1d(input_dim, output_dim, kernel_size=3, stride=2, padding=1)
        self.conv2 = nn.Conv1d(output_dim, output_dim, kernel_size=3, stride=2, padding=1)
        self.act = nn.SiLU()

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


class MultiHeadSelfAttention(nn.Module):
    def __init__(self, d_model: int, num_heads: int, dropout: float = 0.1):
        super().__init__()
        assert d_model % num_heads == 0
        self.d_k = d_model // num_heads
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
        attn = self.dropout(F.softmax(scores, dim=-1))
        context = torch.matmul(attn, v).transpose(1, 2).contiguous().view(B, T, -1)
        return self.W_o(context)


class ConformerConvModule(nn.Module):
    def __init__(self, d_model: int, kernel_size: int, dropout: float):
        super().__init__()
        self.norm = nn.LayerNorm(d_model)
        self.pointwise_1 = nn.Conv1d(d_model, d_model * 2, kernel_size=1)
        self.glu = nn.GLU(dim=1)
        self.depthwise = nn.Conv1d(d_model, d_model, kernel_size,
                                   padding=kernel_size // 2, groups=d_model)
        self.inner_norm = nn.LayerNorm(d_model)
        self.silu = nn.SiLU()
        self.pointwise_2 = nn.Conv1d(d_model, d_model, kernel_size=1)
        self.dropout = nn.Dropout(dropout)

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


class DropPath(nn.Module):
    def __init__(self, drop_prob: float = 0.0):
        super().__init__()
        self.drop_prob = drop_prob

    def forward(self, x):
        if not self.training or self.drop_prob == 0.0:
            return x
        keep = 1 - self.drop_prob
        shape = (x.shape[0],) + (1,) * (x.ndim - 1)
        rt = torch.rand(shape, dtype=x.dtype, device=x.device)
        rt = torch.floor(rt + keep)
        return x * rt / keep


class ConformerBlock(nn.Module):
    def __init__(self, d_model, num_heads, conv_kernel_size, dropout, drop_path_rate=0.0):
        super().__init__()
        self.ffn1_norm = nn.LayerNorm(d_model)
        self.ffn1 = nn.Sequential(
            nn.Linear(d_model, d_model * 4), nn.SiLU(), nn.Dropout(dropout),
            nn.Linear(d_model * 4, d_model), nn.Dropout(dropout),
        )
        self.attn_norm = nn.LayerNorm(d_model)
        self.attention = MultiHeadSelfAttention(d_model, num_heads, dropout)
        self.conv_module = ConformerConvModule(d_model, conv_kernel_size, dropout)
        self.ffn2_norm = nn.LayerNorm(d_model)
        self.ffn2 = nn.Sequential(
            nn.Linear(d_model, d_model * 4), nn.SiLU(), nn.Dropout(dropout),
            nn.Linear(d_model * 4, d_model), nn.Dropout(dropout),
        )
        self.final_norm = nn.LayerNorm(d_model)
        self.dropout = nn.Dropout(dropout)
        self.drop_path = DropPath(drop_path_rate)

    def forward(self, x, attn_mask=None, pad_mask=None):
        x = x + self.drop_path(0.5 * self.ffn1(self.ffn1_norm(x)))
        x = x + self.drop_path(self.attention(self.attn_norm(x), attn_mask))
        x = x + self.drop_path(self.conv_module.forward_residual(x, pad_mask))
        x = x + self.drop_path(0.5 * self.ffn2(self.ffn2_norm(x)))
        return self.dropout(self.final_norm(x))


class SignLanguageConformer(nn.Module):
    def __init__(self, vocab_size: int, cfg: dict):
        super().__init__()
        d, h = cfg["d_model"], cfg["num_heads"]
        do, k = cfg["dropout"], cfg["conv_kernel_size"]
        self.output_size = vocab_size + 1

        self.input_proj = nn.Sequential(nn.Linear(cfg["input_dim"], d), nn.LayerNorm(d))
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
                input_lengths.unsqueeze(1))
            x = x.masked_fill(~pre_mask.unsqueeze(-1), 0.0)

        x = self.subsampling(x)
        T_sub = x.shape[1]

        sub_len = attn_mask = pad_mask = None
        if input_lengths is not None:
            sub_len = ConvSubsampling.compute_output_length(input_lengths)
            pad_mask = torch.arange(T_sub, device=x.device).unsqueeze(0).lt(
                sub_len.unsqueeze(1))
            attn_mask = pad_mask.unsqueeze(1).unsqueeze(2)

        x = self.pos_encoding(x.permute(1, 0, 2)).permute(1, 0, 2)

        for block in self.blocks:
            x = block(x, attn_mask=attn_mask, pad_mask=pad_mask)

        return self.classifier(x), sub_len

# ╔══════════════════════════════════════════════════════════════════════╗
# ║              CTC GREEDY DECODE                                     ║
# ╚══════════════════════════════════════════════════════════════════════╝

def ctc_greedy_decode(logits: torch.Tensor, idx2word: dict, blank_id: int = 0) -> tuple[str, float]:
    """
    CTC greedy decoding on model logits.
    Returns (decoded_gloss_string, blank_ratio).
    """
    preds = torch.argmax(logits, dim=-1).squeeze(0)  # (T,)
    total = preds.numel()
    n_blank = (preds == blank_id).sum().item()
    blank_ratio = n_blank / max(total, 1)

    collapsed = preds.unique_consecutive()
    tokens = collapsed[collapsed != blank_id].tolist()

    words = []
    for idx in tokens:
        word = idx2word.get(idx, "<unk>")
        if word not in ("<blank>", "<unk>"):
            words.append(word)

    return " ".join(words), blank_ratio

# ╔══════════════════════════════════════════════════════════════════════╗
# ║              MODEL LOADING                                         ║
# ╚══════════════════════════════════════════════════════════════════════╝

def load_model(checkpoint_path: str):
    """Load the SignLanguageConformer from a training checkpoint."""
    print(f"Loading checkpoint: {checkpoint_path}")
    ckpt = torch.load(checkpoint_path, map_location=DEVICE, weights_only=False)

    cfg = ckpt["cfg"]
    vocab = ckpt["vocab"]
    vocab_size = len(vocab) - 1  # subtract <blank> at index 0

    model = SignLanguageConformer(vocab_size, cfg)
    model.load_state_dict(ckpt["model_state_dict"])
    model.to(DEVICE)
    model.eval()

    idx2word = {v: k for k, v in vocab.items()}
    idx2word[0] = "<blank>"

    metrics = ckpt.get("metrics", {})
    epoch = ckpt.get("epoch", "?")
    val_wer = metrics.get("val_wer", None)
    val_acc = metrics.get("val_acc", None)
    print(f"  Model: output_size={model.output_size} | vocab={vocab_size} words")
    print(f"  Epoch: {epoch}"
          + (f" | Val WER: {val_wer:.4f}" if val_wer is not None else "")
          + (f" | Val Acc: {val_acc:.2f}%" if val_acc is not None else ""))
    print(f"  Device: {DEVICE}")
    return model, idx2word

# ╔══════════════════════════════════════════════════════════════════════╗
# ║              DRAWING & HUD UTILITIES                               ║
# ╚══════════════════════════════════════════════════════════════════════╝

mp_drawing = mp.solutions.drawing_utils
mp_holistic = mp.solutions.holistic

def draw_custom_landmarks(frame, results):
    """Draw skeleton landmarks with curated neon colors for a high-quality visual representation."""
    # 1. Pose landmarks (Soft Coral Orange)
    if results.pose_landmarks:
        mp_drawing.draw_landmarks(
            frame, results.pose_landmarks, mp_holistic.POSE_CONNECTIONS,
            mp_drawing.DrawingSpec(color=(80, 150, 255), thickness=2, circle_radius=2),
            mp_drawing.DrawingSpec(color=(120, 180, 255), thickness=1),
        )

    # 2. Left hand (Mint green)
    if results.left_hand_landmarks:
        mp_drawing.draw_landmarks(
            frame, results.left_hand_landmarks, mp_holistic.HAND_CONNECTIONS,
            mp_drawing.DrawingSpec(color=(150, 250, 100), thickness=2, circle_radius=2),
            mp_drawing.DrawingSpec(color=(180, 255, 150), thickness=1),
        )

    # 3. Right hand (Neon red/pink)
    if results.right_hand_landmarks:
        mp_drawing.draw_landmarks(
            frame, results.right_hand_landmarks, mp_holistic.HAND_CONNECTIONS,
            mp_drawing.DrawingSpec(color=(120, 100, 250), thickness=2, circle_radius=2),
            mp_drawing.DrawingSpec(color=(160, 150, 255), thickness=1),
        )

    # 4. Lips (Electric Cyan/Blue circles)
    if results.face_landmarks:
        h, w = frame.shape[:2]
        for face_idx in FACE_MESH_LIP_INDICES:
            lm = results.face_landmarks.landmark[face_idx]
            cx, cy = int(lm.x * w), int(lm.y * h)
            cv2.circle(frame, (cx, cy), 2, (255, 230, 100), -1)


def load_ttf_font(font_name="tahoma.ttf", size=18):
    """Load standard Windows Arabic-supporting fonts with safe fallback."""
    font_paths = [
        os.path.join("C:\\Windows\\Fonts", font_name),
        os.path.join("C:\\Windows\\Fonts", "tahoma.ttf"),
        os.path.join("C:\\Windows\\Fonts", "arial.ttf"),
    ]
    for path in font_paths:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except IOError:
                continue
    return ImageFont.load_default()


def draw_hud(frame, buffer_len, max_buffer, cam_fps, inference_fps,
             last_gloss, last_confidence, inference_time, history_words):
    """Draw a semi-transparent HUD overlay. Uses PIL/Bidi if available to correctly render RTL Arabic."""
    h, w = frame.shape[:2]

    # Fallback to OpenCV if PIL/Arabic packages are missing
    if not HAS_PIL_ARABIC:
        # Drawing background overlays using OpenCV
        overlay = frame.copy()
        cv2.rectangle(overlay, (0, 0), (w, 75), (25, 20, 20), -1)
        cv2.rectangle(overlay, (0, h - 95), (w, h), (25, 20, 20), -1)
        cv2.addWeighted(overlay, 0.75, frame, 0.25, 0, frame)

        cv2.putText(frame, "ISHARA", (20, 32),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.75, (100, 180, 255), 2)
        cv2.putText(frame, "Real-Time Conformer (OpenCV Fallback)", (125, 30),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.45, (200, 200, 200), 1)

        status_str = "ACTIVE" if buffer_len >= max_buffer else "BUFFERING"
        status_color = (100, 255, 100) if status_str == "ACTIVE" else (100, 200, 255)
        cv2.putText(frame, f"STATUS: {status_str}", (20, 58),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.4, status_color, 1)
        
        cv2.putText(frame, f"Cam FPS: {cam_fps:.1f}", (200, 58),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.4, (180, 180, 180), 1)

        # Sliding Buffer Bar
        bar_w, bar_h = 200, 10
        bar_x, bar_y = w - bar_w - 20, 22
        cv2.rectangle(frame, (bar_x, bar_y), (bar_x + bar_w, bar_y + bar_h), (50, 50, 60), -1)
        fill_w = int(bar_w * (buffer_len / max_buffer))
        cv2.rectangle(frame, (bar_x, bar_y), (bar_x + fill_w, bar_y + bar_h), (100, 180, 255), -1)

        cv2.putText(frame, f"Buffer: {buffer_len}/{max_buffer}", (bar_x, 48),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.4, (200, 200, 200), 1)

        # Warning
        cv2.putText(frame, "PIL/Arabic dependencies missing. Drawing question marks.", (20, h - 60),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.5, (100, 100, 255), 1)
        
        display_gloss = last_gloss if last_gloss else "(Waiting for signs...)"
        cv2.putText(frame, display_gloss, (20, h - 35),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.65, (255, 255, 255), 2)
        return frame

    # Standard PIL/Bidi flow (Shaped RTL Arabic)
    img_rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    pil_img = Image.fromarray(img_rgb)
    draw = ImageDraw.Draw(pil_img, "RGBA")

    # Load fonts
    font_title = load_ttf_font("tahoma.ttf", 20)
    font_subtitle = load_ttf_font("tahoma.ttf", 13)
    font_body = load_ttf_font("tahoma.ttf", 12)
    font_gloss = load_ttf_font("tahomabd.ttf", 24)
    font_history = load_ttf_font("tahoma.ttf", 15)

    # Semi-transparent HUD bars
    draw.rectangle([0, 0, w, 75], fill=(25, 20, 20, 190))
    draw.rectangle([0, h - 95, w, h], fill=(25, 20, 20, 190))

    # Top Bar Text
    draw.text((20, 15), "ISHARA", font=font_title, fill=(100, 180, 255, 255))
    draw.text((120, 22), "Real-Time Conformer (Sliding 72-Frame Buffer)", font=font_subtitle, fill=(200, 200, 200, 255))

    status_str = "ACTIVE" if buffer_len >= max_buffer else "BUFFERING"
    status_color = (100, 255, 100, 255) if status_str == "ACTIVE" else (100, 200, 255, 255)
    draw.text((20, 48), f"STATUS: {status_str}", font=font_body, fill=status_color)
    draw.text((160, 48), f"Cam FPS: {cam_fps:.1f} | Inference Rate: {inference_fps:.1f} Hz", font=font_body, fill=(180, 180, 180, 255))

    # Sliding Buffer Bar
    bar_w, bar_h = 200, 10
    bar_x, bar_y = w - bar_w - 20, 22
    draw.rectangle([bar_x, bar_y, bar_x + bar_w, bar_y + bar_h], fill=(50, 50, 60, 255))
    fill_w = int(bar_w * (buffer_len / max_buffer))
    draw.rectangle([bar_x, bar_y, bar_x + fill_w, bar_y + bar_h], fill=(100, 180, 255, 255))
    draw.text((bar_x, 42), f"Buffer: {buffer_len}/{max_buffer} frames", font=font_body, fill=(200, 200, 200, 255))

    # Bottom Bar - Current Prediction
    draw.text((20, h - 85), "CURRENT PREDICTION (CTC GREEDY DECODE):", font=font_subtitle, fill=(150, 150, 150, 255))

    if last_gloss:
        reshaped_gloss = arabic_reshaper.reshape(last_gloss)
        bidi_gloss = get_display(reshaped_gloss)
        draw.text((20, h - 65), bidi_gloss, font=font_gloss, fill=(255, 255, 255, 255))
        
        draw.text((20, h - 26), f"Confidence Score (Softmax Mean): {last_confidence:.1%}", font=font_body, fill=(100, 255, 100, 255))
        draw.text((330, h - 26), f"Latency: {inference_time*1000:.0f}ms", font=font_body, fill=(200, 200, 200, 255))
    else:
        draw.text((20, h - 65), "(Waiting for signs...)", font=font_gloss, fill=(160, 160, 160, 255))

    # History Log (Bottom Right)
    hist_x = w - 320
    draw.text((hist_x, h - 85), "RECENTLY DETECTED SIGN GLOSSES:", font=font_subtitle, fill=(150, 150, 150, 255))
    
    if history_words:
        hist_raw = " -> ".join(list(history_words)[-3:])
        reshaped_hist = arabic_reshaper.reshape(hist_raw)
        bidi_hist = get_display(reshaped_hist)
        draw.text((hist_x, h - 60), bidi_hist, font=font_history, fill=(100, 220, 255, 255))
    else:
        draw.text((hist_x, h - 60), "None", font=font_history, fill=(120, 120, 120, 255))
                
    draw.text((hist_x, h - 26), "R: Reset Buffer | Q/ESC: Quit", font=font_body, fill=(120, 120, 120, 255))

    return cv2.cvtColor(np.array(pil_img), cv2.COLOR_RGB2BGR)

# ╔══════════════════════════════════════════════════════════════════════╗
# ║              EXTERNAL TKINTER ARABIC OUTPUT WINDOW                 ║
# ╚══════════════════════════════════════════════════════════════════════╝

class ArabicOutputWindow:
    """An external Tkinter window for clean Unicode rendering of Arabic predictions."""
    def __init__(self):
        self.text_var = None
        self.history_var = None
        self.root = None
        self._thread = threading.Thread(target=self._run_tk, daemon=True)
        self._thread.start()

    def _run_tk(self):
        self.root = tk.Tk()
        self.root.title("Ishara - Arabic Prediction Monitor")
        self.root.geometry("650x220")
        self.root.configure(bg="#151525")
        
        # Prevent resizing to keep design compact
        self.root.resizable(False, False)

        title_font = ("Tahoma", 11, "normal")
        gloss_font = ("Tahoma", 28, "bold")
        history_font = ("Tahoma", 15, "normal")

        # Top section: Current prediction header
        lbl_title = tk.Label(
            self.root, 
            text="CURRENT PREDICTION (NATIVE ARABIC):", 
            font=title_font, 
            fg="#8c8c9e", 
            bg="#151525"
        )
        lbl_title.pack(anchor="w", padx=25, pady=(20, 5))
        
        # Prediction Output Label (Tkinter automatically reshapes Arabic)
        self.text_var = tk.StringVar(value="(Waiting for signs...)")
        lbl_gloss = tk.Label(
            self.root,
            textvariable=self.text_var,
            font=gloss_font,
            fg="#ffffff",
            bg="#151525",
            anchor="w"
        )
        lbl_gloss.pack(fill="x", padx=25)
        
        # Bottom section: History log header
        lbl_hist_title = tk.Label(
            self.root,
            text="RECENT DETECTIONS:",
            font=title_font,
            fg="#8c8c9e",
            bg="#151525"
        )
        lbl_hist_title.pack(anchor="w", padx=25, pady=(20, 5))
        
        # History line (aligned RTL implicitly by content)
        self.history_var = tk.StringVar(value="None")
        lbl_history = tk.Label(
            self.root,
            textvariable=self.history_var,
            font=history_font,
            fg="#64dcff",
            bg="#151525",
            anchor="w"
        )
        lbl_history.pack(fill="x", padx=25)
        
        self.root.mainloop()

    def update_predictions(self, gloss, history):
        """Update window labels thread-safely."""
        if self.root and self.text_var:
            def _update():
                self.text_var.set(gloss if gloss else "(Waiting for signs...)")
                self.history_var.set(" -> ".join(list(history)[-4:]) if history else "None")
            try:
                self.root.after(0, _update)
            except Exception:
                pass # Window closed by user

# ╔══════════════════════════════════════════════════════════════════════╗
# ║              MAIN EXECUTION                                        ║
# ╚══════════════════════════════════════════════════════════════════════╝

def main():
    parser = argparse.ArgumentParser(
        description="Real-Time camera feed inference with sliding buffer for Isharah-1000 Conformer"
    )
    parser.add_argument("--checkpoint", type=str, default=None,
                        help="Path to the model checkpoint (.pt)")
    parser.add_argument("--camera", type=int, default=0,
                        help="Camera device index (default: 0)")
    parser.add_argument("--window-size", type=int, default=72,
                        help="Size of the sliding window buffer (default: 72)")
    parser.add_argument("--min-frames", type=int, default=24,
                        help="Minimum frames required in the buffer for inference (default: 24)")
    parser.add_argument("--step", type=int, default=6,
                        help="Run model inference every N frames to optimize GUI frame rate (default: 6)")
    parser.add_argument("--complexity", type=int, default=1, choices=[0, 1, 2],
                        help="MediaPipe Holistic model complexity: 0=low, 1=medium, 2=high (default: 1)")
    parser.add_argument("--width", type=int, default=960,
                        help="Camera width resolution (default: 960)")
    parser.add_argument("--height", type=int, default=540,
                        help="Camera height resolution (default: 540)")
    parser.add_argument("--external-window", action="store_true",
                        help="Open an external Tkinter display window for predictions")
    args = parser.parse_args()

    # Warn if Pillow libraries are missing
    if not HAS_PIL_ARABIC:
        print("\n" + "!" * 80)
        print("  WARNING: PIL/Pillow or 'arabic-reshaper'/'python-bidi' is not installed.")
        print("  Arabic words inside the OpenCV frame will appear as '????'.")
        print("  Please run: pip install arabic-reshaper python-bidi")
        print("  Opening Tkinter external window as automatic fallback.")
        print("!" * 80 + "\n")
        args.external_window = True

    # Locate checkpoint
    ckpt_path = args.checkpoint
    if not ckpt_path:
        # Check standard paths
        possible_paths = [
            os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", "epoch_0677.pt"),
            os.path.join(os.path.dirname(os.path.abspath(__file__)), "isharah-1000-conformer-pose-dataset-keypoints-pytorch-default-v1", "checkpoints_pose_challenge", "epoch_0677.pt"),
            os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "isharah-1000-conformer-pose-dataset-keypoints-pytorch-default-v1", "checkpoints_pose_challenge", "epoch_0677.pt"),
            "assets/epoch_0677.pt",
            "realtime_conformer/assets/epoch_0677.pt"
        ]
        for p in possible_paths:
            if os.path.isfile(p):
                ckpt_path = p
                break
        if not ckpt_path:
            print(f"ERROR: Default checkpoint not found in checkable paths. Please provide via --checkpoint")
            sys.exit(1)

    # Load model
    print(f"═══ Step 1: Loading Conformer Model ═══")
    model, idx2word = load_model(ckpt_path)

    # Initialize MediaPipe Holistic
    print(f"\n═══ Step 2: Initializing MediaPipe Holistic (complexity={args.complexity}) ═══")
    holistic = mp.solutions.holistic.Holistic(
        static_image_mode=False,
        model_complexity=args.complexity,
        refine_face_landmarks=True,
        enable_segmentation=False,
        min_detection_confidence=0.5,
        min_tracking_confidence=0.5,
    )

    # Initialize Sliding Window Deque
    frame_buffer = collections.deque(maxlen=args.window_size)
    history_words = collections.deque(maxlen=6)

    # Launch Tkinter window if requested
    tk_window = None
    if args.external_window:
        print("\n═══ Launching External Tkinter Prediction Monitor ═══")
        tk_window = ArabicOutputWindow()

    # Open Camera Device
    print(f"\n═══ Step 3: Opening Camera Device {args.camera} ═══")
    cap = cv2.VideoCapture(args.camera)
    if not cap.isOpened():
        print(f"ERROR: Cannot open camera index {args.camera}")
        sys.exit(1)

    cap.set(cv2.CAP_PROP_FRAME_WIDTH, args.width)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, args.height)
    actual_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    actual_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    print(f"  Target Resolution: {args.width}x{args.height}")
    print(f"  Actual Camera Resolution: {actual_w}x{actual_h}")

    # UI setup
    window_name = "Ishara Real-Time Sliding Conformer"
    cv2.namedWindow(window_name, cv2.WINDOW_NORMAL)
    cv2.resizeWindow(window_name, actual_w, actual_h)

    print(f"\n{'='*70}")
    print("  Real-time Camera Sliding Inference Started.")
    print(f"  Running on: {DEVICE}")
    print(f"  Sliding Buffer Window Size: {args.window_size} frames")
    print(f"  Model Inference Step: every {args.step} frames")
    print("  Press 'R' to reset the sliding buffer.")
    print("  Press 'Q' or 'ESC' to quit.")
    print(f"{'='*70}\n")

    # Time tracking variables
    fps_counter = collections.deque(maxlen=30)
    inf_fps_counter = collections.deque(maxlen=15)
    frame_count = 0
    
    last_gloss = ""
    last_confidence = 0.0
    inference_time = 0.0

    try:
        while True:
            t_start = time.time()

            ret, frame = cap.read()
            if not ret:
                print("Camera read error. Retrying...")
                continue

            frame = cv2.flip(frame, 1) # Mirror horizontal flip
            h, w = frame.shape[:2]

            # Convert to RGB for MediaPipe
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            rgb.flags.writeable = False
            results = holistic.process(rgb)
            rgb.flags.writeable = True

            # Draw skeleton overlays
            draw_custom_landmarks(frame, results)

            # Extract keypoints and push to sliding buffer
            kp = extract_86_keypoints(results, w, h)
            frame_buffer.append(kp)
            frame_count += 1

            # Run inference every `step` frames if we have enough history in the buffer
            if frame_count % args.step == 0 and len(frame_buffer) >= args.min_frames:
                t0 = time.time()

                # Convert deque buffer to numpy sequence: (T, 86, 2)
                seq = np.stack(list(frame_buffer), axis=0)

                # Preprocess & normalize: (T, 172)
                features = normalise_sequence(seq)

                # Feedforward through PyTorch Conformer model
                x = torch.from_numpy(features).unsqueeze(0).to(DEVICE) # (1, T, 172)
                input_lengths = torch.tensor([features.shape[0]], dtype=torch.long, device=DEVICE)

                with torch.no_grad():
                    logits, sub_len = model(x, input_lengths)

                # Decode prediction
                gloss, blank_ratio = ctc_greedy_decode(logits, idx2word, blank_id=0)

                # Calculate confidence (mean max probability of predictions)
                probs = F.softmax(logits, dim=-1)
                max_probs = probs.max(dim=-1).values.mean().item()

                t1 = time.time()
                inference_time = t1 - t0
                inf_fps_counter.append(1.0 / max(inference_time, 1e-5))

                last_gloss = gloss
                last_confidence = max_probs

                # Append recognized words to history sequence if they are new
                if gloss:
                    words = [w for w in gloss.split() if w not in ("<blank>", "<unk>")]
                    for word in words:
                        if not history_words or history_words[-1] != word:
                            history_words.append(word)

                # Update Tkinter window if enabled
                if tk_window:
                    tk_window.update_predictions(last_gloss, history_words)

            # Frame rate tracking
            t_end = time.time()
            fps_counter.append(t_end - t_start)
            cam_fps = 1.0 / (sum(fps_counter) / len(fps_counter)) if fps_counter else 0.0
            inf_rate = (sum(inf_fps_counter) / len(inf_fps_counter)) if inf_fps_counter else 0.0

            # Draw HUD panel (uses PIL for Arabic if available)
            frame = draw_hud(
                frame=frame,
                buffer_len=len(frame_buffer),
                max_buffer=args.window_size,
                cam_fps=cam_fps,
                inference_fps=inf_rate,
                last_gloss=last_gloss,
                last_confidence=last_confidence,
                inference_time=inference_time,
                history_words=history_words
            )

            # Display GUI window
            cv2.imshow(window_name, frame)

            # Handle Keyboard events
            key = cv2.waitKey(1) & 0xFF
            if key == ord('q') or key == 27:  # Q or ESC
                break
            elif key == ord('r'):             # R to Reset
                frame_buffer.clear()
                history_words.clear()
                last_gloss = ""
                last_confidence = 0.0
                if tk_window:
                    tk_window.update_predictions("", [])
                print("[RESET] Sliding buffer cleared.")

    except KeyboardInterrupt:
        print("\nStopping...")
    finally:
        cap.release()
        holistic.close()
        cv2.destroyAllWindows()
        print("Real-time inference closed successfully.")


if __name__ == "__main__":
    main()
