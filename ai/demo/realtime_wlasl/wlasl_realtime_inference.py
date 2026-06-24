import os
import math
import json
import time
import collections
import threading
import queue
import numpy as np
import cv2
import torch
import torch.nn as nn
import torch.nn.functional as F
import mediapipe as mp

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 1 — CONFIGURATION BLOCK                       ║
# ╚══════════════════════════════════════════════════════════════════════════════╝

# Script directory — all relative paths are anchored here, so the folder stays portable.
_DIR = os.path.dirname(os.path.abspath(__file__))

CFG = {
    # ─── Paths ───────────────────────────────────────────────────────────
    # Checkpoint and vocab JSON live in the assets/ subfolder one level up.
    # Edit only if you store them somewhere else.
    "checkpoint": os.path.join(os.path.dirname(_DIR), "assets", "best_signbart_v2.pth"),
    "vocab_json": os.path.join(os.path.dirname(_DIR), "assets", "wlasl_300_vocab.json"),

    # ─── Camera ──────────────────────────────────────────────────────────
    "camera":     1,       # 0 = built-in, 1 = Camo Studio / virtual cam
                           # or "http://<phone-ip>:8080/video" for IP Webcam
    "width":      1280,
    "height":     720,
    "complexity": 1,       # MediaPipe model complexity: 0=fast, 1=balanced, 2=accurate

    # ─── Sliding Window ──────────────────────────────────────────────────
    "window_size": 30,     # frames per inference window
    "stride": 2,           # run inference every N frames (~6 Hz at 24 fps)
    "dynamic_stride_fast": 1,
    "wrist_velocity_threshold": 0.02,

    # ─── Keypoint Smoothing ──────────────────────────────────────────────
    "smoothing_alpha":     0.6,

    # ─── Word Accumulator ────────────────────────────────────────────────
    # Blank filtering (CTC-style):
    "blank_threshold":     0.20,  # micro-windows below this conf = blank
    "blank_patience":      3,     # stride=4 → 3 blank inferences = 12 frames ≈ 0.5s silence

    # Boundary triggers:
    "min_micro_windows":   8,     # min valid windows before emitting (≈32 frames at stride=4)
    "max_micro_windows":   80,    # force emit after this many micro-windows
    "flip_conf_threshold": 0.45,  # confidence needed to trigger a word flip
    "early_exit_threshold": 0.85, # bypass min_micro_windows if confidence is very high

    # Emission:
    "emit_threshold":      0.30,  # avg softmax must exceed this to emit (filters noise)

    # ─── Sentence History ────────────────────────────────────────────────
    "max_sentence_words": 15,

    # ─── Window Verbose Logging ───────────────────────────────────────────
    "verbose_windows": True,
}

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 2 — CONSTANTS                                ║
# ╚══════════════════════════════════════════════════════════════════════════════╝
DEVICE     = "cuda" if torch.cuda.is_available() else "cpu"
MAX_FRAMES = 128    # model was trained with this pad/trim length

# MediaPipe keypoint indices (must match asl_signbart_v2.py exactly)
POSE_INDICES = [11, 12, 13, 14, 15, 16, 23, 24]   # 8 upper-body landmarks
FACE_INDICES = [
    0,  13,  14,  17,  37,  39,  40,  61,  78,  80,
    81,  82,  84,  87,  88,  91,  95, 146, 178, 181,
    185, 191, 267, 269, 270, 291, 308, 310, 311, 312,
    314, 317, 318,
]  # 33 face mesh landmarks

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 3 — MODEL ARCHITECTURE                       ║
# ╚══════════════════════════════════════════════════════════════════════════════╗
class CoordProjection(nn.Module):
    def __init__(self, K: int, d_model: int):
        super().__init__()
        self.proj = nn.Linear(K, d_model)
        self.norm = nn.LayerNorm(d_model)

    def forward(self, x):
        return self.norm(self.proj(x))

class PositionalEncoding(nn.Module):
    def __init__(self, d_model: int, max_len: int = 512, dropout: float = 0.1):
        super().__init__()
        self.dropout = nn.Dropout(dropout)
        pe  = torch.zeros(max_len, d_model)
        pos = torch.arange(max_len).unsqueeze(1).float()
        div = torch.exp(torch.arange(0, d_model, 2).float() * (-math.log(10000.0) / d_model))
        pe[:, 0::2] = torch.sin(pos * div)
        pe[:, 1::2] = torch.cos(pos * div)
        self.register_buffer("pe", pe.unsqueeze(0))

    def forward(self, x):
        return self.dropout(x + self.pe[:, :x.size(1)])

