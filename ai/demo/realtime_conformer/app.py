# -*- coding: utf-8 -*-
"""
Ishara — Real-Time Arabic Sign Language Recognition (Pose Challenge Conformer)
═══════════════════════════════════════════════════════════════════════════════
Uses your laptop camera + MediaPipe Holistic to capture 86-point keyframes
in real-time, buffers them into a sliding window, and runs the trained
SignLanguageConformer (epoch_0677.pt) for CTC-greedy gloss decoding.

Controls:
    SPACE  — Toggle recording on/off
    R      — Reset / clear the current buffer
    Q/ESC  — Quit

Usage:
    python app.py
    python app.py --checkpoint path/to/epoch_XXXX.pt
    python app.py --camera 1            # select camera index
    python app.py --window-size 90      # change buffer size (frames)
"""

import os
import sys

# Fix Windows console encoding for Arabic text output
if sys.stdout and hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
if sys.stderr and hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')

import time
import argparse
import collections
import numpy as np
import cv2
import torch
import torch.nn.functional as F
import mediapipe as mp

# Local imports
from model import SignLanguageConformer
from preprocessing import create_holistic, extract_86_keypoints, normalise_sequence


# ═══════════════════════════════════════════════════════════════════════
# Defaults
# ═══════════════════════════════════════════════════════════════════════

DEFAULT_CHECKPOINT = os.path.join(
    os.path.dirname(__file__), "..", "..",
    "isharah-1000-conformer-pose-dataset-keypoints-pytorch-default-v1",
    "checkpoints_pose_challenge", "epoch_0677.pt"
)

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"


# ═══════════════════════════════════════════════════════════════════════
# Model Loading
# ═══════════════════════════════════════════════════════════════════════

def load_model(checkpoint_path: str):
    """Load the SignLanguageConformer from a training checkpoint."""
    print(f"Loading checkpoint: {checkpoint_path}")
    ckpt = torch.load(checkpoint_path, map_location=DEVICE, weights_only=False)

    cfg   = ckpt["cfg"]
    vocab = ckpt["vocab"]

    # vocab_size = len(vocab) - 1  (subtract <blank> which is index 0)
    vocab_size = len(vocab) - 1

    model = SignLanguageConformer(vocab_size, cfg)
    model.load_state_dict(ckpt["model_state_dict"])
    model.to(DEVICE)
    model.eval()

    # Build reverse mapping: index → word
    idx2word = {v: k for k, v in vocab.items()}
    idx2word[0] = "<blank>"

    metrics = ckpt.get("metrics", {})
    print(f"  Model loaded | output_size={model.output_size} | vocab words={vocab_size}")
    print(f"  Epoch: {ckpt.get('epoch', '?')} | Val WER: {metrics.get('val_wer', '?'):.4f} | "
          f"Val Acc: {metrics.get('val_acc', '?'):.2f}%")
    print(f"  Device: {DEVICE}")

    return model, vocab, idx2word, cfg


# ═══════════════════════════════════════════════════════════════════════
# CTC Greedy Decode
# ═══════════════════════════════════════════════════════════════════════

def ctc_greedy_decode(logits: torch.Tensor, idx2word: dict, blank_id: int = 0) -> str:
    """
    CTC greedy decoding on model output.

    Args:
        logits: (1, T, vocab_size)
        idx2word: index → word mapping
        blank_id: CTC blank index (0)

    Returns:
        Decoded gloss string (Arabic words separated by spaces)
    """
    preds = torch.argmax(logits, dim=-1).squeeze(0)  # (T,)
    collapsed = preds.unique_consecutive()
    tokens = collapsed[collapsed != blank_id].tolist()

    words = []
    for idx in tokens:
        word = idx2word.get(idx, "<unk>")
        if word not in ("<blank>", "<unk>"):
            words.append(word)

    return " ".join(words)


# ═══════════════════════════════════════════════════════════════════════
# Drawing Utilities
# ═══════════════════════════════════════════════════════════════════════

# MediaPipe drawing utilities
mp_drawing = mp.solutions.drawing_utils
mp_holistic = mp.solutions.holistic


