# -*- coding: utf-8 -*-
"""
Mobile camera inference script for the Isharah-1000 Conformer.

Streams live video from a mobile phone camera (via IP Webcam, DroidCam,
or any MJPEG/RTSP source) and lets you record a sign clip with SPACE,
then runs whole-window inference on the recorded frames.

Setup (pick ONE):
  1. IP Webcam (Android) — install from Play Store, start server,
     set CAMERA_SOURCE below to "http://<phone-ip>:8080/video"
  2. DroidCam — install app + PC client, use camera index (e.g. 1)
  3. Camo / iVCam / EpocCam — same idea, virtual webcam index

Controls:
    SPACE  — Toggle recording on / off (processes on stop)
    R      — Reset last result
    Q/ESC  — Quit

Usage:
    python test_mobile_cam_inference.py
"""

import os
import sys
import math
import time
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



# ╔══════════════════════════════════════════════════════════════════════╗
# ║              DRAWING / HUD UTILITIES                               ║
# ╚══════════════════════════════════════════════════════════════════════╝

mp_drawing  = mp.solutions.drawing_utils
mp_holistic = mp.solutions.holistic


def draw_landmarks(frame, results):
    """Draw skeleton landmarks with neon colours."""
    if results.pose_landmarks:
        mp_drawing.draw_landmarks(
            frame, results.pose_landmarks, mp_holistic.POSE_CONNECTIONS,
            mp_drawing.DrawingSpec(color=(80, 150, 255), thickness=2, circle_radius=2),
            mp_drawing.DrawingSpec(color=(120, 180, 255), thickness=1),
        )
    if results.left_hand_landmarks:
        mp_drawing.draw_landmarks(
            frame, results.left_hand_landmarks, mp_holistic.HAND_CONNECTIONS,
            mp_drawing.DrawingSpec(color=(150, 250, 100), thickness=2, circle_radius=2),
            mp_drawing.DrawingSpec(color=(180, 255, 150), thickness=1),
        )
    if results.right_hand_landmarks:
        mp_drawing.draw_landmarks(
            frame, results.right_hand_landmarks, mp_holistic.HAND_CONNECTIONS,
            mp_drawing.DrawingSpec(color=(120, 100, 250), thickness=2, circle_radius=2),
            mp_drawing.DrawingSpec(color=(160, 150, 255), thickness=1),
        )
    if results.face_landmarks:
        fh, fw = frame.shape[:2]
        for fi in FACE_MESH_LIP_INDICES:
            lm = results.face_landmarks.landmark[fi]
            cx, cy = int(lm.x * fw), int(lm.y * fh)
            cv2.circle(frame, (cx, cy), 2, (255, 230, 100), -1)


def _load_font(name="tahoma.ttf", size=18):
    """Load a Windows TTF font with fallback."""
    for fn in [name, "tahoma.ttf", "arial.ttf"]:
        p = os.path.join("C:\\Windows\\Fonts", fn)
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except IOError:
                continue
    return ImageFont.load_default()


def _render_arabic(text):
    """Reshape + bidi-reorder Arabic text for display."""
    if HAS_PIL_ARABIC and text:
        return get_display(arabic_reshaper.reshape(text))
    return text