class SignBart(nn.Module):
    def __init__(
        self,
        K           = 83,
        d_model     = 128,
        ff_dim      = 512,
        n_heads     = 4,
        num_enc     = 2,
        num_dec     = 2,
        num_classes = 300,
        max_len     = 128,
        dropout     = 0.1,
    ):
        super().__init__()
        self.proj_x = CoordProjection(K, d_model)
        self.proj_y = CoordProjection(K, d_model)
        self.pe_x = PositionalEncoding(d_model, max_len, dropout)
        self.pe_y = PositionalEncoding(d_model, max_len, dropout)

        enc_layer = nn.TransformerEncoderLayer(
            d_model=d_model, nhead=n_heads, dim_feedforward=ff_dim,
            dropout=dropout, batch_first=True, norm_first=True
        )
        self.encoder = nn.TransformerEncoder(enc_layer, num_layers=num_enc)

        dec_layer = nn.TransformerDecoderLayer(
            d_model=d_model, nhead=n_heads, dim_feedforward=ff_dim,
            dropout=dropout, batch_first=True, norm_first=True
        )
        self.decoder = nn.TransformerDecoder(dec_layer, num_layers=num_dec)

        self.norm       = nn.LayerNorm(d_model)
        self.classifier = nn.Linear(d_model, num_classes)

    def forward(self, Ix, Iy, mask=None):
        B, T, _ = Ix.shape
        pad_mask = ~mask if mask is not None else None

        x_emb = self.pe_x(self.proj_x(Ix))
        y_emb = self.pe_y(self.proj_y(Iy))

        enc_out = self.encoder(x_emb, src_key_padding_mask=pad_mask)

        dec_out = self.decoder(
            tgt=y_emb, memory=enc_out,
            tgt_key_padding_mask=pad_mask, memory_key_padding_mask=pad_mask,
        )

        dec_out = self.norm(dec_out)
        if mask is not None:
            m = mask.unsqueeze(-1).float()
            pooled = (dec_out * m).sum(1) / m.sum(1)
        else:
            pooled = dec_out.mean(1)

        return self.classifier(pooled)

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 4 — MODEL LOADING                            ║
# ╚══════════════════════════════════════════════════════════════════════════════╝
def load_model(ckpt_path: str, vocab_path: str):
    print(f"Loading vocabulary mapping from: {vocab_path}")
    if not os.path.exists(vocab_path):
        raise FileNotFoundError(f"Vocab JSON not found at: {vocab_path}\nPlease run generate_vocab.py first!")

    with open(vocab_path, encoding="utf-8") as f:
        vocab_data = json.load(f)
    idx2gloss = {int(k): v for k, v in vocab_data["idx2gloss"].items()}

    print(f"Loading model checkpoint from: {ckpt_path}")
    if not os.path.exists(ckpt_path):
        raise FileNotFoundError(f"Model checkpoint not found at: {ckpt_path}")

    model = SignBart(
        K=83, d_model=128, ff_dim=512, n_heads=4,
        num_enc=2, num_dec=2, num_classes=300, max_len=128, dropout=0.1,
    )
    
    state = torch.load(ckpt_path, map_location=DEVICE, weights_only=True)
    model.load_state_dict(state)
    model.to(DEVICE).eval()
    print(f"Model successfully loaded and moved to {DEVICE}.")
    return model, idx2gloss

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 5 — KEYPOINT EXTRACTION                      ║
# ╚══════════════════════════════════════════════════════════════════════════════╗
def extract_83_keypoints(results, w: int, h: int) -> np.ndarray:
    """
    Extract 83 keypoints from MediaPipe Holistic results.
    Returns (83, 2) array in normalized [0,1] image coordinates.
    Zero-fills missing body parts.
    """
    kp = np.zeros((83, 2), dtype=np.float32)

    # Pose → rows 0–7 (only POSE_INDICES)
    if results.pose_landmarks:
        for slot, pi in enumerate(POSE_INDICES):
            lm = results.pose_landmarks.landmark[pi]
            kp[slot, 0] = lm.x
            kp[slot, 1] = lm.y

    # Face → rows 8–40 (only FACE_INDICES)
    if results.face_landmarks:
        fl = results.face_landmarks.landmark
        for slot, fi in enumerate(FACE_INDICES):
            if fi < len(fl):
                kp[8 + slot, 0] = fl[fi].x
                kp[8 + slot, 1] = fl[fi].y

    # Left hand → rows 41–61
    if results.left_hand_landmarks:
        for i, lm in enumerate(results.left_hand_landmarks.landmark):
            kp[41 + i, 0] = lm.x
            kp[41 + i, 1] = lm.y

    # Right hand → rows 62–82
    if results.right_hand_landmarks:
        for i, lm in enumerate(results.right_hand_landmarks.landmark):
            kp[62 + i, 0] = lm.x
            kp[62 + i, 1] = lm.y

    return kp

