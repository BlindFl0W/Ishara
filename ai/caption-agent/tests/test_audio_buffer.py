import numpy as np
from audio_buffer import AudioChunker


def test_emits_full_chunks_and_keeps_remainder():
    chunker = AudioChunker(chunk_samples=100)

    out = chunker.push(np.ones(60, dtype=np.float32))
    assert out == []  # not enough yet

    out = chunker.push(np.ones(70, dtype=np.float32))  # total 130 -> one chunk of 100, 30 left
    assert len(out) == 1
    assert out[0].shape[0] == 100

    out = chunker.push(np.ones(80, dtype=np.float32))  # 30 + 80 = 110 -> one more chunk, 10 left
    assert len(out) == 1
    assert out[0].shape[0] == 100


def test_multiple_chunks_in_one_push():
    chunker = AudioChunker(chunk_samples=50)
    out = chunker.push(np.ones(125, dtype=np.float32))  # 2 full chunks, 25 remainder
    assert len(out) == 2
    assert all(c.shape[0] == 50 for c in out)


def test_flush_returns_remainder_then_empty():
    chunker = AudioChunker(chunk_samples=50)
    chunker.push(np.ones(30, dtype=np.float32))
    rem = chunker.flush()
    assert rem is not None and rem.shape[0] == 30
    assert chunker.flush() is None
