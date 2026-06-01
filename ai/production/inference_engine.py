# -*- coding: utf-8 -*-
"""
Isharah-1000 Conformer inference engine.

Self-contained module that packages the full inference pipeline:
    1. Read video at 24 FPS
    2. Extract 86 keypoints per frame (MediaPipe Holistic)
    3. Body-centric normalisation → (T, 172) features
    4. Run SignLanguageConformer model
    5. CTC greedy decode → gloss list

Extracted from the tested scripts:
    - test_video_inference(window test).py
    - test_mobile_cam_inference.py

Usage from the Celery worker:
    from inference_engine import load_model, run_full_pipeline

    model, idx2word = load_model("/path/to/checkpoint.pt")
    glosses = run_full_pipeline("/tmp/video.mp4", model, idx2word)
"""

import os
import sys
import math
import atexit
import logging
import numpy as np
import cv2
import torch
import torch.nn as nn
import torch.nn.functional as F
import mediapipe as mp

logger = logging.getLogger(__name__)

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

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"


# ╔══════════════════════════════════════════════════════════════════════╗
# ║         MEDIAPIPE HOLISTIC — SINGLETON (loaded once at startup)     ║
# ╚══════════════════════════════════════════════════════════════════════╝

# model_complexity=1 is the optimal trade-off for production:
#   - complexity=0: fast but misses subtle hand/face details
#   - complexity=1: good accuracy, ~2-3× faster than complexity=2
#   - complexity=2: maximum accuracy, very slow (~8-15s init per call)
logger.info("Loading MediaPipe Holistic at worker startup (complexity=1)...")
_holistic = mp.solutions.holistic.Holistic(
    static_image_mode=False,
    model_complexity=2,
    refine_face_landmarks=True,
    enable_segmentation=False,
    min_detection_confidence=0.5,
    min_tracking_confidence=0.5,
)
logger.info("MediaPipe Holistic loaded successfully.")

# Cleanly release MediaPipe resources when the worker process exits
def _close_holistic():
    try:
        _holistic.close()
        logger.info("MediaPipe Holistic closed.")
    except Exception:
        pass

atexit.register(_close_holistic)


# ╔══════════════════════════════════════════════════════════════════════╗
# ║              VIDEO PROCESSING — 24 FPS SAMPLING                    ║
# ╚══════════════════════════════════════════════════════════════════════╝

def read_video_at_24fps(video_path: str) -> list[np.ndarray]:
    """
    Read a local video file and return BGR frames sampled at 24 FPS.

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

    logger.info(f"Video source: {w}x{h} @ {src_fps:.2f} FPS | {total_frames} frames")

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
    logger.info(f"Sampled {len(frames)} frames at {TARGET_FPS} FPS "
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
    """Run MediaPipe Holistic on all frames and return (T, 86, 2).
    
    Reuses the module-level singleton _holistic instead of re-initialising
    on every call (saves ~8-15s of startup time per task).
    """
    all_kp = []
    detected = 0
    for i, frame in enumerate(frames):
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        results = _holistic.process(rgb)
        h, w = frame.shape[:2]
        kp = extract_86_keypoints(results, w, h)
        all_kp.append(kp)
        if results.pose_landmarks:
            detected += 1

    logger.info(f"Pose detected in {detected}/{len(frames)} frames")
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
    """Full Conformer — output_size = vocab_size + 1 (blank at index 0)."""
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
    """
    Load the SignLanguageConformer from a training checkpoint.

    Returns (model, idx2word).
    """
    logger.info(f"Loading checkpoint: {checkpoint_path}")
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
    logger.info(f"Model: output_size={model.output_size} | vocab={vocab_size} words")
    logger.info(f"Epoch: {epoch}"
                + (f" | Val WER: {val_wer:.4f}" if val_wer is not None else "")
                + (f" | Val Acc: {val_acc:.2f}%" if val_acc is not None else ""))
    logger.info(f"Device: {DEVICE}")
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


# ╔══════════════════════════════════════════════════════════════════════╗
# ║              TOP-LEVEL PIPELINE ENTRY POINT                        ║
# ╚══════════════════════════════════════════════════════════════════════╝

def run_full_pipeline(
    video_path: str,
    model: nn.Module,
    idx2word: dict,
) -> list[str]:
    """
    End-to-end inference on a video file (whole-window mode).

    Steps:
        1. Read video at 24 FPS
        2. Extract 86 keypoints per frame (MediaPipe Holistic)
        3. Body-centric normalisation → (T, 172)
        4. Run Conformer model
        5. CTC greedy decode

    Parameters
    ----------
    video_path : str
        Path to a local video file (.mp4, .webm, .mov, .avi).
    model : SignLanguageConformer
        Pre-loaded model in eval mode.
    idx2word : dict
        Index-to-word mapping from the checkpoint.

    Returns
    -------
    list[str]
        List of predicted glosses (e.g. ["مرحبا", "كيف_الحال"]).
        Empty list if no prediction could be made.
    """
    # Step 1: Read video frames at 24 FPS
    logger.info(f"[Pipeline] Reading video: {video_path}")
    frames = read_video_at_24fps(video_path)

    if len(frames) == 0:
        logger.warning("[Pipeline] No frames extracted from video")
        return []

    if len(frames) < 4:
        logger.warning(f"[Pipeline] Too few frames ({len(frames)}), skipping inference")
        return []

    # Step 2: MediaPipe keypoint extraction
    logger.info(f"[Pipeline] Extracting keypoints from {len(frames)} frames")
    keypoints = extract_keypoints_from_frames(frames)  # (T, 86, 2)

    # Step 3: Body-centric normalisation
    logger.info("[Pipeline] Normalising keypoint sequence")
    features = normalise_sequence(keypoints)  # (T, 172)

    # Step 4 + 5: Model inference + CTC decode (whole-window)
    logger.info(f"[Pipeline] Running inference (whole-window, {features.shape[0]} frames)")
    gloss_string, blank_ratio = run_inference_on_chunk(features, model, idx2word)

    logger.info(f"[Pipeline] Result: glosses='{gloss_string}' | blank_ratio={blank_ratio:.1%}")

    # Return as a list of individual glosses
    if gloss_string:
        return gloss_string.split()
    return []
