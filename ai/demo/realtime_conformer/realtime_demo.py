# -*- coding: utf-8 -*-
"""
Standalone offline webcam demo for the Isharah-1000 Conformer.
Self-contained Python script with real-time gesture triggering.
"""

import os
import sys
import time
import math
import numpy as np
import cv2
import torch
import torch.nn as nn
import torch.nn.functional as F
from scipy.interpolate import interp1d

# Arabic text overlay
from PIL import Image, ImageDraw, ImageFont
import arabic_reshaper
from bidi.algorithm import get_display

import mediapipe as mp
from mediapipe.tasks import python
from mediapipe.tasks.python import vision

# Fix Windows console encoding for Arabic text output
if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if sys.stderr and hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

# ╔══════════════════════════════════════════════════════════════════════╗
# ║                         CONSTANTS                                  ║
# ╚══════════════════════════════════════════════════════════════════════╝

TARGET_FPS = 24
_LEFT_SHOULDER_IDX  = 72
_RIGHT_SHOULDER_IDX = 73

FACE_MESH_LIP_INDICES = [
    61, 146, 91, 181, 84, 17, 314, 405, 321, 375,
    291, 308, 324, 318, 402, 317, 14, 87, 178,
]

POSE_LANDMARK_COUNT = 25

# For gestures
HOLD_FRAMES = 8
COOLDOWN_FRAMES = 45

# Change path to checkpoint accordingly
DEFAULT_CHECKPOINT = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "..", "..", "isharah-1000-conformer-pose-dataset-keypoints-pytorch-default-v1",
    "checkpoints_pose_challenge", "epoch_0677.pt",
)

FALLBACK_CHECKPOINT = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "..", "assets", "signlanguageconformer.pt"
)


GESTURE_RECOGNIZER_PATH = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "..", "..", "models", "gesture_recognizer.task"
)

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"

