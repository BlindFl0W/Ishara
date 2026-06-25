import os
import sys
import math
import json
import time
import collections

import numpy as np
import cv2
import torch
import torch.nn as nn
import torch.nn.functional as F
import mediapipe as mp

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 1 — CONFIGURATION BLOCK                    ║
# ╚══════════════════════════════════════════════════════════════════════════════╝

# Script directory — all relative paths are anchored here, so the folder stays portable.
_DIR = os.path.dirname(os.path.abspath(__file__))

CFG = {
    # ─── Paths ───────────────────────────────────────────────────────────
    "checkpoint": os.path.join(os.path.dirname(_DIR), "assets", "best_signbart_v2.pth"),
    "vocab_json": os.path.join(os.path.dirname(_DIR), "assets", "wlasl_300_vocab.json"),

    # ─── Input Video ─────────────────────────────────────────────────────
    # Path to the video file you want to run inference on.
    "input_video": r"assets\36932_56839_69302_62510_62506_mother_tall_drink_water_water.mp4",

    # ─── MediaPipe ───────────────────────────────────────────────────────
    "complexity": 2,       # 0=fast, 1=balanced, 2=accurate

    # ─── Sliding Window ──────────────────────────────────────────────────
    "window_size": 30,
    "stride": 1,

    # ─── Word Accumulator ──────────────────────────────────────────────────
    # Blank filtering (CTC-style):
    "blank_threshold":    0.20,   # micro-windows below this conf = blank
    "blank_patience":     12,     # consecutive blanks needed to declare silence boundary

    # Boundary triggers:
    "min_micro_windows":  15,     # min valid micro-windows before a word can be emitted
    "max_micro_windows":  240,    # force emit after this many micro-windows (overflow)
    "flip_conf_threshold":0.45,   # new prediction must be this confident to trigger a flip

    # Emission:
    "emit_threshold":     0.20,   # averaged softmax must exceed this to actually emit a word

    # ─── Sentence History ────────────────────────────────────────────────
    "max_sentence_words": 15,

    # ─── Progress Print Interval ──────────────────────────────────────────
    # Print progress every N frames (set to 0 to disable)
    "progress_interval": 30,

    # ─── Inference Mode ──────────────────────────────────────────────────
    "mode": "sliding_window",  # "sliding_window" or "whole_video"

    # ─── Window Verbose Logging ───────────────────────────────────────────
    # Print every window’s top-5 prediction (only in sliding_window mode)
    "verbose_windows": True,
}

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 2 — CONSTANTS                              ║
# ╚══════════════════════════════════════════════════════════════════════════════╝
DEVICE     = "cuda" if torch.cuda.is_available() else "cpu"
MAX_FRAMES = 128    # model was trained with this pad/trim length

