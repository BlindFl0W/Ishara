# -*- coding: utf-8 -*-
"""
Real-time preprocessing: MediaPipe Holistic → 86-point keypoint array.

PKL KEYPOINT LAYOUT (86 pts per frame, pixel coordinates):
    [0:21]   right hand (21 pts) — MediaPipe right_hand_landmarks
    [21:42]  left hand  (21 pts) — MediaPipe left_hand_landmarks
    [42:61]  lips       (19 pts) — selected from MediaPipe face_mesh (468 pts)
    [61:86]  body       (25 pts) — first 25 of MediaPipe pose_landmarks (33 pts)

Normalisation (body-centric, matching training code):
    _LEFT_SHOULDER_IDX  = 73  (raw PKL index)
    _RIGHT_SHOULDER_IDX = 72  (raw PKL index)
    chest = midpoint of shoulders
    shoulder_width = L2 distance between shoulders
    normalised = (skeleton - chest) / shoulder_width
"""

import numpy as np
import mediapipe as mp

# ═══════════════════════════════════════════════════════════════════════
# Constants
# ═══════════════════════════════════════════════════════════════════════

# Shoulder indices in the 86-point array (verified via visual debugging)
_LEFT_SHOULDER_IDX  = 73
_RIGHT_SHOULDER_IDX = 72

# MediaPipe Face Mesh — 19 lip landmark indices (inner + outer lip contour)
# These are the canonical lip indices commonly used for sign language
# that match the PKL extraction pipeline (19 points)
FACE_MESH_LIP_INDICES = [
    # Outer upper lip
    61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291,
    # Outer lower lip  
    375, 321, 405, 314, 17, 84, 181, 91
]
assert len(FACE_MESH_LIP_INDICES) == 19, f"Expected 19 lip indices, got {len(FACE_MESH_LIP_INDICES)}"

# MediaPipe Pose — first 25 of 33 landmarks (indices 0–24)
# 0=nose, 1-10=face, 11=left_shoulder, 12=right_shoulder, ...
# 23=left_hip, 24=right_hip  (landmarks 25-32 are lower legs/feet, excluded)
POSE_LANDMARK_COUNT = 25


# ═══════════════════════════════════════════════════════════════════════
# MediaPipe Holistic Setup
# ═══════════════════════════════════════════════════════════════════════

def create_holistic():
    """Create a MediaPipe Holistic instance configured for real-time."""
    return mp.solutions.holistic.Holistic(
        static_image_mode=False,
        model_complexity=1,
        smooth_landmarks=True,
        enable_segmentation=False,
        refine_face_landmarks=True,   # needed for 468-point face mesh
        min_detection_confidence=0.5,
        min_tracking_confidence=0.5,
    )


# ═══════════════════════════════════════════════════════════════════════
# Per-frame extraction
# ═══════════════════════════════════════════════════════════════════════

def extract_86_keypoints(results, frame_width: int, frame_height: int) -> np.ndarray:
    """
    Extract 86 keypoints from MediaPipe Holistic results in PIXEL coordinates.

    Returns:
        np.ndarray of shape (86, 2) in pixel space [x_px, y_px].
        Returns zeros for missing landmark groups.
    """
    keypoints = np.zeros((86, 2), dtype=np.float32)

    # ── Right hand (21 pts) → indices [0:21] ──
    if results.right_hand_landmarks:
        for i, lm in enumerate(results.right_hand_landmarks.landmark):
            keypoints[i, 0] = lm.x * frame_width
            keypoints[i, 1] = lm.y * frame_height

    # ── Left hand (21 pts) → indices [21:42] ──
    if results.left_hand_landmarks:
        for i, lm in enumerate(results.left_hand_landmarks.landmark):
            keypoints[21 + i, 0] = lm.x * frame_width
            keypoints[21 + i, 1] = lm.y * frame_height

    # ── Lips (19 pts) → indices [42:61] ──
    if results.face_landmarks:
        for j, face_idx in enumerate(FACE_MESH_LIP_INDICES):
            lm = results.face_landmarks.landmark[face_idx]
            keypoints[42 + j, 0] = lm.x * frame_width
            keypoints[42 + j, 1] = lm.y * frame_height

    # ── Body (25 pts) → indices [61:86] ──
    if results.pose_landmarks:
        for i in range(POSE_LANDMARK_COUNT):
            lm = results.pose_landmarks.landmark[i]
            keypoints[61 + i, 0] = lm.x * frame_width
            keypoints[61 + i, 1] = lm.y * frame_height

    return keypoints


# ═══════════════════════════════════════════════════════════════════════
# Sequence normalisation (matches training exactly)
# ═══════════════════════════════════════════════════════════════════════

def normalise_sequence(keypoints_seq: np.ndarray) -> np.ndarray:
    """
    Body-centric normalisation for a sequence of 86-point keyframes.

    Args:
        keypoints_seq: np.ndarray of shape (T, 86, 2) in pixel coordinates.

    Returns:
        np.ndarray of shape (T, 172) — normalised and flattened, ready for model.
    """
    if keypoints_seq.ndim != 3 or keypoints_seq.shape[0] == 0:
        return np.zeros((1, 172), dtype=np.float32)

    skeleton = keypoints_seq.astype(np.float32)

    # Shoulder anchors
    l_sh = skeleton[:, _LEFT_SHOULDER_IDX, :]   # (T, 2)
    r_sh = skeleton[:, _RIGHT_SHOULDER_IDX, :]  # (T, 2)

    # Chest midpoint
    chest = ((l_sh + r_sh) / 2.0)[:, np.newaxis, :]       # (T, 1, 2)

    # Shoulder width
    sh_width = np.linalg.norm(l_sh - r_sh, axis=1)        # (T,)
    sh_width = sh_width[:, np.newaxis, np.newaxis].clip(1e-6)  # (T, 1, 1)

    # Normalise
    normalised = (skeleton - chest) / sh_width  # (T, 86, 2)

    # Clean up NaN/Inf
    normalised = np.nan_to_num(normalised, nan=0.0, posinf=0.0, neginf=0.0)

    # Flatten: (T, 86, 2) → (T, 172)
    return normalised.reshape(normalised.shape[0], -1).astype(np.float32)
