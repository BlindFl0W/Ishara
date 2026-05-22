# -*- coding: utf-8 -*-
"""
Standalone offline video inference script for the Isharah-1000 Conformer.

Supports 4 windowing modes to diagnose temporal segmentation issues:

Usage:
    # Whole-video baseline (default)
    python test_video_inference.py videos/my_sign.mp4 --window-mode whole

    # Overlapping sliding window (simulates real-time buffer)
    python test_video_inference.py videos/my_sign.mp4 --window-mode overlapping --window-size 90 --stride 45

    # Non-overlapping strict chunks (stride = window_size)
    python test_video_inference.py videos/my_sign.mp4 --window-mode strict --window-size 90

    # Manual frame ranges (simulates perfect semantic segmentation)
    python test_video_inference.py videos/my_sign.mp4 --window-mode manual --manual-ranges "15-55, 60-110"

    # Custom checkpoint
    python test_video_inference.py videos/my_sign.mp4 --checkpoint path/to/epoch_XXXX.pt
"""

import os
import sys
import math
import numpy as np
import cv2
import torch
import torch.nn as nn
import torch.nn.functional as F

# Fix Windows console encoding for Arabic text output
if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if sys.stderr and hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

import mediapipe as mp

# ╔══════════════════════════════════════════════════════════════════════╗
# ║                         CONSTANTS                                  ║
# ╚══════════════════════════════════════════════════════════════════════╝

TARGET_FPS = 24

# Shoulder anchor rows in the assembled 86-pt array.
#   Body block starts at index 61.  Pose landmark N → row 61+N.
#   Pose 11 (LEFT_SHOULDER)  → 72
#   Pose 12 (RIGHT_SHOULDER) → 73
# Normalisation uses midpoint + distance which are commutative, so the
# naming convention doesn't affect the result.
_LEFT_SHOULDER_IDX  = 72
_RIGHT_SHOULDER_IDX = 73

# 19 Face Mesh lip indices matching the Kaggle PKL lip block (slots 42-60).
FACE_MESH_LIP_INDICES = [
    61, 146, 91, 181, 84, 17, 314, 405, 321, 375,
    291, 308, 324, 318, 402, 317, 14, 87, 178,
]

POSE_LANDMARK_COUNT = 25

DEFAULT_CHECKPOINT = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "isharah-1000-conformer-pose-dataset-keypoints-pytorch-default-v1",
    "checkpoints_pose_challenge", "epoch_0677.pt",
)

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"

# ╔══════════════════════════════════════════════════════════════════════╗
# ║              VIDEO PROCESSING — 24 FPS SAMPLING                    ║
# ╚══════════════════════════════════════════════════════════════════════╝

def read_video_at_24fps(video_path: str) -> list[np.ndarray]:
    """
    Read a local .mp4 video and return BGR frames sampled at 24 FPS.

    Logic: calculate which source frames to keep based on the ratio
    between the source FPS and the target 24 FPS.
    """
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise FileNotFoundError(f"Cannot open video: {video_path}")

    src_fps = cap.get(cv2.CAP_PROP_FPS)
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    if src_fps <= 0:
        src_fps = 30.0  # fallback

    print(f"  Source: {w}x{h} @ {src_fps:.2f} FPS | {total_frames} frames")

    # Compute the indices of frames to keep
    duration_s = total_frames / src_fps
    n_target = max(int(round(duration_s * TARGET_FPS)), 1)
    target_indices = set()
    for i in range(n_target):
        src_idx = int(round(i * src_fps / TARGET_FPS))
        if src_idx < total_frames:
            target_indices.add(src_idx)
    target_indices = sorted(target_indices)

    frames = []
    idx = 0
    ti = 0
    while True:
        ret, frame = cap.read()
        if not ret:
            break
        if ti < len(target_indices) and idx == target_indices[ti]:
            frames.append(frame)
            ti += 1
        idx += 1

    cap.release()
    print(f"  Sampled {len(frames)} frames at {TARGET_FPS} FPS "
          f"(duration ≈ {len(frames)/TARGET_FPS:.2f}s)")
    return frames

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
    if results.face_landmarks:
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


