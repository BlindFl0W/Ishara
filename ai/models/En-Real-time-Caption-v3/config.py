# Model Configurations
MODEL_SIZE = "base.en"
DEVICE = "cpu"
COMPUTE_TYPE = "int8"
BEAM_SIZE = 5
LANGUAGE = "en"

# Audio Configurations
SAMPLE_RATE = 16000
MAX_DURATION = 15          # Max seconds a single audio chunk can be
SILENCE_THRESHOLD = 0.005  # RMS energy threshold for silence
SILENCE_DURATION = 1.0     # Seconds of silence to wait before transcribing
