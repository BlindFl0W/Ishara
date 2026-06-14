import numpy as np


def is_speech(pcm: np.ndarray, threshold: float) -> bool:
    """Energy-based VAD: True when the chunk's RMS exceeds the threshold.

    Ports ai/models/real time captioning/EgypTalk ASR/audio/vad.py.
    """
    if pcm.size == 0:
        return False
    rms = float(np.sqrt(np.mean(np.square(pcm.astype(np.float64)))))
    return rms > threshold