def draw_landmarks_on_frame(frame, results):
    """Draw skeleton landmarks on the camera frame."""
    # Draw pose landmarks (blue)
    if results.pose_landmarks:
        mp_drawing.draw_landmarks(
            frame, results.pose_landmarks, mp_holistic.POSE_CONNECTIONS,
            mp_drawing.DrawingSpec(color=(255, 100, 50), thickness=2, circle_radius=2),
            mp_drawing.DrawingSpec(color=(200, 160, 80), thickness=1),
        )

    # Draw left hand (green)
    if results.left_hand_landmarks:
        mp_drawing.draw_landmarks(
            frame, results.left_hand_landmarks, mp_holistic.HAND_CONNECTIONS,
            mp_drawing.DrawingSpec(color=(50, 255, 100), thickness=2, circle_radius=2),
            mp_drawing.DrawingSpec(color=(80, 200, 120), thickness=1),
        )

    # Draw right hand (red)
    if results.right_hand_landmarks:
        mp_drawing.draw_landmarks(
            frame, results.right_hand_landmarks, mp_holistic.HAND_CONNECTIONS,
            mp_drawing.DrawingSpec(color=(50, 100, 255), thickness=2, circle_radius=2),
            mp_drawing.DrawingSpec(color=(80, 120, 200), thickness=1),
        )

    # Draw lip points (magenta circles)
    if results.face_landmarks:
        from preprocessing import FACE_MESH_LIP_INDICES
        h, w = frame.shape[:2]
        for face_idx in FACE_MESH_LIP_INDICES:
            lm = results.face_landmarks.landmark[face_idx]
            cx, cy = int(lm.x * w), int(lm.y * h)
            cv2.circle(frame, (cx, cy), 2, (255, 0, 255), -1)


def draw_hud(frame, state: dict):
    """Draw the HUD overlay on the frame."""
    h, w = frame.shape[:2]

    # Semi-transparent top bar
    overlay = frame.copy()
    cv2.rectangle(overlay, (0, 0), (w, 64), (15, 15, 25), -1)
    cv2.addWeighted(overlay, 0.75, frame, 0.25, 0, frame)

    # Title
    cv2.putText(frame, "ISHARA", (16, 28),
                cv2.FONT_HERSHEY_SIMPLEX, 0.7, (130, 140, 255), 2)
    cv2.putText(frame, "Real-Time Sign Recognition", (110, 28),
                cv2.FONT_HERSHEY_SIMPLEX, 0.45, (160, 170, 190), 1)

    # Status indicators
    is_recording = state.get("recording", False)
    buffer_len   = state.get("buffer_len", 0)
    max_buffer   = state.get("max_buffer", 90)
    fps          = state.get("fps", 0)

    # Recording indicator
    if is_recording:
        # Pulsing red dot
        t = time.time()
        pulse = int(128 + 127 * np.sin(t * 6))
        cv2.circle(frame, (w - 30, 32), 8, (0, 0, pulse), -1)
        cv2.putText(frame, "REC", (w - 70, 38),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 0, 255), 1)
    else:
        cv2.putText(frame, "PAUSED", (w - 90, 38),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.45, (100, 100, 140), 1)

    # FPS
    cv2.putText(frame, f"FPS: {fps:.0f}", (16, 52),
                cv2.FONT_HERSHEY_SIMPLEX, 0.4, (100, 180, 100), 1)

    # Buffer progress bar
    bar_x, bar_y, bar_w, bar_h = 16, h - 40, w - 32, 12
    cv2.rectangle(frame, (bar_x, bar_y), (bar_x + bar_w, bar_y + bar_h),
                  (40, 40, 60), -1)
    fill_w = int(bar_w * min(buffer_len / max(max_buffer, 1), 1.0))
    bar_color = (100, 200, 100) if is_recording else (80, 80, 120)
    cv2.rectangle(frame, (bar_x, bar_y), (bar_x + fill_w, bar_y + bar_h),
                  bar_color, -1)
    cv2.putText(frame, f"Buffer: {buffer_len}/{max_buffer} frames",
                (bar_x, bar_y - 6),
                cv2.FONT_HERSHEY_SIMPLEX, 0.35, (160, 170, 190), 1)

    # Controls help at bottom
    cv2.putText(frame, "SPACE: Record | R: Reset | Q: Quit",
                (bar_x, h - 8),
                cv2.FONT_HERSHEY_SIMPLEX, 0.35, (100, 100, 130), 1)


