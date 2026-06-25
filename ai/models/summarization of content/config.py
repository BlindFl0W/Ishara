"""
config.py — Central configuration for the Arabic Video Summarization Pipeline.
All paths, model IDs, and hyperparameters are defined here.
"""

import os

# ─────────────────────────────────────────────
#  Paths
# ─────────────────────────────────────────────

# Base project directory (same folder as this file)
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# Path to the downloaded Qwen3-4B Q6_K GGUF model
QWEN_MODEL_PATH = os.path.join(BASE_DIR, "models", "Qwen3-4B-Q6_K.gguf")

# Temporary directory for extracted audio and VAD chunks
TEMP_AUDIO_DIR = os.path.join(BASE_DIR, "temp_audio")

# Output directory for results
OUTPUT_DIR = os.path.join(BASE_DIR, "output")

# ─────────────────────────────────────────────
#  EgypTalk ASR (NAMAA-Space/EgypTalk-ASR-v2)
# ─────────────────────────────────────────────

EGYPTALK_MODEL_ID = "NAMAA-Space/EgypTalk-ASR-v2"

# EgypTalk requires 16 kHz mono WAV input
ASR_SAMPLE_RATE = 16000

# ─────────────────────────────────────────────
#  Qwen3-4B GGUF (llama-cpp-python)
# ─────────────────────────────────────────────

# Context window size for Qwen3-4B
QWEN_CONTEXT_SIZE = 4096

# Number of GPU layers to offload (0 = CPU only; increase if you have VRAM)
QWEN_GPU_LAYERS = 0

# Inference settings — non-thinking mode (/no_think) for speed
QWEN_TEMPERATURE = 0.7
QWEN_TOP_P = 0.8
QWEN_TOP_K = 20
QWEN_PRESENCE_PENALTY = 1.5

# Max tokens for normalization output (per chunk)
NORMALIZE_MAX_TOKENS = 2048

# Max tokens for per-chunk summary
CHUNK_SUMMARY_MAX_TOKENS = 512

# Max tokens for the final merged global summary
GLOBAL_SUMMARY_MAX_TOKENS = 1024

# ─────────────────────────────────────────────
#  VAD Chunker (Silero VAD)
# ─────────────────────────────────────────────

# Maximum duration (seconds) for a single chunk sent to ASR
MAX_CHUNK_DURATION_SEC = 60

# Minimum speech duration (seconds) to keep a VAD segment (filters noise)
VAD_MIN_SPEECH_SEC = 0.5

# Padding to add around each detected speech segment (seconds)
VAD_SPEECH_PAD_SEC = 0.3
