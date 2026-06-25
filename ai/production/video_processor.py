# -*- coding: utf-8 -*-
"""
video_processor.py — Single Responsibility: turn a raw video file into
model-ready feature tensors.

Public API
----------
extract_features(video_path)
    High-level facade: video path → normalised (T, 172) ndarray for the Conformer.

extract_all_features(video_path)
    Efficient dual-model extraction: single MediaPipe pass →
    (conformer_features (T, 172), signbart_keypoints (T, 83, 2)).

Lower-level functions (also exported for testing / streaming use):
    read_video_at_24fps(video_path)               → List[BGR frames]
    extract_keypoints_from_frames(frames)          → (T, 86, 2) ndarray  [Conformer]
    extract_signbart_keypoints_from_frames(frames) → (T, 83, 2) ndarray  [SignBart]
    normalise_sequence(kp)                         → (T, 172) ndarray
"""

import atexit
import logging

import cv2
import mediapipe as mp
import numpy as np

from signbart_model import POSE_INDICES as _SB_POSE_IDX, FACE_INDICES as _SB_FACE_IDX

logger = logging.getLogger(__name__)

# ── Constants ─────────────────────────────────────────────────────────────────

TARGET_FPS = 24

# Shoulder anchor rows in the assembled 86-pt array.
#   Body block starts at index 61.  Pose landmark N → row 61+N.
#   Pose 11 (LEFT_SHOULDER)  → 72
#   Pose 12 (RIGHT_SHOULDER) → 73
_LEFT_SHOULDER_IDX  = 72
_RIGHT_SHOULDER_IDX = 73

# 19 Face Mesh lip indices matching the Kaggle PKL lip block (slots 42–60).
FACE_MESH_LIP_INDICES = [
    61, 146, 91, 181, 84, 17, 314, 405, 321, 375,
    291, 308, 324, 318, 402, 317, 14, 87, 178,
]

POSE_LANDMARK_COUNT = 25


# ── MediaPipe Holistic — singleton (loaded once at worker startup) ─────────────
#
# model_complexity trade-offs:
#   complexity=0 → fast, misses subtle hand/face details
#   complexity=1 → good accuracy, ~2-3× faster than complexity=2
#   complexity=2 → maximum accuracy, very slow (~8-15s per call)
logger.info("Loading MediaPipe Holistic at worker startup (complexity=2)...")
_holistic = mp.solutions.holistic.Holistic(
    static_image_mode=False,
    model_complexity=2,
    refine_face_landmarks=True,
    enable_segmentation=False,
    min_detection_confidence=0.5,
    min_tracking_confidence=0.5,
)
logger.info("MediaPipe Holistic loaded successfully.")


def _close_holistic():
    """Cleanly release MediaPipe resources when the worker process exits."""
    try:
        _holistic.close()
        logger.info("MediaPipe Holistic closed.")
    except Exception:
        pass


atexit.register(_close_holistic)


# ── Video I/O — 24 FPS sampling ───────────────────────────────────────────────

def read_video_at_24fps(video_path: str) -> list[np.ndarray]:
    """
    Read a local video file and return BGR frames sampled at 24 FPS.

    Logic: calculate which source frames to keep based on the ratio
    between the source FPS and the target 24 FPS.
    """
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise FileNotFoundError(f"Cannot open video: {video_path}")

    src_fps     = cap.get(cv2.CAP_PROP_FPS)
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    if src_fps <= 0:
        src_fps = 30.0  # fallback

    logger.info(f"Video source: {w}x{h} @ {src_fps:.2f} FPS | {total_frames} frames")

    duration_s = total_frames / src_fps
    n_target   = max(int(round(duration_s * TARGET_FPS)), 1)
    target_indices = set()
    for i in range(n_target):
        src_idx = int(round(i * src_fps / TARGET_FPS))
        if src_idx < total_frames:
            target_indices.add(src_idx)
    target_indices = sorted(target_indices)

    frames, idx, ti = [], 0, 0
    while True:
        ret, frame = cap.read()
        if not ret:
            break
        if ti < len(target_indices) and idx == target_indices[ti]:
            frames.append(frame)
            ti += 1
        idx += 1

    cap.release()
    logger.info(
        f"Sampled {len(frames)} frames at {TARGET_FPS} FPS "
        f"(duration ≈ {len(frames) / TARGET_FPS:.2f}s)"
    )
    return frames


