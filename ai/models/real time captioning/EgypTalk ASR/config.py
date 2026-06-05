# config.py — single source of truth for all settings

MODEL_ID = "NAMAA-Space/EgypTalk-ASR-v2"   # NeMo FastConformer model

SAMPLE_RATE = 16000                          # NeMo expects exactly 16kHz mono
CHUNK_DURATION_SECONDS = 3                   # Lower = more responsive (was 5)
                                             # NeMo FastConformer is faster → can go lower
VAD_ENERGY_THRESHOLD = 0.01                  # Skip chunks quieter than this (silence)