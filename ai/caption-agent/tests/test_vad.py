import numpy as np
from vad import is_speech


def test_silence_is_not_speech():
    silence = np.zeros(16000, dtype=np.float32)
    assert is_speech(silence, threshold=0.01) is False


def test_loud_tone_is_speech():
    t = np.linspace(0, 1, 16000, dtype=np.float32)
    tone = (0.5 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)  # RMS ~0.35
    assert is_speech(tone, threshold=0.01) is True


def test_empty_chunk_is_not_speech():
    assert is_speech(np.empty(0, dtype=np.float32), threshold=0.01) is False
