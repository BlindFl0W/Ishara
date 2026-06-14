import queue
import numpy as np
import sounddevice as sd
from config import SAMPLE_RATE, CHUNK_DURATION_SECONDS

# Thread-safe queue: audio thread puts chunks, main thread gets them
audio_queue = queue.Queue()

def _audio_callback(indata, frames, time, status):
    """Called automatically by sounddevice for each audio block."""
    if status:
        print(f"[Audio Warning] {status}")
    audio_queue.put(indata.copy())

def create_audio_stream():
    """
    Create a sounddevice InputStream from the default microphone.
    blocksize = samples per chunk = sample_rate * chunk_duration
    """
    chunk_samples = int(SAMPLE_RATE * CHUNK_DURATION_SECONDS)

    return sd.InputStream(
        samplerate=SAMPLE_RATE,
        channels=1,           # Mono audio — Whisper expects mono
        dtype="float32",      # float32 in range [-1.0, 1.0]
        blocksize=chunk_samples,
        callback=_audio_callback
    )
