import logging
from dataclasses import dataclass
from typing import Protocol

import numpy as np

from config import Config

logger = logging.getLogger("caption-agent.transcriber")


@dataclass
class CaptionResult:
    text: str
    is_final: bool = True


class Transcriber(Protocol):
    def transcribe(self, pcm: np.ndarray, language: str) -> CaptionResult: ...


class MockTranscriber:
    """Returns placeholder text; logs the language so routing is observable."""

    _DEFAULT_PHRASES = [
        "[mock caption] hello everyone",
        "[mock caption] can you hear me",
        "[mock caption] testing one two three",
    ]

    def __init__(self, phrases: list[str] | None = None):
        self._phrases = phrases or list(self._DEFAULT_PHRASES)
        self._i = 0

    def transcribe(self, pcm: np.ndarray, language: str) -> CaptionResult:
        phrase = self._phrases[self._i % len(self._phrases)]
        self._i += 1
        logger.info("mock transcribe: lang=%s samples=%d", language, pcm.shape[0])
        return CaptionResult(text=f"{phrase} ({language})", is_final=True)


def build_transcriber(config: Config) -> Transcriber:
    if config.asr_backend == "mock":
        return MockTranscriber()
    # Real backends (faster-whisper EN, NeMo EGY) arrive in the "real ASR models" plan.
    raise NotImplementedError(
        f"ASR_BACKEND={config.asr_backend!r} not implemented yet; use ASR_BACKEND=mock"
    )