def draw_results(frame, gloss: str, confidence: float = 0.0):
    """Draw recognition results on the frame."""
    h, w = frame.shape[:2]

    if not gloss:
        return

    # Semi-transparent result box
    box_h = 80
    overlay = frame.copy()
    cv2.rectangle(overlay, (0, 64), (w, 64 + box_h), (20, 20, 35), -1)
    cv2.addWeighted(overlay, 0.8, frame, 0.2, 0, frame)

    # Result label
    cv2.putText(frame, "Recognized Glosses:", (16, 88),
                cv2.FONT_HERSHEY_SIMPLEX, 0.4, (130, 140, 180), 1)

    # Gloss text (Arabic — rendered with OpenCV; may need Arabic font for full support)
    # OpenCV doesn't natively support RTL, but the text will still be visible
    cv2.putText(frame, gloss, (16, 120),
                cv2.FONT_HERSHEY_SIMPLEX, 0.65, (180, 200, 255), 2)

    # Confidence bar
    if confidence > 0:
        conf_w = int((w - 32) * min(confidence, 1.0))
        cv2.rectangle(frame, (16, 134), (16 + conf_w, 140),
                      (100, 180, 255), -1)


# ═══════════════════════════════════════════════════════════════════════
# Main Loop
# ═══════════════════════════════════════════════════════════════════════