# ── MediaPipe keypoint extraction ─────────────────────────────────────────────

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
        n  = len(fl)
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
    """
    Run MediaPipe Holistic on all frames and return (T, 86, 2).

    Reuses the module-level singleton _holistic instead of re-initialising
    on every call (saves ~8-15s of startup time per task).
    """
    all_kp   = []
    detected = 0
    for frame in frames:
        rgb     = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        results = _holistic.process(rgb)
        h, w    = frame.shape[:2]
        kp      = extract_86_keypoints(results, w, h)
        all_kp.append(kp)
        if results.pose_landmarks:
            detected += 1

    logger.info(f"Pose detected in {detected}/{len(frames)} frames")
    return np.stack(all_kp, axis=0)  # (T, 86, 2)


# ── SignBart 83-keypoint extraction ────────────────────────────────────────────

def _extract_83_keypoints(results, n_face_landmarks: int) -> np.ndarray:
    """
    Extract 83 raw normalized MediaPipe keypoints from a Holistic result.

    Layout: [0:8] Pose | [8:41] Face | [41:62] Left Hand | [62:83] Right Hand
    Coordinates are raw MediaPipe normalized values (x, y in [0, 1]),
    matching the NPZ format used during SignBart training.
    Returns zeros for any missing landmark group.
    """
    kp = np.zeros((83, 2), dtype=np.float32)

    # Pose (8 points)
    if results.pose_landmarks:
        for out_i, src_i in enumerate(_SB_POSE_IDX):
            lm = results.pose_landmarks.landmark[src_i]
            kp[out_i, 0] = lm.x
            kp[out_i, 1] = lm.y

    # Face (33 points)
    if results.face_landmarks and n_face_landmarks > 0:
        fl = results.face_landmarks.landmark
        for out_i, src_i in enumerate(_SB_FACE_IDX):
            if src_i < n_face_landmarks:
                kp[8 + out_i, 0] = fl[src_i].x
                kp[8 + out_i, 1] = fl[src_i].y

    # Left hand (21 points)
    if results.left_hand_landmarks:
        for i, lm in enumerate(results.left_hand_landmarks.landmark):
            kp[41 + i, 0] = lm.x
            kp[41 + i, 1] = lm.y

    # Right hand (21 points)
    if results.right_hand_landmarks:
        for i, lm in enumerate(results.right_hand_landmarks.landmark):
            kp[62 + i, 0] = lm.x
            kp[62 + i, 1] = lm.y

    return kp


def extract_signbart_keypoints_from_frames(frames: list[np.ndarray]) -> np.ndarray:
    """
    Run MediaPipe Holistic on all frames and return (T, 83, 2) for SignBart.

    Uses raw normalized MediaPipe coordinates (x, y in [0, 1]) to match
    the NPZ format used during SignBart training. Part-wise bounding-box
    normalization is applied later inside run_signbart_inference().

    Reuses the module-level singleton _holistic.
    """
    all_kp   = []
    detected = 0
    for frame in frames:
        rgb     = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        results = _holistic.process(rgb)
        n_face  = len(results.face_landmarks.landmark) if results.face_landmarks else 0
        kp      = _extract_83_keypoints(results, n_face)
        all_kp.append(kp)
        if results.pose_landmarks:
            detected += 1

    logger.info(f"[SignBart] Pose detected in {detected}/{len(frames)} frames")
    return np.stack(all_kp, axis=0)  # (T, 83, 2)


# ── Body-centric normalisation ────────────────────────────────────────────────

def normalise_sequence(kp: np.ndarray) -> np.ndarray:
    """
    Body-centric normalisation — exact replica of preprocess_pkl_sample().

    Input:  (T, 86, 2) crop-space coordinates
    Output: (T, 172)   normalised and flattened
    """
    skeleton = kp.astype(np.float32)
    l_sh  = skeleton[:, _LEFT_SHOULDER_IDX, :]             # (T, 2)
    r_sh  = skeleton[:, _RIGHT_SHOULDER_IDX, :]            # (T, 2)
    chest = ((l_sh + r_sh) / 2.0)[:, np.newaxis, :]        # (T, 1, 2)
    sh_w  = np.linalg.norm(l_sh - r_sh, axis=1)            # (T,)
    sh_w  = sh_w[:, np.newaxis, np.newaxis].clip(min=1e-6)  # (T, 1, 1)
    normed = (skeleton - chest) / sh_w
    normed = np.nan_to_num(normed, nan=0.0, posinf=0.0, neginf=0.0)
    return normed.reshape(normed.shape[0], -1).astype(np.float32)  # (T, 172)


