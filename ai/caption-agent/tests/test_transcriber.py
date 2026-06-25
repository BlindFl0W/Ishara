import numpy as np
import pytest
from transcriber import CaptionResult, MockTranscriber, RoutingTranscriber, build_transcriber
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
        spring_url="http://localhost:8080",
        worker_secret="dev-worker-secret",
        whisper_model_size="base.en",
        whisper_device="cpu",
        whisper_compute_type="int8",
        whisper_beam_size=5,
        nemo_model_id="NAMAA-Space/EgypTalk-ASR-v2",
        nemo_model_file="asr-egyptian-nemo-v2.0.nemo",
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


def test_build_transcriber_model_returns_router():
    # Building the router must not import torch/NeMo or load weights — that happens lazily on
    # the first transcribe() call for a given language.
    assert isinstance(build_transcriber(_cfg("model")), RoutingTranscriber)


def test_build_transcriber_unknown_backend_raises():
    with pytest.raises(NotImplementedError):
        build_transcriber(_cfg("bogus"))


class _Recorder:
    def __init__(self):
        self.langs: list[str] = []

    def transcribe(self, pcm, language):
        self.langs.append(language)
        return CaptionResult(text=f"ok {language}")


def test_router_dispatches_by_language():
    router = build_transcriber(_cfg("model"))
    whisper, nemo = _Recorder(), _Recorder()
    # Pre-seed the lazily-built sub-transcribers so no real weights load.
    router._whisper, router._nemo = whisper, nemo

    pcm = np.zeros(10, dtype=np.float32)
    router.transcribe(pcm, "EN")
    router.transcribe(pcm, "EGY")
    router.transcribe(pcm, "fr")  # unmodeled → falls back to whisper-en

    assert nemo.langs == ["EGY"]
    assert whisper.langs == ["EN", "fr"]