def apply_smoothing_filter(current_kps: np.ndarray, previous_kps: np.ndarray, alpha: float) -> np.ndarray:
    """
    Applies Exponential Moving Average (EMA) smoothing to keypoints.
    If previous_kps is None, returns current_kps.
    Zero-filled missing points bypass smoothing (jump to/from zero is ignored).
    """
    if previous_kps is None:
        return current_kps.copy()
    
    smoothed = current_kps.copy()
    valid_current = ~np.all(current_kps == 0, axis=1)
    valid_previous = ~np.all(previous_kps == 0, axis=1)
    
    # Only smooth points that are valid in both current and previous frames
    both_valid = valid_current & valid_previous
    smoothed[both_valid] = alpha * current_kps[both_valid] + (1 - alpha) * previous_kps[both_valid]
    
    return smoothed

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 6 — NORMALIZATION                            ║
# ╚══════════════════════════════════════════════════════════════════════════════╗
def advanced_part_normalize(kps: np.ndarray) -> np.ndarray:
    """
    Part-wise bounding-box normalization.
    Matches asl_signbart_v2.py's preprocess_keypoints() exactly.

    Input:  (T, 83, 2)  raw normalized coords
    Output: (T, 83, 2)  part-normalized coords
    """
    normed = kps.copy().astype(np.float32)
    parts = {
        "body":       (0,  41),   # 8 pose + 33 face
        "left_hand":  (41, 62),   # 21 LH points
        "right_hand": (62, 83),   # 21 RH points
    }
    for name, (s, e) in parts.items():
        part = kps[:, s:e, :]                       # (T, K_part, 2)
        flat = part.reshape(-1, 2)

        # Find bounding box of all valid (non-zero) points
        valid_mask = ~np.all(flat == 0, axis=1)
        valid = flat[valid_mask]

        if len(valid) == 0:
            continue  # entire part absent — leave as zeros

        MARGIN = 0.05
        xmin, ymin = valid[:, 0].min(), valid[:, 1].min()
        xmax, ymax = valid[:, 0].max(), valid[:, 1].max()
        w = xmax - xmin
        h = ymax - ymin
        xmin -= MARGIN * w;  xmax += MARGIN * w
        ymin -= MARGIN * h;  ymax += MARGIN * h
        bw = max(xmax - xmin, 1e-6)
        bh = max(ymax - ymin, 1e-6)

        pt_mask = ~np.all(part == 0, axis=2)        # (T, K_part)
        normed[:, s:e, 0][pt_mask] = (part[:, :, 0][pt_mask] - xmin) / bw
        normed[:, s:e, 1][pt_mask] = (part[:, :, 1][pt_mask] - ymin) / bh

    return normed

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 7 — PAD/TRIM & INFERENCE                     ║
# ╚══════════════════════════════════════════════════════════════════════════════╗
def pad_or_trim(kps: np.ndarray, max_frames=128):
    """
    Pad or trim (T, 83, 2) sequence to (max_frames, 83, 2).
    Returns (padded_kps, mask) where mask[t]=True for valid frames.
    """
    T = kps.shape[0]
    mask = np.zeros(max_frames, dtype=bool)

    if T >= max_frames:
        kps  = kps[:max_frames]
        mask[:max_frames] = True
    else:
        pad  = np.zeros((max_frames - T, 83, 2), dtype=np.float32)
        kps  = np.concatenate([kps, pad], axis=0)
        mask[:T] = True

    return kps, mask

