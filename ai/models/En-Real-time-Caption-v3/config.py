# Model Configurations
MODEL_SIZE = "small"  # Changed to multilingual 'base' model
DEVICE = "cpu"
COMPUTE_TYPE = "int8"
BEAM_SIZE = 5
LANGUAGE = None      # Set to None for automatic language detection

# Audio Configurations
SAMPLE_RATE = 16000
MAX_DURATION = 15          # Max seconds a single audio chunk can be
SILENCE_THRESHOLD = 0.005  # RMS energy threshold for silence
SILENCE_DURATION = 1.0     # Seconds of silence to wait before transcribing
