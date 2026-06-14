import numpy as np
import pytest
from transcriber import CaptionResult, MockTranscriber, build_transcriber
from config import Config


def _cfg(backend: str) -> Config:
    return Config(
        livekit_url="ws://localhost:7880",
        livekit_api_key="devkey",
        livekit_api_secret="secret",
        asr_backend=backend,
        sample_rate=16000,
        chunk_seconds=2.5,
        vad_threshold=0.01,
    )


def test_mock_returns_final_caption_with_language():
    t = MockTranscriber()
    pcm = np.ones(40000, dtype=np.float32)
    result = t.transcribe(pcm, language="en")
    assert isinstance(result, CaptionResult)
    assert result.is_final is True
    assert result.text  # non-empty
    assert "en" in result.text  # language is surfaced for routing visibility


def test_mock_cycles_phrases():
    t = MockTranscriber(phrases=["a", "b"])
    pcm = np.ones(10, dtype=np.float32)
    first = t.transcribe(pcm, language="en").text
    second = t.transcribe(pcm, language="en").text
    third = t.transcribe(pcm, language="en").text
    assert first != second
    assert first == third  # cycled back


def test_build_transcriber_mock():
    assert isinstance(build_transcriber(_cfg("mock")), MockTranscriber)


def test_build_transcriber_model_not_implemented_yet():
    with pytest.raises(NotImplementedError):
        build_transcriber(_cfg("model"))