def main():
    parser = argparse.ArgumentParser(
        description="Ishara — Real-Time Sign Language Recognition (Pose Challenge Conformer)"
    )
    parser.add_argument("--checkpoint", type=str, default=DEFAULT_CHECKPOINT,
                        help="Path to the model checkpoint (.pt)")
    parser.add_argument("--camera", type=int, default=0,
                        help="Camera device index (default: 0)")
    parser.add_argument("--window-size", type=int, default=90,
                        help="Number of frames to buffer before inference (default: 90)")
    parser.add_argument("--min-frames", type=int, default=16,
                        help="Minimum frames required for inference (default: 16)")
    parser.add_argument("--width", type=int, default=960,
                        help="Camera frame width (default: 960)")
    parser.add_argument("--height", type=int, default=540,
                        help="Camera frame height (default: 540)")
    args = parser.parse_args()

    # ── Load model ──
    ckpt_path = os.path.abspath(args.checkpoint)
    if not os.path.exists(ckpt_path):
        print(f"ERROR: Checkpoint not found: {ckpt_path}")
        sys.exit(1)

    model, vocab, idx2word, cfg = load_model(ckpt_path)

    # ── Open camera ──
    print(f"\nOpening camera {args.camera}...")
    cap = cv2.VideoCapture(args.camera)
    if not cap.isOpened():
        print("ERROR: Cannot open camera")
        sys.exit(1)

    cap.set(cv2.CAP_PROP_FRAME_WIDTH, args.width)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, args.height)
    actual_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    actual_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    print(f"  Camera resolution: {actual_w}x{actual_h}")

    # ── Init MediaPipe Holistic ──
    holistic = create_holistic()

    # ── State ──
    frame_buffer = []                          # list of (86, 2) arrays
    recording    = False
    current_gloss = ""
    current_confidence = 0.0
    fps_counter  = collections.deque(maxlen=30)
    inference_time = 0.0

    window_name = "Ishara - Real-Time Sign Recognition"
    cv2.namedWindow(window_name, cv2.WINDOW_NORMAL)
    cv2.resizeWindow(window_name, args.width, args.height)

    print(f"\n{'='*60}")
    print(f"  Ishara Real-Time Demo")
    print(f"  Window size: {args.window_size} frames | Min frames: {args.min_frames}")
    print(f"  Controls: SPACE=Record, R=Reset, Q/ESC=Quit")
    print(f"{'='*60}\n")

    try:
        while True:
            t_start = time.time()

            ret, frame = cap.read()
            if not ret:
                print("Camera read failed, retrying...")
                continue

            # Flip for mirror effect
            frame = cv2.flip(frame, 1)
            frame_h, frame_w = frame.shape[:2]

            # ── MediaPipe inference ──
            frame_rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            frame_rgb.flags.writeable = False
            results = holistic.process(frame_rgb)
            frame_rgb.flags.writeable = True

            # ── Draw skeleton ──
            draw_landmarks_on_frame(frame, results)

            # ── Buffer keypoints if recording ──
            if recording:
                kp = extract_86_keypoints(results, frame_w, frame_h)
                frame_buffer.append(kp)

                # Auto-infer when buffer is full
                if len(frame_buffer) >= args.window_size:
                    recording = False
                    print(f"[AUTO] Buffer full ({len(frame_buffer)} frames). Running inference...")
                    gloss, conf, t = _do_inference(frame_buffer, model, idx2word, args)
                    current_gloss = gloss
                    current_confidence = conf
                    inference_time = t
                    print(f"  -> Gloss: {gloss}")
                    print(f"  -> Confidence: {conf:.2f} | Inference: {t*1000:.0f}ms")

            # ── Draw HUD ──
            t_elapsed = time.time() - t_start
            fps_counter.append(t_elapsed)
            avg_fps = 1.0 / (sum(fps_counter) / len(fps_counter)) if fps_counter else 0

            draw_hud(frame, {
                "recording":  recording,
                "buffer_len": len(frame_buffer),
                "max_buffer": args.window_size,
                "fps":        avg_fps,
            })

            # ── Draw results ──
            draw_results(frame, current_gloss, current_confidence)

            # ── Show ──
            cv2.imshow(window_name, frame)

            # ── Handle keys ──
            key = cv2.waitKey(1) & 0xFF

            if key == ord('q') or key == 27:  # Q or ESC
                break

            elif key == ord(' '):  # SPACE — toggle recording
                if not recording:
                    recording = True
                    frame_buffer = []
                    current_gloss = ""
                    current_confidence = 0.0
                    print("[REC] Recording started...")
                else:
                    recording = False
                    if len(frame_buffer) >= args.min_frames:
                        print(f"[REC] Stopped. Running inference on {len(frame_buffer)} frames...")
                        gloss, conf, t = _do_inference(frame_buffer, model, idx2word, args)
                        current_gloss = gloss
                        current_confidence = conf
                        inference_time = t
                        print(f"  -> Gloss: {gloss}")
                        print(f"  -> Confidence: {conf:.2f} | Inference: {t*1000:.0f}ms")
                    else:
                        print(f"[REC] Stopped. Too few frames ({len(frame_buffer)}), "
                              f"need at least {args.min_frames}")

            elif key == ord('r'):  # R — reset
                frame_buffer = []
                current_gloss = ""
                current_confidence = 0.0
                recording = False
                print("[RESET] Buffer cleared")

    except KeyboardInterrupt:
        print("\nInterrupted by user.")
    finally:
        cap.release()
        holistic.close()
        cv2.destroyAllWindows()
        print("Done.")


def _do_inference(frame_buffer, model, idx2word, args):
    """Run inference on the buffered keypoints."""
    # Stack buffer: list of (86, 2) → (T, 86, 2)
    keypoints_seq = np.stack(frame_buffer, axis=0)

    # Normalise → (T, 172)
    features = normalise_sequence(keypoints_seq)

    # To tensor → (1, T, 172)
    x = torch.from_numpy(features).unsqueeze(0).to(DEVICE)
    input_lengths = torch.tensor([features.shape[0]], dtype=torch.long, device=DEVICE)

    # Inference
    t0 = time.time()
    with torch.no_grad():
        logits, sub_len = model(x, input_lengths)
    t1 = time.time()

    # Confidence = mean max softmax probability (excluding blank)
    probs = F.softmax(logits, dim=-1)
    max_probs = probs.max(dim=-1).values.mean().item()

    # Decode
    gloss = ctc_greedy_decode(logits, idx2word, blank_id=0)

    return gloss, max_probs, t1 - t0



if __name__ == "__main__":
    main()
