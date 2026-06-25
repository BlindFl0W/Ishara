"""
config.py — Central configuration for the CPU-Optimized Text Summarization Pipeline.
All paths, model settings, and hyperparameters are defined here.
"""

import os

# ─────────────────────────────────────────────
#  Paths
# ─────────────────────────────────────────────

# Base project directory (same folder as this file)
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# Path to the Qwen2.5-1.5B Q4_K_M GGUF model (~1.04 GB)
TEXT_MODEL_PATH = os.path.join(BASE_DIR, "models", "qwen2.5-1.5b-instruct-q4_k_m.gguf")

# Output directory for generated summaries
OUTPUT_DIR = os.path.join(BASE_DIR, "output")

# ─────────────────────────────────────────────
#  Model Settings (Qwen2.5-1.5B GGUF)
# ─────────────────────────────────────────────

# Context window for text model (8k is ideal for CPU; model supports up to 32k)
TEXT_CONTEXT_SIZE = 8192

# ─────────────────────────────────────────────
#  CPU Optimization
# ─────────────────────────────────────────────

# Bind threads to physical CPU cores only (avoids hyper-threading overhead)
try:
    import psutil
    CPU_THREADS = psutil.cpu_count(logical=False) or os.cpu_count() or 4
except ImportError:
    logical = os.cpu_count() or 8
    CPU_THREADS = max(1, logical // 2) if logical > 2 else logical

# Batch size for the prompt evaluation / prefill phase on CPU
CPU_BATCH_SIZE = 512

# ─────────────────────────────────────────────
#  Text Chunking
# ─────────────────────────────────────────────

# Target maximum word count per chunk sent to the LLM
TEXT_CHUNK_SIZE_WORDS = 1000

# Word overlap between consecutive chunks to preserve context
TEXT_CHUNK_OVERLAP_WORDS = 150

# ─────────────────────────────────────────────
#  LLM Inference Settings
# ─────────────────────────────────────────────

# Low temperature for factual, deterministic summaries
LLM_TEMPERATURE = 0.0

# Sampling settings
LLM_TOP_P = 0.8
LLM_TOP_K = 20

# Max tokens for per-chunk summary output
CHUNK_SUMMARY_MAX_TOKENS = 512

# Max tokens for the final merged global summary
GLOBAL_SUMMARY_MAX_TOKENS = 1024