def draw_hud(frame, recording, rec_frames, last_gloss, last_blank, processing):
    """Draw a compact status HUD on the live frame."""
    h, w = frame.shape[:2]

    # --- OpenCV-only fallback ---
    if not HAS_PIL_ARABIC:
        overlay = frame.copy()
        cv2.rectangle(overlay, (0, 0), (w, 60), (25, 20, 20), -1)
        cv2.rectangle(overlay, (0, h - 70), (w, h), (25, 20, 20), -1)
        cv2.addWeighted(overlay, 0.75, frame, 0.25, 0, frame)

        cv2.putText(frame, "ISHARA  Mobile Cam", (15, 25),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (100, 180, 255), 2)

        if processing:
            status, colour = "PROCESSING...", (0, 200, 255)
        elif recording:
            status, colour = f"REC  {rec_frames} frames", (0, 0, 255)
        else:
            status, colour = "IDLE — press SPACE to record", (180, 180, 180)
        cv2.putText(frame, status, (15, 48),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.45, colour, 1)

        disp = last_gloss if last_gloss else "(no prediction yet)"
        cv2.putText(frame, disp, (15, h - 40),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
        cv2.putText(frame, "SPACE: Record | R: Reset | Q/ESC: Quit",
                    (15, h - 12), cv2.FONT_HERSHEY_SIMPLEX, 0.35,
                    (120, 120, 120), 1)
        return frame

    # --- PIL path (Arabic-safe) ---
    img = Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
    draw = ImageDraw.Draw(img, "RGBA")

    font_title = _load_font("tahomabd.ttf", 18)
    font_body  = _load_font("tahoma.ttf", 13)
    font_gloss = _load_font("tahomabd.ttf", 26)
    font_hint  = _load_font("tahoma.ttf", 11)

    # Top bar
    draw.rectangle([0, 0, w, 60], fill=(25, 20, 20, 190))
    draw.text((15, 12), "ISHARA", font=font_title, fill=(100, 180, 255))
    draw.text((110, 17), "Mobile Cam — Whole-Window Inference",
              font=font_body, fill=(200, 200, 200))

    if processing:
        status_txt, sc = "PROCESSING...", (0, 200, 255)
    elif recording:
        status_txt, sc = f"● REC  {rec_frames} frames", (255, 60, 60)
    else:
        status_txt, sc = "IDLE — press SPACE to record", (180, 180, 180)
    draw.text((15, 40), status_txt, font=font_body, fill=sc)

    # Recording pulse ring
    if recording:
        pulse = int(time.time() * 4) % 2
        r = 8 + pulse * 3
        draw.ellipse([w - 35 - r, 20 - r, w - 35 + r, 20 + r],
                     outline=(255, 50, 50), width=2)

    # Bottom bar
    draw.rectangle([0, h - 75, w, h], fill=(25, 20, 20, 190))
    draw.text((15, h - 70), "PREDICTION:", font=font_body,
              fill=(150, 150, 150))

    disp = _render_arabic(last_gloss) if last_gloss else "(no prediction yet)"
    draw.text((15, h - 52), disp, font=font_gloss, fill=(255, 255, 255))

    if last_blank is not None:
        draw.text((15, h - 18),
                  f"Blank ratio: {last_blank:.1%}", font=font_hint,
                  fill=(100, 255, 100))

    draw.text((max(15, w - 280), h - 18),
              "SPACE: Record | R: Reset | Q/ESC: Quit",
              font=font_hint, fill=(120, 120, 120))

    return cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)


# ╔══════════════════════════════════════════════════════════════════════╗
# ║              MAIN — MOBILE CAMERA LIVE LOOP                        ║
# ╚══════════════════════════════════════════════════════════════════════╝