# ╔══════════════════════════════════════════════════════════════════════╗
# ║              MODEL ARCHITECTURE                                    ║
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
        self.depthwise = nn.Conv1d(d_model, d_model, kernel_size, padding=kernel_size // 2, groups=d_model)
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
# ║              MODEL HELPERS                                         ║
# ╚══════════════════════════════════════════════════════════════════════╝

def load_model(checkpoint_path: str):
    print(f"Loading checkpoint: {checkpoint_path}")
    ckpt = torch.load(checkpoint_path, map_location=DEVICE, weights_only=False)
    cfg = ckpt["cfg"]
    vocab = ckpt["vocab"]
    vocab_size = len(vocab) - 1
    
    model = SignLanguageConformer(vocab_size, cfg)
    model.load_state_dict(ckpt["model_state_dict"])
    model.to(DEVICE)
    model.eval()

    idx2word = {v: k for k, v in vocab.items()}
    idx2word[0] = "<blank>"
    return model, idx2word

def ctc_greedy_decode(logits: torch.Tensor, idx2word: dict, blank_id: int = 0) -> tuple[str, float]:
    preds = torch.argmax(logits, dim=-1).squeeze(0)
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
# ║              DATA PREPROCESSING                                    ║
# ╚══════════════════════════════════════════════════════════════════════╝

def _compute_crop_params(w: int, h: int):
    crop = float(min(w, h))
    return w / crop, h / crop, (w - crop) / (2.0 * crop), (h - crop) / (2.0 * crop)

def extract_86_keypoints(results, w: int, h: int) -> np.ndarray:
    sx, sy, ox, oy = _compute_crop_params(w, h)
    kp = np.zeros((86, 2), dtype=np.float32)

    if results.right_hand_landmarks:
        for i, lm in enumerate(results.right_hand_landmarks.landmark):
            kp[i, 0] = lm.x * sx - ox
            kp[i, 1] = lm.y * sy - oy

    if results.left_hand_landmarks:
        for i, lm in enumerate(results.left_hand_landmarks.landmark):
            kp[21 + i, 0] = lm.x * sx - ox
            kp[21 + i, 1] = lm.y * sy - oy

    if results.face_landmarks:
        fl = results.face_landmarks.landmark
        n = len(fl)
        for slot, fi in enumerate(FACE_MESH_LIP_INDICES):
            if fi < n:
                kp[42 + slot, 0] = fl[fi].x * sx - ox
                kp[42 + slot, 1] = fl[fi].y * sy - oy

    if results.pose_landmarks:
        for i in range(POSE_LANDMARK_COUNT):
            lm = results.pose_landmarks.landmark[i]
            kp[61 + i, 0] = lm.x * sx - ox
            kp[61 + i, 1] = lm.y * sy - oy

    return kp

def normalise_sequence(kp: np.ndarray) -> np.ndarray:
    skeleton = kp.astype(np.float32)
    l_sh = skeleton[:, _LEFT_SHOULDER_IDX, :]
    r_sh = skeleton[:, _RIGHT_SHOULDER_IDX, :]
    chest = ((l_sh + r_sh) / 2.0)[:, np.newaxis, :]
    sh_w = np.linalg.norm(l_sh - r_sh, axis=1)
    sh_w = sh_w[:, np.newaxis, np.newaxis].clip(min=1e-6)
    normed = (skeleton - chest) / sh_w
    normed = np.nan_to_num(normed, nan=0.0, posinf=0.0, neginf=0.0)
    return normed.reshape(normed.shape[0], -1).astype(np.float32)

def resample_to_24fps(keypoints: np.ndarray, timestamps_ms: np.ndarray) -> np.ndarray:
    if len(keypoints) < 2:
        return keypoints

    t = (timestamps_ms - timestamps_ms[0]) / 1000.0
    duration = t[-1]
    n_target = max(int(round(duration * TARGET_FPS)), 1)
    t_uniform = np.linspace(0.0, duration, n_target)

    kp_flat = keypoints.reshape(len(t), -1)
    f = interp1d(t, kp_flat, axis=0, kind='linear', fill_value='extrapolate')
    resampled = f(t_uniform)
    return resampled.reshape(n_target, 86, 2)

# ╔══════════════════════════════════════════════════════════════════════╗
# ║              GESTURE DETECTION                                     ║
# ╚══════════════════════════════════════════════════════════════════════╝

class GestureTrigger:
    def __init__(self):
        self.history = []
        self.cooldown = 0

    def update(self, gesture_name):
        if self.cooldown > 0:
            self.cooldown -= 1
            return None

        g = None
        if gesture_name == "Closed_Fist":
            g = "CLOSED_FIST"
        elif gesture_name == "Open_Palm":
            g = "OPEN_PALM"

        self.history.append(g)
        if len(self.history) > HOLD_FRAMES:
            self.history.pop(0)

        if len(self.history) == HOLD_FRAMES:
            if all(x == "CLOSED_FIST" for x in self.history):
                self._fire()
                return "START"
            if all(x == "OPEN_PALM" for x in self.history):
                self._fire()
                return "STOP"
        return None

    def _fire(self):
        self.cooldown = COOLDOWN_FRAMES
        self.history = []

mp_drawing  = mp.solutions.drawing_utils
mp_holistic = mp.solutions.holistic

def draw_skeleton(frame, results):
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
    try:
        return get_display(arabic_reshaper.reshape(text))
    except Exception:
        return text


def draw_hud(frame, recording, rec_frames, last_gloss, last_blank, processing, is_waiting=False):
    """Draw a compact status HUD on the live frame with a state indicator bar."""
    h, w = frame.shape[:2]

    img = Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
    draw = ImageDraw.Draw(img, "RGBA")

    font_title = _load_font("tahomabd.ttf", 18)
    font_body  = _load_font("tahoma.ttf", 13)
    font_gloss = _load_font("tahomabd.ttf", 26)
    font_hint  = _load_font("tahoma.ttf", 11)

    # Determine state and matching indicator color (RGB for PIL)
    if processing:
        status_txt = "PROCESSING..."
        sc = (255, 215, 0)      # Yellow/Gold
    elif recording:
        if is_waiting:
            status_txt = "WAIT..."
            sc = (255, 150, 0)  # Orange
        else:
            status_txt = f"● REC  {rec_frames} frames"
            sc = (50, 255, 50)  # Green
    elif last_gloss and last_gloss not in ["", "(too short)", "(empty)", "(no prediction yet)"]:
        status_txt = "DONE"
        sc = (50, 150, 255)     # Blue
    else:
        status_txt = "IDLE — hold FIST to record"
        sc = (255, 50, 50)      # Red

    # Top bar background
    draw.rectangle([0, 0, w, 60], fill=(25, 20, 20, 190))
    
    # State indicator bars at top of window and top of bottom panel
    draw.rectangle([0, 0, w, 6], fill=sc)
    draw.rectangle([0, h - 75, w, h - 70], fill=sc)

    draw.text((15, 12), "ISHARA", font=font_title, fill=(100, 180, 255))
    draw.text((110, 17), "Real-Time Demo — Whole-Window Inference",
              font=font_body, fill=(200, 200, 200))
    draw.text((15, 40), status_txt, font=font_body, fill=sc)

    # Recording pulse ring
    if recording and not is_waiting:
        pulse = int(time.time() * 4) % 2
        r = 8 + pulse * 3
        draw.ellipse([w - 35 - r, 20 - r, w - 35 + r, 20 + r],
                     outline=(255, 50, 50), width=2)

    # Bottom bar background
    draw.rectangle([0, h - 70, w, h], fill=(25, 20, 20, 190))
    draw.text((15, h - 65), "PREDICTION:", font=font_body, fill=(150, 150, 150))

    disp = _render_arabic(last_gloss) if last_gloss else "(no prediction yet)"
    draw.text((15, h - 49), disp, font=font_gloss, fill=(255, 255, 255))

    if last_blank is not None:
        draw.text((15, h - 18),
                  f"Blank ratio: {last_blank:.1%}", font=font_hint,
                  fill=(100, 255, 100))

    draw.text((max(15, w - 310), h - 18),
              "Fist: Rec | Palm: Stop | R: Reset | Q/ESC: Quit",
              font=font_hint, fill=(120, 120, 120))

    return cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)