def run_inference(kps_seq, model, idx2gloss):
    """
    Full inference pipeline for a (T, 83, 2) keypoint sequence.

    Returns:
        pred_word  : str   — top-1 predicted gloss
        confidence : float — top-1 softmax probability
        top5_words : list[str]   — top-5 gloss words
        top5_probs : list[float] — top-5 softmax probabilities
    """
    # 1. Normalize
    normed = advanced_part_normalize(kps_seq)   # (T, 83, 2)

    # 2. Pad/trim
    padded, mask = pad_or_trim(normed, MAX_FRAMES)  # (128, 83, 2)

    # 3. Build tensors — shape: (1, 128, 83)
    Ix = torch.tensor(padded[:, :, 0], dtype=torch.float32).unsqueeze(0).to(DEVICE)
    Iy = torch.tensor(padded[:, :, 1], dtype=torch.float32).unsqueeze(0).to(DEVICE)
    mk = torch.tensor(mask,            dtype=torch.bool   ).unsqueeze(0).to(DEVICE)

    # 4. Forward pass
    with torch.no_grad():
        logits = model(Ix, Iy, mask=mk)   # (1, 300)

    # 5. Decode
    probs = F.softmax(logits, dim=-1).squeeze(0)   # (300,)
    top5_probs, top5_idxs = probs.topk(5)

    pred_word  = idx2gloss[top5_idxs[0].item()]
    confidence = top5_probs[0].item()
    top5_words = [idx2gloss[i.item()] for i in top5_idxs]
    top5_p     = [v.item() for v in top5_probs]

    return pred_word, confidence, top5_words, top5_p, probs.cpu().numpy()

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 7.5 — WORD ACCUMULATOR                       ║
# ╚══════════════════════════════════════════════════════════════════════════════╝
class WordAccumulator:
    """Two-level sign boundary detector using softmax averaging."""
    def __init__(self, cfg, idx2gloss):
        self.cfg = cfg
        self.idx2gloss = idx2gloss
        self.accumulator = []
        self.blank_streak = 0
        self.running_dominant = None

    def push(self, probs: np.ndarray, pred: str, conf: float):
        if conf < self.cfg.get("blank_threshold", 0.20):
            self.blank_streak += 1
            if self.blank_streak >= self.cfg.get("blank_patience", 12):
                return self._emit()
            return None
        self.blank_streak = 0
        self.accumulator.append(probs)
        avg_probs = np.mean(np.stack(self.accumulator), axis=0)
        
        # EARLY EXIT: If confidence is extremely high, bypass min_micro_windows
        if conf >= self.cfg.get("early_exit_threshold", 0.85):
            result = self._emit(force=True)
            # The current high-confidence frame becomes the start of the next sign if any
            self.accumulator = [probs]
            self.running_dominant = pred
            return result
        
        new_dominant = self.idx2gloss[np.argmax(avg_probs)]
        if self.running_dominant is not None and pred != self.running_dominant:
            if conf >= self.cfg.get("flip_conf_threshold", 0.45):
                if len(self.accumulator) >= self.cfg.get("min_micro_windows", 5):
                    last_probs = self.accumulator.pop()
                    result = self._emit()
                    self.accumulator = [last_probs]
                    self.running_dominant = pred
                    return result
        self.running_dominant = new_dominant
        if len(self.accumulator) >= self.cfg.get("max_micro_windows", 100):
            return self._emit()
        return None

    def _emit(self, force=False):
        if not self.accumulator:
            self._reset()
            return None
        if not force and len(self.accumulator) < self.cfg.get("min_micro_windows", 5):
            self._reset()
            return None
            
        avg_probs = np.mean(np.stack(self.accumulator), axis=0)
        top1_idx = np.argmax(avg_probs)
        word_conf = avg_probs[top1_idx]
        
        if not force and word_conf < self.cfg.get("emit_threshold", 0.20):
            self._reset()
            return None
            
        word = self.idx2gloss[top1_idx]
        top5_idxs = np.argsort(avg_probs)[::-1][:5]
        top5 = [(self.idx2gloss[i], avg_probs[i]) for i in top5_idxs]
        num_windows = len(self.accumulator)
        self._reset()
        return word, word_conf, top5, num_windows

    def _reset(self):
        self.accumulator = []
        self.blank_streak = 0
        self.running_dominant = None

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 8 — DRAW LANDMARKS & SKELETON                ║
# ╚══════════════════════════════════════════════════════════════════════════════╗
def draw_landmarks(frame, results):
    h, w, _ = frame.shape

    # 1. Pose: soft blue (80, 150, 255)
    if results.pose_landmarks:
        pose_pts = {}
        for idx in POSE_INDICES:
            lm = results.pose_landmarks.landmark[idx]
            if lm.visibility > 0.5:
                pose_pts[idx] = (int(lm.x * w), int(lm.y * h))

        pose_connections = [
            (11, 12),  # shoulders
            (11, 13), (13, 15),  # left arm
            (12, 14), (14, 16),  # right arm
            (23, 24),  # hips
            (11, 23), (12, 24),  # torso
        ]
        for start, end in pose_connections:
            if start in pose_pts and end in pose_pts:
                cv2.line(frame, pose_pts[start], pose_pts[end], (255, 150, 80), 2)

        for idx, pt in pose_pts.items():
            cv2.circle(frame, pt, 4, (255, 150, 80), -1)

    # 2. Face: electric yellow dots (255, 230, 100) — FACE_INDICES only
    if results.face_landmarks:
        fl = results.face_landmarks.landmark
        for idx in FACE_INDICES:
            if idx < len(fl):
                lm = fl[idx]
                pt = (int(lm.x * w), int(lm.y * h))
                cv2.circle(frame, pt, 2, (100, 230, 255), -1)

    # Hand connections helper
    hand_connections = [
        (0, 1), (1, 2), (2, 3), (3, 4),
        (0, 5), (5, 6), (6, 7), (7, 8),
        (5, 9), (9, 10), (10, 11), (11, 12),
        (9, 13), (13, 14), (14, 15), (15, 16),
        (13, 17), (0, 17), (17, 18), (18, 19), (19, 20)
    ]

    # 3. Left Hand: mint green (150, 250, 100)
    if results.left_hand_landmarks:
        lh_pts = [(int(lm.x * w), int(lm.y * h)) for lm in results.left_hand_landmarks.landmark]
        for start, end in hand_connections:
            if start < len(lh_pts) and end < len(lh_pts):
                cv2.line(frame, lh_pts[start], lh_pts[end], (100, 250, 150), 2)
        for pt in lh_pts:
            cv2.circle(frame, pt, 3, (100, 250, 150), -1)

    # 4. Right Hand: neon purple (120, 100, 250)
    if results.right_hand_landmarks:
        rh_pts = [(int(lm.x * w), int(lm.y * h)) for lm in results.right_hand_landmarks.landmark]
        for start, end in hand_connections:
            if start < len(rh_pts) and end < len(rh_pts):
                cv2.line(frame, rh_pts[start], rh_pts[end], (250, 100, 120), 2)
        for pt in rh_pts:
            cv2.circle(frame, pt, 3, (250, 100, 120), -1)

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 9 — HUD RENDERING                            ║
# ╚══════════════════════════════════════════════════════════════════════════════╗
def load_pil_font(font_name: str, size: int):
    """Safely loads a Windows system font, falling back to PIL default."""
    try:
        from PIL import ImageFont
        paths = [
            os.path.join(os.environ.get("WINDIR", "C:\\Windows"), "Fonts", font_name),
            font_name
        ]
        for p in paths:
            if os.path.exists(p):
                return ImageFont.truetype(p, size)
        return ImageFont.load_default()
    except Exception:
        return None