def main():
    # ╔══════════════════════════════════════════════════════════════╗
    # ║  CONFIGURATION — edit these variables to control the run    ║
    # ╚══════════════════════════════════════════════════════════════╝

    # Camera source — pick ONE and uncomment:
    #   IP Webcam (Android):  "http://<phone-ip>:8080/video"
    #   DroidCam / iVCam:     1  (virtual webcam index)
    #   Built-in webcam:      0
    CAMERA_SOURCE = 1

    ckpt_path = DEFAULT_CHECKPOINT
    # ══════════════════════════════════════════════════════════════

    if not os.path.isfile(ckpt_path):
        print(f"ERROR: Checkpoint not found: {ckpt_path}")
        sys.exit(1)

    # ── Step 1: Load model ──
    print("\n═══ Step 1: Loading Conformer model ═══")
    model, idx2word = load_model(ckpt_path)

    # ── Step 2: Open camera ──
    print(f"\n═══ Step 2: Opening camera source: {CAMERA_SOURCE} ═══")
    cap = cv2.VideoCapture(CAMERA_SOURCE)
    if not cap.isOpened():
        print("ERROR: Cannot open camera. Check CAMERA_SOURCE.")
        sys.exit(1)

    # ── Step 3: Init MediaPipe ──
    print("\n═══ Step 3: Initializing MediaPipe Holistic ═══")
    holistic = mp.solutions.holistic.Holistic(
        static_image_mode=False,
        model_complexity=2,
        refine_face_landmarks=True,
        enable_segmentation=False,
        min_detection_confidence=0.5,
        min_tracking_confidence=0.5,
    )

    # ── State ──
    recording     = False
    recorded_frames: list[np.ndarray] = []
    last_gloss    = ""
    last_blank    = None
    processing    = False

    window_name = "Ishara — Mobile Cam Inference"
    cv2.namedWindow(window_name, cv2.WINDOW_AUTOSIZE)

    print(f"\n{'='*60}")
    print("  Live camera feed started.")
    print("  SPACE : start / stop recording")
    print("  R     : reset last prediction")
    print("  Q/ESC : quit")
    print(f"{'='*60}\n")

    try:
        while True:
            ret, frame = cap.read()
            if not ret:
                print("  Camera read error — retrying…")
                continue

            frame = cv2.flip(frame, 1)  # mirror

            # Dynamically resize the frame to prevent stretching and ensure UI elements
            # are drawn at a consistent, readable scale. cap.get() often lies about
            # resolution for virtual webcams, so we size based on the actual frame.
            h_raw, w_raw = frame.shape[:2]
            TARGET_W, TARGET_H = 960, 720
            scale = min(TARGET_W / w_raw, TARGET_H / h_raw)
            if scale != 1.0:
                interp = cv2.INTER_AREA if scale < 1.0 else cv2.INTER_LINEAR
                frame = cv2.resize(frame, (int(w_raw * scale), int(h_raw * scale)), interpolation=interp)

            fh, fw = frame.shape[:2]

            # MediaPipe on every frame (for skeleton overlay)
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            rgb.flags.writeable = False
            mp_results = holistic.process(rgb)
            rgb.flags.writeable = True

            draw_landmarks(frame, mp_results)

            # Collect frames while recording
            if recording:
                kp = extract_86_keypoints(mp_results, fw, fh)
                recorded_frames.append(kp)

            # Draw HUD
            frame = draw_hud(frame, recording, len(recorded_frames),
                             last_gloss, last_blank, processing)

            cv2.imshow(window_name, frame)

            # ── Key handling ──
            key = cv2.waitKey(1) & 0xFF

            if key == ord(' '):
                if not recording:
                    # ── START recording ──
                    recording = True
                    recorded_frames = []
                    last_gloss = ""
                    last_blank = None
                    print("  ● Recording started…")
                else:
                    # ── STOP recording → process ──
                    recording = False
                    n = len(recorded_frames)
                    print(f"  ■ Recording stopped — {n} frames captured")

                    if n < 4:
                        print("  Too few frames, skipping inference.")
                        last_gloss = "(too short)"
                        last_blank = None
                    else:
                        processing = True
                        # Quick HUD refresh so the user sees "PROCESSING"
                        ret2, fr2 = cap.read()
                        if ret2:
                            fr2 = cv2.flip(fr2, 1)
                            
                            # Ensure the "PROCESSING" frame is also resized to prevent the window
                            # from momentarily stretching back to the camera's raw resolution!
                            h_raw, w_raw = fr2.shape[:2]
                            scale2 = min(TARGET_W / w_raw, TARGET_H / h_raw)
                            if scale2 != 1.0:
                                interp2 = cv2.INTER_AREA if scale2 < 1.0 else cv2.INTER_LINEAR
                                fr2 = cv2.resize(fr2, (int(w_raw * scale2), int(h_raw * scale2)), interpolation=interp2)

                            fr2 = draw_hud(fr2, False, n,
                                           last_gloss, last_blank, True)
                            cv2.imshow(window_name, fr2)
                            cv2.waitKey(1)

                        # Stack keypoints → normalise → infer (whole window)
                        kp_seq = np.stack(recorded_frames, axis=0)  # (T,86,2)
                        features = normalise_sequence(kp_seq)       # (T,172)
                        gloss, blank = run_inference_on_chunk(
                            features, model, idx2word)

                        last_gloss = gloss if gloss else "(empty)"
                        last_blank = blank
                        processing = False

                        print(f"  → Gloss : {last_gloss}")
                        print(f"  → Blank : {blank:.1%}")
                        print(f"  → Frames: {n}  "
                              f"(≈{n / TARGET_FPS:.2f}s @ {TARGET_FPS}fps)")

            elif key == ord('r'):
                last_gloss = ""
                last_blank = None
                recorded_frames = []
                print("  Result reset.")

            elif key in (ord('q'), 27):  # Q or ESC
                break

    finally:
        cap.release()
        holistic.close()
        cv2.destroyAllWindows()
        print("\n✓ Done.\n")


if __name__ == "__main__":
    main()