# ╔══════════════════════════════════════════════════════════════════════╗
# ║              MAIN APP                                              ║
# ╚══════════════════════════════════════════════════════════════════════╝

def main():
    # ╔══════════════════════════════════════════════════════════════╗
    # ║  CONFIGURATION — edit these variables                       ║
    # ╚══════════════════════════════════════════════════════════════╝
    #   Camo Studio / iVCam / DroidCam: 1 (or 2, 3 …)
    #   Built-in webcam: 0
    CAMERA_SOURCE = 0

    TARGET_W, TARGET_H = 960, 720   # display window target (aspect preserved)
    # ══════════════════════════════════════════════════════════════

    checkpoint_path = DEFAULT_CHECKPOINT
    if not os.path.isfile(checkpoint_path):
        print(f"Warning: Primary checkpoint not found at {DEFAULT_CHECKPOINT}")
        if os.path.isfile(FALLBACK_CHECKPOINT):
            print(f"Using fallback checkpoint: {FALLBACK_CHECKPOINT}")
            checkpoint_path = FALLBACK_CHECKPOINT
        else:
            print("Error: Neither primary nor fallback checkpoint found.")
            print(f"Primary tried: {DEFAULT_CHECKPOINT}")
            print(f"Fallback tried: {FALLBACK_CHECKPOINT}")
            sys.exit(1)

    print("Loading model...")
    model, idx2word = load_model(checkpoint_path)

    print(f"\nOpening camera {CAMERA_SOURCE}...")
    cap = cv2.VideoCapture(CAMERA_SOURCE)
    if not cap.isOpened():
        print("Error: Could not open camera.")
        sys.exit(1)

    print("Initialising MediaPipe Holistic...")
    holistic = mp.solutions.holistic.Holistic(
        static_image_mode=False,
        model_complexity=2,
        refine_face_landmarks=True,
        enable_segmentation=False,
        min_detection_confidence=0.5,
        min_tracking_confidence=0.5,
    )

    print("Initialising MediaPipe Gesture Recognizer...")
    if not os.path.isfile(GESTURE_RECOGNIZER_PATH):
        print(f"Error: Gesture Recognizer model file not found at {GESTURE_RECOGNIZER_PATH}")
        sys.exit(1)
        
    with open(GESTURE_RECOGNIZER_PATH, "rb") as f:
        model_data = f.read()
    base_options = python.BaseOptions(model_asset_buffer=model_data)
    options = vision.GestureRecognizerOptions(base_options=base_options)
    gesture_recognizer = vision.GestureRecognizer.create_from_options(options)

    # ── State ──
    trigger          = GestureTrigger()
    recording        = False
    recorded_frames: list[tuple[float, np.ndarray]] = []
    last_gloss       = ""
    last_blank       = None
    processing       = False
    recording_start_time = 0.0

    window_name = "Isharah-1000 Real-Time"
    cv2.namedWindow(window_name, cv2.WINDOW_AUTOSIZE)

    print(f"\n{'='*60}")
    print("  Live camera feed started.")
    print("  ✊ Closed fist (hold) : start recording")
    print("  ✋ Open palm  (hold) : stop  recording + predict")
    print("  R                     : reset last prediction")
    print("  Q/ESC                 : quit")
    print(f"{'='*60}\n")

    try:
        while True:
            ret, frame = cap.read()
            if not ret:
                print("  Camera read error — retrying…")
                continue

            frame = cv2.flip(frame, 1)  # mirror

            # ── Scale to fit target window (preserves aspect ratio) ──
            # cap.set() often lies for virtual cameras, so we measure
            # the real frame and scale it.
            h_raw, w_raw = frame.shape[:2]
            scale = min(TARGET_W / w_raw, TARGET_H / h_raw)
            if scale != 1.0:
                interp = cv2.INTER_AREA if scale < 1.0 else cv2.INTER_LINEAR
                frame = cv2.resize(frame,
                                   (int(w_raw * scale), int(h_raw * scale)),
                                   interpolation=interp)

            fh, fw = frame.shape[:2]

            # ── MediaPipe Gesture Recognizer (Option B) ──
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
            recognition_result = gesture_recognizer.recognize(mp_image)
            
            top_gesture = "None"
            if recognition_result.gestures and len(recognition_result.gestures) > 0:
                top_gesture = recognition_result.gestures[0][0].category_name

            # ── Gesture trigger ──
            event = trigger.update(top_gesture)

            if event == "START" and not recording and not processing:
                recording = True
                recorded_frames = []
                last_gloss = ""
                last_blank = None
                recording_start_time = time.time()
                print("  ● Recording started…")

            elif event == "STOP" and recording:
                recording = False
                n = len(recorded_frames)
                total_duration = time.time() - recording_start_time
                print(f"  ■ Recording stopped — {n} frames captured (Duration: {total_duration:.2f}s, ignoring first 0.5s and last 1.0s)")

                if n < 4:
                    print("  Too few frames, skipping inference.")
                    last_gloss = "(too short)"
                    last_blank = None
                else:
                    # Filter frames to ignore first 0.5s and last 1.0s
                    sliced_frames = [kp for t_offset, kp in recorded_frames if 0.5 <= t_offset <= (total_duration - 1.0)]
                    
                    if len(sliced_frames) < 4:
                        print("  Warning: slicing removed too many frames. Falling back to all frames.")
                        sliced_frames = [kp for t_offset, kp in recorded_frames]

                    if len(sliced_frames) < 4:
                        print("  Too few frames, skipping inference.")
                        last_gloss = "(too short)"
                        last_blank = None
                    else:
                        processing = True
                        # Show "PROCESSING" frame immediately
                        ret2, fr2 = cap.read()
                        if ret2:
                            fr2 = cv2.flip(fr2, 1)
                            h2, w2 = fr2.shape[:2]
                            s2 = min(TARGET_W / w2, TARGET_H / h2)
                            if s2 != 1.0:
                                i2 = cv2.INTER_AREA if s2 < 1.0 else cv2.INTER_LINEAR
                                fr2 = cv2.resize(fr2, (int(w2 * s2), int(h2 * s2)), interpolation=i2)
                            fr2 = draw_hud(fr2, False, n, last_gloss, last_blank, True)
                            cv2.imshow(window_name, fr2)
                            cv2.waitKey(1)

                        kp_seq   = np.stack(sliced_frames, axis=0)  # (T, 86, 2)
                        features = normalise_sequence(kp_seq)          # (T, 172)

                        # Run model
                        x = torch.from_numpy(features).unsqueeze(0).to(DEVICE)
                        lengths = torch.tensor([features.shape[0]],
                                               dtype=torch.long, device=DEVICE)
                        with torch.no_grad():
                            logits, _ = model(x, lengths)
                        gloss, blank = ctc_greedy_decode(logits, idx2word)

                        last_gloss = gloss if gloss else "(empty)"
                        last_blank = blank
                        processing = False

                        print(f"  → Gloss : {last_gloss}")
                        print(f"  → Blank : {blank:.1%}")
                        print(f"  → Frames: {len(sliced_frames)}")

            # ── MediaPipe Holistic (Conditional Execution) ──
            mp_results = None
            if recording:
                rgb.flags.writeable = False
                mp_results = holistic.process(rgb)
                rgb.flags.writeable = True
                if mp_results is not None:
                    draw_skeleton(frame, mp_results)

            # ── Collect frames while recording ──
            is_waiting = False
            if recording and mp_results is not None:
                elapsed = time.time() - recording_start_time
                is_waiting = (elapsed < 0.5)
                kp = extract_86_keypoints(mp_results, fw, fh)
                recorded_frames.append((elapsed, kp))

            # ── HUD ──
            frame = draw_hud(frame, recording, len(recorded_frames),
                             last_gloss, last_blank, processing, is_waiting=is_waiting)

            cv2.imshow(window_name, frame)

            # ── Key handling ──
            key = cv2.waitKey(1) & 0xFF

            if key == ord('r'):
                last_gloss = ""
                last_blank = None
                recorded_frames = []
                trigger.history = []
                print("  Result reset.")

            elif key in (ord('q'), 27):
                break

    finally:
        cap.release()
        holistic.close()
        gesture_recognizer.close()
        cv2.destroyAllWindows()
        print("\n✓ Done.\n")


if __name__ == "__main__":
    main()
