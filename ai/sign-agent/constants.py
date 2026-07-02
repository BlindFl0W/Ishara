# sign-agent/constants.py
#
# FROZEN wire-contract constants for the real-time sign-language pipeline.
# Both the server agent and the frontend mock must agree on every value here.
# Do NOT change any constant without updating both sides.
#
# ── Topics ────────────────────────────────────────────────────────────────────
KEYPOINT_TOPIC     = "sign-keypoints"   # client → agent  (lossy binary Float32Array batches)
SIGN_TEXT_TOPIC    = "sign-text"        # agent → watchers (reliable JSON, merged into captions panel)
SIGNING_CTRL_TOPIC = "signing-ctrl"     # client → all clients (reliable JSON, browser-only broadcast)
SIGN_SEGMENT_TOPIC = "sign-segment"     # client → agent  (reliable JSON, utterance boundaries)

# ── Keypoint / feature layout ─────────────────────────────────────────────────
#
# The real model (Isharah-1000 Conformer, epoch_0677.pt) consumes 86 keypoints
# in (x, y) pairs = 172 floats per frame, after body-centric normalisation.
#
# Extraction pipeline (ref: ai/demo/realtime_conformer/test_video_inference.py):
#   1. MediaPipe Holistic run on each frame, resampled to TARGET_FPS.
#   2. 86 keypoints assembled per frame in the order below.
#   3. Crop-space coordinate simulation (1:1 square center-crop).
#   4. Body-centric normalisation: subtract shoulder midpoint, divide by
#      shoulder width → values are scale-invariant, roughly in [-2, 2].
#   5. Flatten to (T, 172) — this is the model input.
#
# 86-keypoint layout (each row is one (x, y) pair):
#   rows  0-20   right hand    — 21 MediaPipe hand landmarks
#   rows 21-41   left hand     — 21 MediaPipe hand landmarks
#   rows 42-60   lips          — 19 Face Mesh lip landmarks
#                               (FACE_MESH_LIP_INDICES = [61,146,91,181,84,17,
#                                314,405,321,375,291,308,324,318,402,317,14,87,178])
#   rows 61-85   body (pose)   — 25 MediaPipe pose landmarks (POSE_LANDMARK_COUNT=25)
#
# Shoulder anchor rows (used in normalisation):
#   row 72 = Pose landmark 11 (LEFT_SHOULDER)   → body block starts at row 61
#   row 73 = Pose landmark 12 (RIGHT_SHOULDER)
#
FEATURE_DIM  = 172           # floats per normalised frame (86 keypoints × 2)
N_KEYPOINTS  = 86            # total landmark rows before flatten
COORDS_PER_KP = 2            # (x, y) only — no z, no visibility

# Keypoint block boundaries (in row indices within the 86-row array):
KP_RIGHT_HAND_ROWS  = (0,  21)    # rows 0-20
KP_LEFT_HAND_ROWS   = (21, 42)    # rows 21-41
KP_LIPS_ROWS        = (42, 61)    # rows 42-60
KP_POSE_ROWS        = (61, 86)    # rows 61-85

# Shoulder rows (within the normalised 86-row array, used for body-centric norm):
LEFT_SHOULDER_ROW  = 72   # pose landmark 11
RIGHT_SHOULDER_ROW = 73   # pose landmark 12

# Batch header layout (first two floats of every Float32Array batch):
#   batch[0] = seq        – monotonic batch counter (wraps at float32 precision)
#   batch[1] = frameCount – number of frames N in this batch
#   batch[2 .. 2 + N*FEATURE_DIM) – N frames × FEATURE_DIM floats, row-major
BATCH_HEADER_SIZE = 2       # header floats before frame data begins

# ── Temporal parameters ───────────────────────────────────────────────────────
#
# The model was trained on 24-FPS video (TARGET_FPS = 24 in the inference script).
# The frontend must resample / capture at this rate so frame counts match training.
#
TARGET_FPS     = 24         # camera / extraction frame rate (matches training pipeline)
WINDOW_SECONDS = 5.0        # model input window length   → 5.0 × 24 = 120 frames
STRIDE_SECONDS = 1.0        # window emission cadence     → 1.0 × 24 = 24 frames/stride

# Convenience: pre-computed frame counts at TARGET_FPS
WINDOW_FRAMES = int(TARGET_FPS * WINDOW_SECONDS)   # 120
STRIDE_FRAMES = max(1, int(TARGET_FPS * STRIDE_SECONDS))  # 2

# Default config assumed_fps (mirrors TARGET_FPS; override via SIGN_ASSUMED_FPS env var)
ASSUMED_FPS = TARGET_FPS   # 24

# ── Manual (SPACE-key) segmentation ──────────────────────────────────────────
#
# These constants are shared by the server (agent.py, keypoint_buffer.py) and
# the frontend (useSignSegmentControl.ts). Do NOT change without updating both.
#
SEGMENT_ACTION_START = "start"  # payload action value — opens an utterance
SEGMENT_ACTION_END   = "end"    # payload action value — closes an utterance
MIN_SEGMENT_FRAMES   = 4        # skip inference on shorter utterances (matches demo n<4)
MAX_SEGMENT_SECONDS  = 20.0     # hard cap on one accumulated utterance (drop-oldest beyond)

# ── Result payload keys (sign-text JSON) ──────────────────────────────────────
# { "id": "<hex>", "text": "<gloss>", "speakerIdentity": "<userId>",
#   "signerTag": "ArSL",  "final": true, "seq": <int> }
SIGNER_TAG = "ArSL"         # displayed in the captions panel as "Name [ArSL]"
WLASL_SIGNER_TAG = "ASL"

# ── WLASL / SignBart Constants ────────────────────────────────────────────────
WLASL_FEATURE_DIM = 166      # floats per raw frame (83 keypoints × 2)
WLASL_N_KEYPOINTS = 83       # total landmarks before flatten

# WLASL keypoint layout matching signbart_model.py
# Layout: [0:8] Pose subset | [8:41] Face subset | [41:62] Left Hand | [62:83] Right Hand
WLASL_KP_POSE_ROWS = (0, 8)
WLASL_KP_FACE_ROWS = (8, 41)
WLASL_KP_LEFT_HAND_ROWS = (41, 62)
WLASL_KP_RIGHT_HAND_ROWS = (62, 83)

# ── Normalisation value ranges (informational) ────────────────────────────────
# After body-centric normalisation, coordinates are roughly in [-2, 2].
# Zero-padded missing landmarks (hand not detected) remain at 0.0.
NORM_VALUE_RANGE = (-2.0, 2.0)
