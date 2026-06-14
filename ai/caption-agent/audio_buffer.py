import numpy as np


class AudioChunker:
    """Accumulates float32 PCM for one track and emits fixed-size chunks."""

    def __init__(self, chunk_samples: int):
        if chunk_samples <= 0:
            raise ValueError("chunk_samples must be positive")
        self._chunk_samples = chunk_samples
        self._buf = np.empty(0, dtype=np.float32)

    def push(self, pcm: np.ndarray) -> list[np.ndarray]:
        self._buf = np.concatenate([self._buf, pcm.astype(np.float32)])
        chunks: list[np.ndarray] = []
        while self._buf.shape[0] >= self._chunk_samples:
            chunks.append(self._buf[: self._chunk_samples])
            self._buf = self._buf[self._chunk_samples :]
        return chunks

    def flush(self) -> np.ndarray | None:
        if self._buf.size == 0:
            return None
        out = self._buf
        self._buf = np.empty(0, dtype=np.float32)
        return out