# Global caches for HUD optimizations
HUD_STATE = {
    "static_overlay": None,
    "static_alpha": 0.18,
    "fonts": {},
    "patches": {},       # Cached dynamic PIL patches (numpy arrays)
    "last_values": {},   # Track when values change
}

def get_font(name, size):
    key = f"{name}_{size}"
    if key not in HUD_STATE["fonts"]:
        HUD_STATE["fonts"][key] = load_pil_font(name, size)
    return HUD_STATE["fonts"][key]

def get_text_patch(cache_key, text, font, fill, width, height):
    """Creates or retrieves a cached transparent RGBA numpy array containing text."""
    if HUD_STATE["last_values"].get(cache_key) == text and cache_key in HUD_STATE["patches"]:
        return HUD_STATE["patches"][cache_key]
    
    from PIL import Image, ImageDraw
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    if font:
        draw.text((0, 0), text, fill=fill, font=font)
    
    patch = np.array(img)
    HUD_STATE["patches"][cache_key] = patch
    HUD_STATE["last_values"][cache_key] = text
    return patch

def overlay_patch(frame, patch, x, y):
    """Alpha composite an RGBA numpy patch onto a BGR frame."""
    ph, pw = patch.shape[:2]
    fh, fw = frame.shape[:2]
    
    if x + pw > fw: pw = fw - x
    if y + ph > fh: ph = fh - y
    if pw <= 0 or ph <= 0: return

    patch_roi = patch[:ph, :pw]
    frame_roi = frame[y:y+ph, x:x+pw]

    alpha = patch_roi[:, :, 3] / 255.0
    alpha_inv = 1.0 - alpha

    for c in range(3):
        frame_roi[:, :, c] = (alpha * patch_roi[:, :, c] + alpha_inv * frame_roi[:, :, c])

def pre_render_static_hud(w, h):
    """Pre-renders the background glassmorphic panels and static text."""
    overlay = np.zeros((h, w, 3), dtype=np.uint8)
    
    sx = w / 1280.0
    sy = h / 720.0
    def X(val): return int(val * sx)
    def Y(val): return int(val * sy)

    TOP_H  = Y(70)
    SIDE_W = X(380)
    BOT_H  = Y(105)

    cv2.rectangle(overlay, (0, 0),             (w, TOP_H),           (18, 18, 23), -1)
    cv2.rectangle(overlay, (w - SIDE_W, TOP_H),(w, h - BOT_H),       (24, 24, 30), -1)
    cv2.rectangle(overlay, (0, h - BOT_H),     (w, h),               (18, 18, 23), -1)

    cv2.line(overlay, (0, TOP_H),           (w, TOP_H),               (65, 65, 80), 1)
    cv2.line(overlay, (w - SIDE_W, TOP_H),  (w - SIDE_W, h - BOT_H), (65, 65, 80), 1)
    cv2.line(overlay, (0, h - BOT_H),       (w, h - BOT_H),           (65, 65, 80), 1)
    
    # Render static text onto the overlay using PIL
    from PIL import Image, ImageDraw
    pil_overlay = Image.fromarray(cv2.cvtColor(overlay, cv2.COLOR_BGR2RGB))
    draw = ImageDraw.Draw(pil_overlay)
    
    font_title  = get_font("tahomabd.ttf", Y(28))
    font_bold   = get_font("tahomabd.ttf", Y(18))
    font_sm     = get_font("tahoma.ttf",   Y(15))
    
    if font_title:
        draw.text((X(24), Y(18)), "ISHARA  LIVE  AI", fill=(255, 255, 255), font=font_title)
    
    sb = w - SIDE_W + X(20)
    if font_bold:
        draw.text((sb, TOP_H + Y(18)), "LIVE PREDICTIONS", fill=(100, 220, 255), font=font_bold)
        draw.text((X(24), h - BOT_H + Y(14)), "SENTENCE", fill=(100, 220, 255), font=font_bold)
    if font_sm:
        draw.text((w - X(240), h - Y(22)), "R: Reset   Q/ESC: Quit", fill=(130, 130, 145), font=font_sm)

    overlay_bgr = cv2.cvtColor(np.array(pil_overlay), cv2.COLOR_RGB2BGR)
    
    # Store the mask where overlay is drawn (non-zero)
    mask = np.any(overlay_bgr != 0, axis=-1)
    HUD_STATE["static_overlay"] = overlay_bgr
    HUD_STATE["static_mask"] = mask