POSE_INDICES = [11, 12, 13, 14, 15, 16, 23, 24]
FACE_INDICES = [
    0,  13,  14,  17,  37,  39,  40,  61,  78,  80,
    81,  82,  84,  87,  88,  91,  95, 146, 178, 181,
    185, 191, 267, 269, 270, 291, 308, 310, 311, 312,
    314, 317, 318,
]

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 3 — MODEL ARCHITECTURE                     ║
# ╚══════════════════════════════════════════════════════════════════════════════╝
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
# ║                         SECTION 4 — MODEL LOADING                          ║
# ╚══════════════════════════════════════════════════════════════════════════════╝
def load_model(ckpt_path: str, vocab_path: str):
    print(f"[*] Loading vocab  : {vocab_path}")
    if not os.path.exists(vocab_path):
        raise FileNotFoundError(f"Vocab JSON not found: {vocab_path}")

    with open(vocab_path, encoding="utf-8") as f:
        vocab_data = json.load(f)
    idx2gloss = {int(k): v for k, v in vocab_data["idx2gloss"].items()}

    print(f"[*] Loading model  : {ckpt_path}")
    if not os.path.exists(ckpt_path):
        raise FileNotFoundError(f"Checkpoint not found: {ckpt_path}")

    model = SignBart(
        K=83, d_model=128, ff_dim=512, n_heads=4,
        num_enc=2, num_dec=2, num_classes=300, max_len=128, dropout=0.1,
    )

    state = torch.load(ckpt_path, map_location=DEVICE, weights_only=True)
    model.load_state_dict(state)
    model.to(DEVICE).eval()
    print(f"[*] Model ready    : device={DEVICE}")
    return model, idx2gloss

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 5 — KEYPOINT EXTRACTION                    ║
# ╚══════════════════════════════════════════════════════════════════════════════╝
def extract_83_keypoints(results, w: int, h: int) -> np.ndarray:
    kp = np.zeros((83, 2), dtype=np.float32)

    if results.pose_landmarks:
        for slot, pi in enumerate(POSE_INDICES):
            lm = results.pose_landmarks.landmark[pi]
            kp[slot, 0] = lm.x
            kp[slot, 1] = lm.y

    if results.face_landmarks:
        fl = results.face_landmarks.landmark
        for slot, fi in enumerate(FACE_INDICES):
            if fi < len(fl):
                kp[8 + slot, 0] = fl[fi].x
                kp[8 + slot, 1] = fl[fi].y

    if results.left_hand_landmarks:
        for i, lm in enumerate(results.left_hand_landmarks.landmark):
            kp[41 + i, 0] = lm.x
            kp[41 + i, 1] = lm.y

    if results.right_hand_landmarks:
        for i, lm in enumerate(results.right_hand_landmarks.landmark):
            kp[62 + i, 0] = lm.x
            kp[62 + i, 1] = lm.y

    return kp

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 6 — NORMALIZATION                          ║
# ╚══════════════════════════════════════════════════════════════════════════════╝
def advanced_part_normalize(kps: np.ndarray) -> np.ndarray:
    normed = kps.copy().astype(np.float32)
    parts = {
        "body":       (0,  41),
        "left_hand":  (41, 62),
        "right_hand": (62, 83),
    }
    for name, (s, e) in parts.items():
        part = kps[:, s:e, :]
        flat = part.reshape(-1, 2)
        valid_mask = ~np.all(flat == 0, axis=1)
        valid = flat[valid_mask]
        if len(valid) == 0:
            continue
        MARGIN = 0.05
        xmin, ymin = valid[:, 0].min(), valid[:, 1].min()
        xmax, ymax = valid[:, 0].max(), valid[:, 1].max()
        w = xmax - xmin
        h = ymax - ymin
        xmin -= MARGIN * w;  xmax += MARGIN * w
        ymin -= MARGIN * h;  ymax += MARGIN * h
        bw = max(xmax - xmin, 1e-6)
        bh = max(ymax - ymin, 1e-6)
        pt_mask = ~np.all(part == 0, axis=2)
        normed[:, s:e, 0][pt_mask] = (part[:, :, 0][pt_mask] - xmin) / bw
        normed[:, s:e, 1][pt_mask] = (part[:, :, 1][pt_mask] - ymin) / bh
    return normed

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 7 — PAD/TRIM & INFERENCE                   ║
# ╚══════════════════════════════════════════════════════════════════════════════╝
def pad_or_trim(kps: np.ndarray, max_frames=128):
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
    normed = advanced_part_normalize(kps_seq)
    padded, mask = pad_or_trim(normed, MAX_FRAMES)
    Ix = torch.tensor(padded[:, :, 0], dtype=torch.float32).unsqueeze(0).to(DEVICE)
    Iy = torch.tensor(padded[:, :, 1], dtype=torch.float32).unsqueeze(0).to(DEVICE)
    mk = torch.tensor(mask,            dtype=torch.bool   ).unsqueeze(0).to(DEVICE)
    with torch.no_grad():
        logits = model(Ix, Iy, mask=mk)
    probs = F.softmax(logits, dim=-1).squeeze(0)
    top5_probs, top5_idxs = probs.topk(5)
    pred_word  = idx2gloss[top5_idxs[0].item()]
    confidence = top5_probs[0].item()
    top5_words = [idx2gloss[i.item()] for i in top5_idxs]
    top5_p     = [v.item() for v in top5_probs]
    return pred_word, confidence, top5_words, top5_p, probs.cpu().numpy()

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 7.5 — WORD ACCUMULATOR                     ║
# ╚══════════════════════════════════════════════════════════════════════════════╝
class WordAccumulator:
    """
    Two-level sign boundary detector.
    
    Collects per-micro-window softmax vectors, detects sign boundaries via:
      (a) prediction flip  (b) silence gap  (c) overflow
    and emits one averaged prediction per sign.
    """
    def __init__(self, cfg, idx2gloss):
        self.cfg = cfg
        self.idx2gloss = idx2gloss
        self.accumulator = []
        self.blank_streak = 0
        self.running_dominant = None

    def push(self, probs: np.ndarray, pred: str, conf: float):
        if conf < self.cfg.get("blank_threshold", 0.25):
            self.blank_streak += 1
            if self.blank_streak >= self.cfg.get("blank_patience", 24):
                # Silence gap detected
                return self._emit()
            return None

        self.blank_streak = 0
        self.accumulator.append(probs)

        # Update running dominant
        avg_probs = np.mean(np.stack(self.accumulator), axis=0)
        new_dominant = self.idx2gloss[np.argmax(avg_probs)]
        
        # Check flip
        if self.running_dominant is not None and pred != self.running_dominant:
            if conf >= self.cfg.get("flip_conf_threshold", 0.45):
                if len(self.accumulator) >= self.cfg.get("min_micro_windows", 15):
                    # Save the new window to be part of the next sign
                    last_probs = self.accumulator.pop()
                    result = self._emit()
                    # Start new accumulator with the flipped window
                    self.accumulator = [last_probs]
                    self.running_dominant = pred
                    return result

        self.running_dominant = new_dominant

        # Check overflow
        if len(self.accumulator) >= self.cfg.get("max_micro_windows", 240):
            return self._emit()

        return None

    def flush(self):
        return self._emit()

    def _emit(self):
        if len(self.accumulator) < self.cfg.get("min_micro_windows", 15):
            self._reset()
            return None

        avg_probs = np.mean(np.stack(self.accumulator), axis=0)
        top1_idx = np.argmax(avg_probs)
        word_conf = avg_probs[top1_idx]
        
        if word_conf < self.cfg.get("emit_threshold", 0.30):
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
# ║                         SECTION 8 — PROGRESS BAR                           ║
# ╚══════════════════════════════════════════════════════════════════════════════╝
def print_progress(frame_idx: int, total_frames: int, status: str, inf_hz: float):
    """Prints a compact inline progress bar to the terminal."""
    if total_frames > 0:
        pct  = frame_idx / total_frames
        cols = 30
        done = int(pct * cols)
        bar  = "█" * done + "░" * (cols - done)
        sys.stdout.write(
            f"\r  [{bar}] {pct*100:5.1f}%  Frame {frame_idx:>5}/{total_frames}"
            f"  Status: {status:<10}  Inf: {inf_hz:5.1f} Hz"
        )
        sys.stdout.flush()

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         SECTION 9 — MAIN LOOP (HEADLESS)                   ║
# ╚══════════════════════════════════════════════════════════════════════════════╝
def main():
    print("=" * 60)
    print("     WLASL SIGNBART V2 — VIDEO FILE INFERENCE (HEADLESS)     ")
    print("=" * 60)

    # Resolve input video path
    input_video = CFG["input_video"]
    if not os.path.isabs(input_video):
        input_video = os.path.join(_DIR, input_video)

    if not os.path.exists(input_video):
        print(f"\n[-] ERROR: Input video not found: {input_video}")
        print("     Edit CFG['input_video'] at the top of this script.")
        return

    video_name = os.path.basename(input_video)
    print(f"[*] Input video    : {input_video}")
    print(f"[*] Device         : {DEVICE}")

    # Load model
    try:
        model, idx2gloss = load_model(CFG["checkpoint"], CFG["vocab_json"])
    except Exception as e:
        print(f"\n[-] Critical Error: {e}")
        return

    # Open video
    cap = cv2.VideoCapture(input_video)
    if not cap.isOpened():
        print(f"[-] Could not open video: {input_video}")
        return

    orig_fps     = cap.get(cv2.CAP_PROP_FPS) or 25.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    width        = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height       = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    print(f"[*] Video info     : {total_frames} frames @ {orig_fps:.2f} FPS  ({width}x{height})")
    print(f"[*] Window/Stride  : {CFG['window_size']} / {CFG['stride']}")
    print(f"[*] Mode           : {CFG.get('mode', 'sliding_window')}")
    print("-" * 60)
    print("[*] Running headless — no window will open.")
    print("[*] Detected signs will be printed below.")
    print("-" * 60)

    # Setup MediaPipe (suppress TF/protobuf warnings to keep terminal clean)
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        holistic = mp.solutions.holistic.Holistic(
            static_image_mode=False,
            model_complexity=CFG["complexity"],
            refine_face_landmarks=True,
            enable_segmentation=False,
            min_detection_confidence=0.5,
            min_tracking_confidence=0.5,
        )

    # Buffers & state
    frame_buffer     = collections.deque(maxlen=CFG["window_size"])
    sentence_history = collections.deque(maxlen=CFG["max_sentence_words"])
    all_keypoints    = []

    frame_count      = 0
    inf_tracker      = collections.deque(maxlen=15)
    t_total_start    = time.time()
    
    accumulator = WordAccumulator(CFG, idx2gloss)

    try:
        while True:
            ret, frame = cap.read()
            if not ret:
                # Clear the progress line before printing end message
                sys.stdout.write("\n")
                print("[*] End of video reached.")
                break

            fh, fw = frame.shape[:2]
            frame_count += 1

            # Run MediaPipe
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            rgb.flags.writeable = False
            import warnings
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                results = holistic.process(rgb)
            rgb.flags.writeable = True

            kp = extract_83_keypoints(results, fw, fh)
            all_keypoints.append(kp)
            frame_buffer.append(kp)

            # Determine status
            mode = CFG.get("mode", "sliding_window")
            if mode == "sliding_window":
                if len(frame_buffer) < CFG["window_size"]:
                    status_lbl = "BUFFERING"
                else:
                    status_lbl = "ACTIVE"
    
                    if frame_count % CFG["stride"] == 0:
                        win_num = frame_count // CFG["stride"]
                        win_start = max(0, frame_count - CFG["window_size"])
                        win_end   = frame_count
                        t0  = time.time()
                        seq = np.stack(list(frame_buffer), axis=0)
                        pred, conf, t5_w, t5_p, probs_np = run_inference(seq, model, idx2gloss)
                        inf_tracker.append(time.time() - t0)
    
                        # ── Per-window verbose log ──
                        if CFG.get("verbose_windows", False):
                            sys.stdout.write("\r" + " " * 100 + "\r")
                            conf_flag = "✔" if conf >= CFG.get("blank_threshold", 0.15) else "✗"
                            top5_str = "  |  ".join(
                                f"{w}:{p:.0%}" for w, p in zip(t5_w, t5_p)
                            )
                            print(
                                f"  [W{win_num:>3d}] frames {win_start:>4d}–{win_end:<4d}  "
                                f"{conf_flag} {pred:<20s}  conf={conf:.1%}  "
                                f"top5: {top5_str}"
                            )
    
                        result = accumulator.push(probs_np, pred, conf)
                        if result is not None:
                            word, word_conf, top5, num_windows = result
                            sentence_history.append(word)
                            
                            sys.stdout.write("\r" + " " * 100 + "\r")
                            print(f"\n  ✔  [WORD EMIT]  '{word}'  (avg_conf={word_conf:.1%}  |  windows={num_windows})")
                            top5_str = "  |  ".join(f"{w}:{p:.0%}" for w, p in top5)
                            print(f"     Top-5 avg   : {top5_str}")
                            print(f"     Sentence    : {' → '.join(sentence_history)}")
                            print()
            else:
                status_lbl = "COLLECTING"

            # Progress bar
            inf_hz = 1.0 / np.mean(inf_tracker) if inf_tracker else 0.0
            if CFG["progress_interval"] > 0 and frame_count % CFG["progress_interval"] == 0:
                print_progress(frame_count, total_frames, status_lbl, inf_hz)

    finally:
        sys.stdout.write("\n")
        elapsed = time.time() - t_total_start
        print("-" * 60)
        holistic.close()
        cap.release()

        print(f"[*] Processed      : {frame_count} frames in {elapsed:.1f}s")
        mode = CFG.get("mode", "sliding_window")
        if mode == "sliding_window":
            result = accumulator.flush()
            if result is not None:
                word, word_conf, top5, num_windows = result
                sentence_history.append(word)
                print(f"\n  ✔  [WORD EMIT]  '{word}'  (avg_conf={word_conf:.1%}  |  windows={num_windows})")
                top5_str = "  |  ".join(f"{w}:{p:.0%}" for w, p in top5)
                print(f"     Top-5 avg   : {top5_str}")
                print(f"     Sentence    : {' → '.join(sentence_history)}")
                print()

        if mode == "whole_video":
            if len(all_keypoints) > 0:
                seq = np.stack(all_keypoints, axis=0)
                pred, conf, t5_w, t5_p, _ = run_inference(seq, model, idx2gloss)
                print(f"[*] Whole video inference results:")
                print(f"    ✔  [PREDICTION]  '{pred}'  (conf={conf:.1%})")
                top5_str = "  |  ".join(f"{w}:{p:.0%}" for w, p in zip(t5_w, t5_p))
                print(f"       Top-5       : {top5_str}")
            else:
                print("[-] No frames processed for whole video inference.")
        else:
            if sentence_history:
                print(f"[*] Final sentence : {' → '.join(sentence_history)}")
            else:
                print("[*] Final sentence : (no signs detected)")
        print("[*] Done.")


if __name__ == "__main__":
    main()
