import os
from config import Config


def test_from_env_reads_values(monkeypatch):
    monkeypatch.setenv("LIVEKIT_URL", "ws://localhost:7880")
    monkeypatch.setenv("LIVEKIT_API_KEY", "devkey")
    monkeypatch.setenv("LIVEKIT_API_SECRET", "secret")
    monkeypatch.setenv("ASR_BACKEND", "mock")
    monkeypatch.setenv("CAPTION_CHUNK_SECONDS", "2.5")
    monkeypatch.setenv("CAPTION_VAD_THRESHOLD", "0.02")

    cfg = Config.from_env()

    assert cfg.livekit_url == "ws://localhost:7880"
    assert cfg.livekit_api_key == "devkey"
    assert cfg.livekit_api_secret == "secret"
    assert cfg.asr_backend == "mock"
    assert cfg.sample_rate == 16000
    assert cfg.chunk_seconds == 2.5
    assert cfg.vad_threshold == 0.02
    assert cfg.chunk_samples == 40000  # 16000 * 2.5


def test_from_env_defaults(monkeypatch):
    for key in ["ASR_BACKEND", "CAPTION_CHUNK_SECONDS", "CAPTION_VAD_THRESHOLD"]:
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("LIVEKIT_URL", "ws://localhost:7880")
    monkeypatch.setenv("LIVEKIT_API_KEY", "devkey")
    monkeypatch.setenv("LIVEKIT_API_SECRET", "secret")

    cfg = Config.from_env()

    assert cfg.asr_backend == "mock"      # default
    assert cfg.chunk_seconds == 2.5       # default
    assert cfg.vad_threshold == 0.01      # default