def draw_hud(frame, current_word, current_conf, current_top5,
             sentence_history, fps, inf_hz, accumulator_windows):
    """
    Highly optimized HUD rendering using a pre-rendered static background
    and cached PIL patches for dynamic text.
    """
    h, w, _ = frame.shape
    
    sx = w / 1280.0
    sy = h / 720.0
    def X(val): return int(val * sx)
    def Y(val): return int(val * sy)

    TOP_H  = Y(70)
    SIDE_W = X(380)
    BOT_H  = Y(105)

    # 1. Initialize static overlay once
    if HUD_STATE["static_overlay"] is None or HUD_STATE["static_overlay"].shape[:2] != (h, w):
        pre_render_static_hud(w, h)

    # 2. Blend static overlay
    # Only blend where the mask is True to save compute
    mask = HUD_STATE["static_mask"]
    frame[mask] = cv2.addWeighted(HUD_STATE["static_overlay"], 1.0, frame, HUD_STATE["static_alpha"], 0)[mask]

    # Fonts for dynamic text
    font_body   = get_font("tahoma.ttf",   Y(18))
    font_bold   = get_font("tahomabd.ttf", Y(18))
    font_large  = get_font("tahomabd.ttf", Y(56))
    font_medium = get_font("tahomabd.ttf", Y(28))
    font_sm     = get_font("tahoma.ttf",   Y(15))

    # ── TOP BAR (Dynamic FPS) ──
    fps_text = f"FPS: {fps:.1f}   •   Inf: {inf_hz:.1f} Hz"
    patch_fps = get_text_patch("fps", fps_text, font_sm, (160, 160, 185, 255), X(300), Y(30))
    overlay_patch(frame, patch_fps, X(330), Y(24))

    # ── RIGHT SIDEBAR (Predictions) ──
    sb = w - SIDE_W + X(20)
    y_pos = TOP_H + Y(60)
    for i, (word, prob) in enumerate(current_top5):
        # Word text
        patch_word = get_text_patch(f"top5_w_{i}", word.capitalize(), font_body, (255, 255, 255, 255), X(200), Y(30))
        overlay_patch(frame, patch_word, sb, y_pos)
        
        # Prob text
        patch_prob = get_text_patch(f"top5_p_{i}", f"{prob*100:.0f}%", font_bold, (200, 200, 210, 255), X(60), Y(30))
        overlay_patch(frame, patch_prob, w - X(68), y_pos)

        # Draw rect bars directly via OpenCV
        cv2.rectangle(frame, (sb, y_pos + Y(28)), (w - X(20), y_pos + Y(40)), (68, 55, 55), -1)
        bar_w = int(prob * (SIDE_W - X(80)))
        if bar_w > 0:
            bar_color = (150, 240, 100) if prob >= 0.60 else ((80, 215, 250) if prob >= 0.30 else (100, 100, 250))
            cv2.rectangle(frame, (sb, y_pos + Y(28)), (sb + bar_w, y_pos + Y(40)), bar_color, -1)
        
        y_pos += Y(68)

    # Accumulator stats
    acc_text = f"Buffered windows: {accumulator_windows}"
    patch_acc = get_text_patch("acc", acc_text, font_sm, (175, 175, 200, 255), X(300), Y(30))
    
    # We didn't static-render "ACCUMULATOR" so let's cache it and draw it
    patch_acc_lbl = get_text_patch("acc_lbl", "ACCUMULATOR", font_bold, (150, 130, 130, 255), X(150), Y(30))
    overlay_patch(frame, patch_acc_lbl, sb, y_pos + Y(12))
    overlay_patch(frame, patch_acc, sb, y_pos + Y(40))

    # ── LATEST SIGN CARD ──
    if current_word:
        px1, py1 = X(30), TOP_H + Y(18)
        px2, py2 = X(420), TOP_H + Y(165)
        # Draw background and border with OpenCV
        cv2.rectangle(frame, (px1, py1), (px2, py2), (20, 16, 16), -1)
        cv2.rectangle(frame, (px1, py1), (px2, py2), (140, 235, 80), 2)
        
        patch_latest_lbl = get_text_patch("latest_lbl", "LATEST SIGN", font_bold, (170, 235, 120, 255), X(200), Y(30))
        overlay_patch(frame, patch_latest_lbl, px1 + X(22), py1 + Y(14))
        
        patch_curr_w = get_text_patch("curr_w", current_word.upper(), font_large, (255, 255, 255, 255), X(380), Y(70))
        overlay_patch(frame, patch_curr_w, px1 + X(22), py1 + Y(44))
        
        conf_text = f"Avg confidence: {current_conf:.1%}"
        patch_curr_c = get_text_patch("curr_c", conf_text, font_sm, (215, 190, 190, 255), X(200), Y(30))
        overlay_patch(frame, patch_curr_c, px1 + X(22), py1 + Y(118))

    # ── BOTTOM BAR (Sentence) ──
    if sentence_history:
        sent_str = "  →  ".join(sentence_history)
        # Allocate enough width for a long sentence
        patch_sent = get_text_patch("sent", sent_str, font_medium, (255, 255, 255, 255), w - X(300), Y(40))
    else:
        patch_sent = get_text_patch("sent", "Waiting for signs…", font_medium, (95, 80, 80, 255), X(400), Y(40))
    
    overlay_patch(frame, patch_sent, X(24), h - BOT_H + Y(46))

    return frame

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 10 — CAMERA DISCOVERY                        ║
# ╚══════════════════════════════════════════════════════════════════════════════╗
def discover_cameras(max_to_test=6):
    """Scans camera indices to help identify correct camera source."""
    available = []
    print("Scanning for available camera indices...")
    for idx in range(max_to_test):
        cap = cv2.VideoCapture(idx)
        if cap.isOpened():
            ret, _ = cap.read()
            if ret:
                available.append(idx)
                print(f"  [+] Found working camera at index: {idx}")
            cap.release()
    return available