def extract_keypoints_from_frames(frames: list[np.ndarray]) -> np.ndarray:
    """Run MediaPipe Holistic on all frames and return (T, 86, 2)."""
    holistic = mp.solutions.holistic.Holistic(
        static_image_mode=False,
        model_complexity=2,
        refine_face_landmarks=True,
        enable_segmentation=False,
        min_detection_confidence=0.5,
        min_tracking_confidence=0.5,
    )

    all_kp = []
    detected = 0
    for i, frame in enumerate(frames):
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        results = holistic.process(rgb)
        h, w = frame.shape[:2]
        kp = extract_86_keypoints(results, w, h)
        all_kp.append(kp)
        if results.pose_landmarks:
            detected += 1

    holistic.close()
    print(f"  Pose detected in {detected}/{len(frames)} frames")
    return np.stack(all_kp, axis=0)  # (T, 86, 2)

# ╔══════════════════════════════════════════════════════════════════════╗
# ║              BODY-CENTRIC NORMALISATION                            ║
# ╚══════════════════════════════════════════════════════════════════════╝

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
    """Full Conformer — output_size = vocab_size + 1 (FIX-7: blank at 0)."""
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
    CTC greedy decoding.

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
    print(f"  Loading checkpoint: {checkpoint_path}")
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
# ║              INFERENCE HELPERS                                     ║
# ╚══════════════════════════════════════════════════════════════════════╝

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
    x = torch.from_numpy(features).unsqueeze(0).to(DEVICE)  # (1, T, 172)
    lengths = torch.tensor([features.shape[0]], dtype=torch.long, device=DEVICE)

    with torch.no_grad():
        logits, sub_len = model(x, lengths)

    return ctc_greedy_decode(logits, idx2word, blank_id=0)


def parse_manual_ranges(spec: str, max_frames: int) -> list[tuple[int, int]]:
    """
    Parse a comma-separated list of 'start-end' ranges.

    Example: "15-55, 60-110" → [(15, 55), (60, 110)]
    Clamps to [0, max_frames).
    """
    ranges = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" not in part:
            raise ValueError(f"Invalid range '{part}'. Expected format: start-end")
        a, b = part.split("-", 1)
        start = max(int(a.strip()), 0)
        end = min(int(b.strip()), max_frames)
        if start >= end:
            raise ValueError(f"Empty range: {start}-{end} (max_frames={max_frames})")
        ranges.append((start, end))
    return ranges


# ╔══════════════════════════════════════════════════════════════════════╗
# ║              MAIN                                                  ║
# ╚══════════════════════════════════════════════════════════════════════╝