# ── Public facade ─────────────────────────────────────────────────────────────

def extract_features(video_path: str) -> np.ndarray:
    """
    High-level facade: video file → model-ready feature array for the Conformer.

    Composes the three lower-level steps:
        read_video_at_24fps → extract_keypoints_from_frames → normalise_sequence

    Parameters
    ----------
    video_path : str
        Path to a local video file (.mp4, .webm, .mov, .avi).

    Returns
    -------
    np.ndarray, shape (T, 172)
        Body-centric normalised keypoint sequence ready for the Conformer.

    Raises
    ------
    FileNotFoundError
        If the video file cannot be opened.
    ValueError
        If the video contains too few frames to run inference.
    """
    logger.info(f"[VideoProcessor] Reading video: {video_path}")
    frames = read_video_at_24fps(video_path)

    if len(frames) == 0:
        raise ValueError(f"No frames extracted from video: {video_path}")
    if len(frames) < 4:
        raise ValueError(
            f"Too few frames ({len(frames)}) extracted from video: {video_path}"
        )

    logger.info(f"[VideoProcessor] Extracting keypoints from {len(frames)} frames")
    keypoints = extract_keypoints_from_frames(frames)  # (T, 86, 2)

    logger.info("[VideoProcessor] Normalising keypoint sequence")
    features = normalise_sequence(keypoints)           # (T, 172)

    return features


def extract_all_features(video_path: str) -> tuple[np.ndarray, np.ndarray]:
    """
    Efficient dual-model extraction: single MediaPipe pass for both models.

    Reads the video once, runs MediaPipe once per frame, and simultaneously
    assembles both the Conformer (86-kp crop-space) and SignBart (83-kp raw)
    feature representations.

    Parameters
    ----------
    video_path : str
        Path to a local video file (.mp4, .webm, .mov, .avi).

    Returns
    -------
    conformer_features : np.ndarray, shape (T, 172)
        Body-centric normalised keypoints for the SignLanguageConformer.
    signbart_keypoints : np.ndarray, shape (T, 83, 2)
        Raw normalised keypoints for SignBart (part normalization applied later
        inside run_signbart_inference).

    Raises
    ------
    FileNotFoundError
        If the video file cannot be opened.
    ValueError
        If the video contains too few frames to run inference.
    """
    logger.info(f"[VideoProcessor] Reading video: {video_path}")
    frames = read_video_at_24fps(video_path)

    if len(frames) == 0:
        raise ValueError(f"No frames extracted from video: {video_path}")
    if len(frames) < 4:
        raise ValueError(
            f"Too few frames ({len(frames)}) extracted from video: {video_path}"
        )

    logger.info(f"[VideoProcessor] Single-pass extraction for {len(frames)} frames")

    # Single MediaPipe pass: build both keypoint arrays simultaneously
    conformer_kps = []
    signbart_kps  = []
    detected      = 0

    for frame in frames:
        rgb     = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        results = _holistic.process(rgb)
        h, w    = frame.shape[:2]
        n_face  = len(results.face_landmarks.landmark) if results.face_landmarks else 0

        conformer_kps.append(extract_86_keypoints(results, w, h))
        signbart_kps.append(_extract_83_keypoints(results, n_face))

        if results.pose_landmarks:
            detected += 1

    logger.info(f"[VideoProcessor] Pose detected in {detected}/{len(frames)} frames")

    conf_kp_arr = np.stack(conformer_kps, axis=0)     # (T, 86, 2)
    sb_kp_arr   = np.stack(signbart_kps,  axis=0)     # (T, 83, 2)

    logger.info("[VideoProcessor] Normalising Conformer keypoint sequence")
    conformer_features = normalise_sequence(conf_kp_arr)   # (T, 172)

    # SignBart normalization happens inside run_signbart_inference()
    return conformer_features, sb_kp_arr