def inference_worker(inf_queue, shared_state, state_lock, model, idx2gloss, accumulator):
    """Consumer thread: runs PyTorch inference and updates the WordAccumulator."""
    while shared_state["is_running"]:
        try:
            # Wait for a full sequence of keypoints (blocks until available)
            task = inf_queue.get(timeout=0.1)
            if task is None:
                continue
            
            seq, frame_count, current_stride = task
            t_inf_start = time.time()
            
            # Run deep learning model
            pred, conf, t5_w, t5_p, probs_np = run_inference(seq, model, idx2gloss)
            inf_time = time.time() - t_inf_start
            
            # Update Accumulator
            result = accumulator.push(probs_np, pred, conf)
            
            # Safely write to shared state for the UI thread
            with state_lock:
                shared_state["inf_times"].append(inf_time)
                shared_state["current_top5"] = list(zip(t5_w, t5_p))
                shared_state["accumulator_windows"] = len(accumulator.accumulator)
                
                if result is not None:
                    word, word_conf, top5, num_windows = result
                    shared_state["current_word"] = word
                    shared_state["current_conf"] = word_conf
                    shared_state["sentence_history"].append(word)
                    
                    if CFG.get("verbose_windows", False):
                        top5_str = "  |  ".join(f"{w}:{p:.0%}" for w, p in top5)
                        print(f"\n  ✔  [WORD EMIT]  '{word}'  (avg_conf={word_conf:.1%} | windows={num_windows})", flush=True)
                        print(f"     Top-5 avg   : {top5_str}", flush=True)
                        print(f"     Sentence    : {' → '.join(shared_state['sentence_history'])}", flush=True)
                        print(flush=True)
                        
            inf_queue.task_done()
        except queue.Empty:
            continue
        except Exception as e:
            print(f"[-] Inference Worker Error: {e}", flush=True)

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 11 — MAIN LOOP                               ║
# ╚══════════════════════════════════════════════════════════════════════════════╗
def main():
    print("=" * 60, flush=True)
    print("       WLASL SIGNBART V2 — REAL-TIME INFERENCE DEMO        ", flush=True)
    print("=" * 60, flush=True)

    # 1. Discover working cameras first
    working_cams = discover_cameras()
    if not working_cams:
        print("[-] WARNING: No local cameras detected. If using virtual webcam/stream,", flush=True)
        print("    ensure it is running and manually set in the config block.", flush=True)
    else:
        print(f"[*] Available local indices: {working_cams}", flush=True)
        if CFG["camera"] not in working_cams:
            print(f"[*] Suggestion: change camera index in CFG block to: {working_cams[0]}", flush=True)

    # 2. Load model and vocab
    try:
        model, idx2gloss = load_model(CFG["checkpoint"], CFG["vocab_json"])
    except Exception as e:
        print(f"\n[-] Critical Initialization Error: {e}", flush=True)
        print("Please check that generate_vocab.py has been run and model path is correct.", flush=True)
        return

    # 3. Setup MediaPipe Holistic
    holistic = mp.solutions.holistic.Holistic(
        static_image_mode=False,
        model_complexity=CFG["complexity"],
        refine_face_landmarks=True,
        enable_segmentation=False,
        min_detection_confidence=0.5,
        min_tracking_confidence=0.5,
    )

    # 4. Open Camera Source
    source = CFG["camera"]
    # Cast to integer if string representation of int is provided
    if isinstance(source, str) and source.isdigit():
        source = int(source)

    print(f"[*] Opening camera : {source}  ({CFG['width']}x{CFG['height']})", flush=True)
    cap = cv2.VideoCapture(source)
    if not cap.isOpened():
        print(f"[-] Error: Could not open camera source {source}", flush=True)
        return

    cap.set(cv2.CAP_PROP_FRAME_WIDTH,  CFG["width"])
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, CFG["height"])

    # Read actual resolution granted by the driver
    actual_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    actual_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    print(f"[*] Actual resolution: {actual_w}x{actual_h}", flush=True)

    # 5. Initialize buffers and Producer-Consumer state
    frame_buffer     = collections.deque(maxlen=CFG["window_size"])
    fps_tracker      = collections.deque(maxlen=30)
    accumulator      = WordAccumulator(CFG, idx2gloss)
    
    inf_queue   = queue.Queue(maxsize=3)
    state_lock  = threading.Lock()
    shared_state = {
        "is_running": True,
        "current_word": "",
        "current_conf": 0.0,
        "current_top5": [],
        "sentence_history": collections.deque(maxlen=CFG["max_sentence_words"]),
        "accumulator_windows": 0,
        "inf_times": collections.deque(maxlen=15),
    }

    # Start Inference Worker Thread
    worker_thread = threading.Thread(
        target=inference_worker,
        args=(inf_queue, shared_state, state_lock, model, idx2gloss, accumulator),
        daemon=True
    )
    worker_thread.start()

    print(f"[*] Window={CFG['window_size']}  base_stride={CFG['stride']}", flush=True)
    print("-" * 60, flush=True)
    print("[*] Webcam window open. Controls:", flush=True)
    print("    R      → reset sentence history", flush=True)
    print("    Q/ESC  → quit", flush=True)
    print("-" * 60, flush=True)

    frame_count = 0
    previous_kps = None
    current_stride = CFG["stride"]

    try:
        while True:
            t_start = time.time()
            ret, frame = cap.read()
            if not ret:
                time.sleep(0.01)
                continue

            frame = cv2.flip(frame, 1)
            fh, fw = frame.shape[:2]

            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            rgb.flags.writeable = False
            results = holistic.process(rgb)
            rgb.flags.writeable = True

            draw_landmarks(frame, results)

            # Extract raw keypoints
            raw_kp = extract_83_keypoints(results, fw, fh)
            
            # Apply EMA Smoothing Filter to keypoints
            kp = apply_smoothing_filter(raw_kp, previous_kps, CFG.get("smoothing_alpha", 0.6))
            
            # Dynamic Stride Calculation: Track wrist velocity (MediaPipe indices 15 and 16)
            # which map to array indices 4 and 5 in the extracted 83 keypoints since they are 
            # the 5th and 6th elements in POSE_INDICES [11, 12, 13, 14, 15, 16, 23, 24]
            if previous_kps is not None:
                lh_wrist_disp = np.linalg.norm(kp[4] - previous_kps[4])
                rh_wrist_disp = np.linalg.norm(kp[5] - previous_kps[5])
                max_disp = max(lh_wrist_disp, rh_wrist_disp)
                
                if max_disp > CFG.get("wrist_velocity_threshold", 0.02):
                    current_stride = CFG.get("dynamic_stride_fast", 1)
                else:
                    current_stride = CFG["stride"]
            else:
                current_stride = CFG["stride"]
                
            previous_kps = kp.copy()

            frame_count += 1
            frame_buffer.append(kp)

            # PRODUCER: Trigger inference every `current_stride` frames once buffer is full
            if len(frame_buffer) >= CFG["window_size"] and frame_count % current_stride == 0:
                seq = np.stack(list(frame_buffer), axis=0)
                
                # Push to queue (non-blocking, drop frame if worker is busy to maintain real-time camera)
                try:
                    inf_queue.put_nowait((seq, frame_count, current_stride))
                except queue.Full:
                    pass

            # Update FPS
            fps_tracker.append(time.time() - t_start)
            fps_hz = 1.0 / np.mean(fps_tracker) if fps_tracker else 0.0

            # Safely read shared state for HUD
            with state_lock:
                inf_hz = 1.0 / np.mean(shared_state["inf_times"]) if shared_state["inf_times"] else 0.0
                hud_word = shared_state["current_word"]
                hud_conf = shared_state["current_conf"]
                hud_top5 = shared_state["current_top5"]
                hud_history = list(shared_state["sentence_history"])
                hud_acc_windows = shared_state["accumulator_windows"]

            # Render Optimized HUD
            frame = draw_hud(
                frame=frame,
                current_word=hud_word,
                current_conf=hud_conf,
                current_top5=hud_top5,
                sentence_history=hud_history,
                fps=fps_hz,
                inf_hz=inf_hz,
                accumulator_windows=hud_acc_windows
            )

            # Resize to fit display — allow up to 1920×1080 so HUD text stays large
            display_frame = frame
            dh, dw = display_frame.shape[:2]
            if dw > 1920 or dh > 1080:
                scale = min(1920 / dw, 1080 / dh)
                display_frame = cv2.resize(display_frame, (int(dw * scale), int(dh * scale)))

            cv2.namedWindow("Ishara — Live Sign Recognition", cv2.WINDOW_NORMAL)
            cv2.resizeWindow("Ishara — Live Sign Recognition", display_frame.shape[1], display_frame.shape[0])
            cv2.imshow("Ishara — Live Sign Recognition", display_frame)

            key = cv2.waitKey(1) & 0xFF
            if key in (ord('q'), 27):
                shared_state["is_running"] = False
                break
            elif key == ord('r'):
                with state_lock:
                    shared_state["sentence_history"].clear()
                    shared_state["current_word"] = ""
                    shared_state["current_conf"] = 0.0
                    shared_state["current_top5"] = []
                accumulator._reset()
                print("[RESET] Sentence history cleared.", flush=True)

    finally:
        shared_state["is_running"] = False
        print("\n" + "-" * 60, flush=True)
        cap.release()
        holistic.close()
        cv2.destroyAllWindows()
        with state_lock:
            final_history = list(shared_state["sentence_history"])
        
        if final_history:
            print(f"[*] Final sentence : {' → '.join(final_history)}", flush=True)
        else:
            print("[*] Final sentence : (no signs detected)", flush=True)
        print("[*] Resources cleaned up. Done.", flush=True)

if __name__ == "__main__":
    main()