def main():
    # ╔══════════════════════════════════════════════════════════════╗
    # ║  CONFIGURATION — edit these variables to control the run    ║
    # ╚══════════════════════════════════════════════════════════════╝
    video_path    = "videos/07_0051_original.mp4"
    ckpt_path     = DEFAULT_CHECKPOINT
    window_mode   = "overlapping"          # "whole" | "overlapping" | "strict" | "manual"
    window_size   = 90                     # frames per window (overlapping / strict)
    stride        = 45                     # stride in frames  (overlapping only)
    manual_ranges = "34-49, 51-93, 94-132"        # frame ranges      (manual only)
    # ══════════════════════════════════════════════════════════════

    if not os.path.isfile(video_path):
        print(f"ERROR: Video not found: {video_path}")
        sys.exit(1)
    if not os.path.isfile(ckpt_path):
        print(f"ERROR: Checkpoint not found: {ckpt_path}")
        sys.exit(1)

    # Validate mode-specific arguments
    if window_mode == "manual" and not manual_ranges:
        print("ERROR: manual_ranges is required when window_mode is 'manual'")
        sys.exit(1)

    # ── Step 1: Load model ──
    print("\n═══ Step 1: Loading model ═══")
    model, idx2word = load_model(ckpt_path)

    # ── Step 2: Read video at 24 FPS ──
    print(f"\n═══ Step 2: Reading video at {TARGET_FPS} FPS ═══")
    print(f"  File: {video_path}")
    frames = read_video_at_24fps(video_path)

    if len(frames) == 0:
        print("ERROR: No frames extracted from video.")
        sys.exit(1)

    # ── Step 3: MediaPipe extraction (once, on ALL frames) ──
    print("\n═══ Step 3: MediaPipe Holistic extraction (complexity=2) ═══")
    keypoints = extract_keypoints_from_frames(frames)  # (T, 86, 2)
    print(f"  Keypoints shape: {keypoints.shape}")

    # ── Step 4: Body-centric normalisation (on the full sequence) ──
    print("\n═══ Step 4: Body-centric normalisation ═══")
    features = normalise_sequence(keypoints)  # (T, 172)
    T_total = features.shape[0]
    print(f"  Features shape: {features.shape}")

    # ── Step 5: Build window slices based on mode ──
    print(f"\n═══ Step 5: Inference — mode '{window_mode}' ═══")

    # Each entry: (label, start_frame, end_frame)
    windows: list[tuple[str, int, int]] = []

    if window_mode == "whole":
        windows.append(("WHOLE", 0, T_total))

    elif window_mode == "overlapping":
        ws = window_size
        st = stride
        print(f"  Window size: {ws} | Stride: {st}")
        i = 0
        chunk_idx = 0
        while i < T_total:
            end = min(i + ws, T_total)
            chunk_idx += 1
            windows.append((f"W{chunk_idx}", i, end))
            i += st
            # Stop if this window already reached the end
            if end == T_total:
                break
        print(f"  Generated {len(windows)} overlapping windows")

    elif window_mode == "strict":
        ws = window_size
        print(f"  Window size: {ws} (stride = {ws}, non-overlapping)")
        chunk_idx = 0
        for i in range(0, T_total, ws):
            end = min(i + ws, T_total)
            chunk_idx += 1
            windows.append((f"W{chunk_idx}", i, end))
        print(f"  Generated {len(windows)} strict windows")

    elif window_mode == "manual":
        ranges = parse_manual_ranges(manual_ranges, T_total)
        print(f"  Manual ranges: {manual_ranges}")
        for idx_r, (s, e) in enumerate(ranges):
            windows.append((f"R{idx_r + 1}", s, e))
        print(f"  Parsed {len(windows)} manual ranges")

    # ── Run inference on each window ──
    print()
    results: list[dict] = []

    for label, start, end in windows:
        chunk = features[start:end]
        n_frames = chunk.shape[0]
        if n_frames == 0:
            print(f"  [{label}] frames {start}-{end}: SKIPPED (0 frames)")
            continue

        gloss, blank_ratio = run_inference_on_chunk(chunk, model, idx2word)
        duration_s = n_frames / TARGET_FPS

        result = {
            "label": label,
            "start": start,
            "end": end,
            "n_frames": n_frames,
            "duration_s": duration_s,
            "gloss": gloss,
            "blank_ratio": blank_ratio,
        }
        results.append(result)

        print(f"  [{label}] frames {start:>4d}–{end:>4d}  "
              f"({n_frames:>3d} fr, {duration_s:.2f}s)  "
              f"blank={blank_ratio:.1%}  → {gloss if gloss else '(empty)'}")

    # ── Summary table ──
    print("\n" + "═" * 80)
    print(f"  MODE: {window_mode.upper()}"
          + (f" | window_size={window_size}" if window_mode in ("overlapping", "strict") else "")
          + (f" | stride={stride}" if window_mode == "overlapping" else "")
          + f" | Total frames: {T_total} ({T_total/TARGET_FPS:.2f}s @ {TARGET_FPS}fps)")
    print("═" * 80)

    if len(results) == 1:
        r = results[0]
        print(f"  Predicted Gloss : {r['gloss'] if r['gloss'] else '(empty / no prediction)'}")
        print(f"  Blank Ratio     : {r['blank_ratio']:.4f}  ({r['blank_ratio']:.1%})")
    else:
        # Print a comparison table
        hdr = f"  {'#':<4} {'Frames':<14} {'Len':>4} {'Dur':>6} {'Blank':>7}  Gloss"
        print(hdr)
        print("  " + "─" * 76)
        for r in results:
            fr_range = f"{r['start']}–{r['end']}"
            g = r['gloss'] if r['gloss'] else "(empty)"
            print(f"  {r['label']:<4} {fr_range:<14} {r['n_frames']:>4} "
                  f"{r['duration_s']:>5.2f}s {r['blank_ratio']:>6.1%}  {g}")

        # Combined gloss (naive concatenation of all window predictions)
        all_glosses = [r["gloss"] for r in results if r["gloss"]]
        combined = " ".join(all_glosses) if all_glosses else "(empty)"
        avg_blank = np.mean([r["blank_ratio"] for r in results])
        print("  " + "─" * 76)
        print(f"  {'COMBINED':<4} {'':14} {T_total:>4} "
              f"{T_total/TARGET_FPS:>5.2f}s {avg_blank:>6.1%}  {combined}")

    print("═" * 80 + "\n")


if __name__ == "__main__":
    main()

