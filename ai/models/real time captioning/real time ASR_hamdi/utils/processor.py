import numpy as np
from config import SAMPLE_RATE

def preprocess_audio(audio_chunk: np.ndarray) -> np.ndarray:
    """
    Prepare a raw audio chunk for the Whisper model.
    - Flatten stereo to mono (if needed)
    - Normalize amplitude to [-1.0, 1.0]
    """
    audio = audio_chunk.flatten()  # Shape: (N,) — 1D array

    # Normalize to prevent clipping / quiet recordings
    max_val = np.max(np.abs(audio))
    if max_val > 0:
        audio = audio / max_val

    return audio
