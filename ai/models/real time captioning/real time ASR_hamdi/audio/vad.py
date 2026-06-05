import numpy as np
from config import VAD_ENERGY_THRESHOLD

def is_speech(audio_chunk: np.ndarray) -> bool:
    """
    Simple energy-based VAD.
    Returns True if the chunk contains speech, False if it's silence.
    Prevents wasting inference time on empty audio.
    """
    rms_energy = np.sqrt(np.mean(audio_chunk ** 2))
    return rms_energy > VAD_ENERGY_THRESHOLD
