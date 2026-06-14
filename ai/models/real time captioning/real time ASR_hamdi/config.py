# config.py — single source of truth for all settings

MODEL_ID = "itshamdi404/Egy_Arabic_whisper-small"
LANGUAGE = "ar"                    # Arabic — required for this model
TASK = "transcribe"
SAMPLE_RATE = 16000                # Whisper expects exactly 16kHz
CHUNK_DURATION_SECONDS = 5     # Audio chunk size sent to the model
                                   # Lower = more responsive, less accurate
                                   # Higher = more accurate, more latency
VAD_ENERGY_THRESHOLD = 0.01       # Skip chunks quieter than this (silence)
