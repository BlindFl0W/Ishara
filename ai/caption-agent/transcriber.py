import logging
import os
import tempfile
import threading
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

    def warmup(self, language: str) -> None:
        """Preload the model for `language` so the first transcribe isn't blocked by a cold load."""
        ...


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

    def warmup(self, language: str) -> None:
        """No model to load."""


class WhisperTranscriber:
    """English ASR via faster-whisper (`base.en` by default), CPU int8.

    Heavy deps (`faster_whisper`) are imported lazily on first use so the module loads — and
    mock mode / unit tests run — without them installed. Inference is serialized by a lock since
    the model is shared across speaker tracks and faster-whisper is not guaranteed thread-safe.
    """

    def __init__(self, config: Config):
        self._model_size = config.whisper_model_size
        self._device = config.whisper_device
        self._compute_type = config.whisper_compute_type
        self._beam_size = config.whisper_beam_size
        self._model = None
        self._lock = threading.Lock()

    def _ensure_model(self) -> None:
        if self._model is None:
            from faster_whisper import WhisperModel

            logger.info(
                "loading faster-whisper '%s' (%s/%s)…",
                self._model_size, self._device, self._compute_type,
            )
            self._model = WhisperModel(
                self._model_size, device=self._device, compute_type=self._compute_type
            )
            logger.info("faster-whisper loaded")

    def transcribe(self, pcm: np.ndarray, language: str) -> CaptionResult:
        with self._lock:
            self._ensure_model()
            # faster-whisper accepts a float32 mono 16kHz numpy array directly.
            segments, _info = self._model.transcribe(
                pcm, beam_size=self._beam_size, language="en"
            )
            text = " ".join(seg.text.strip() for seg in segments if seg.text.strip())
        return CaptionResult(text=text, is_final=True)

    def warmup(self, language: str) -> None:
        with self._lock:
            self._ensure_model()


class NemoTranscriber:
    """Egyptian Arabic ASR via NeMo (EgypTalk-ASR-v2 FastConformer), CPU-viable.

    Adapted from `ai/models/real time captioning/EgypTalk ASR/`: the `.nemo` checkpoint is pulled
    from HuggingFace and restored once, then each chunk is written to a temp WAV (NeMo's
    `transcribe()` takes file paths) and decoded. Lazy deps + a per-model lock as above.
    """

    def __init__(self, config: Config):
        self._model_id = config.nemo_model_id
        self._model_file = config.nemo_model_file
        self._sample_rate = config.sample_rate
        self._model = None
        self._lock = threading.Lock()

    def _ensure_model(self) -> None:
        if self._model is None:
            import torch
            from huggingface_hub import hf_hub_download
            from nemo.collections.asr.models import ASRModel

            logger.info("loading NeMo '%s' (%s)…", self._model_id, self._model_file)
            path = hf_hub_download(repo_id=self._model_id, filename=self._model_file)
            model = ASRModel.restore_from(path)
            model = model.to("cuda" if torch.cuda.is_available() else "cpu")
            model.eval()
            self._model = model
            logger.info("NeMo loaded")

    def transcribe(self, pcm: np.ndarray, language: str) -> CaptionResult:
        import soundfile as sf

        with self._lock:
            self._ensure_model()
            # NeMo's transcribe() needs a file path. Create the temp file closed first so
            # soundfile can reopen it on Windows (no double-open lock).
            fd, tmp_path = tempfile.mkstemp(suffix=".wav")
            os.close(fd)
            try:
                sf.write(tmp_path, pcm, self._sample_rate)
                out = self._model.transcribe([tmp_path], verbose=False)
                if isinstance(out, tuple):  # some model types return (hyps, all_hyps)
                    out = out[0]
                result = out[0] if out else ""
                if hasattr(result, "text"):  # RNNT/Hypothesis objects
                    result = result.text
                elif not isinstance(result, str):
                    result = str(result)
            finally:
                os.remove(tmp_path)
        return CaptionResult(text=(result or "").strip(), is_final=True)

    def warmup(self, language: str) -> None:
        with self._lock:
            self._ensure_model()


class RoutingTranscriber:
    """Routes each chunk to the model for the speaker's spoken language (EN→whisper, EGY→NeMo).

    Sub-transcribers are created lazily and each loads its weights only on first use, so a room
    with only English speakers never pays the NeMo download/load (and vice-versa).
    """

    def __init__(self, config: Config):
        self._config = config
        self._whisper: WhisperTranscriber | None = None
        self._nemo: NemoTranscriber | None = None
        self._init_lock = threading.Lock()

    def _whisper_transcriber(self) -> WhisperTranscriber:
        if self._whisper is None:
            with self._init_lock:
                if self._whisper is None:
                    self._whisper = WhisperTranscriber(self._config)
        return self._whisper

    def _nemo_transcriber(self) -> NemoTranscriber:
        if self._nemo is None:
            with self._init_lock:
                if self._nemo is None:
                    self._nemo = NemoTranscriber(self._config)
        return self._nemo

    def transcribe(self, pcm: np.ndarray, language: str) -> CaptionResult:
        code = (language or "").strip().upper()
        if code == "EGY":
            return self._nemo_transcriber().transcribe(pcm, language)
        if code != "EN":
            logger.warning("unmodeled spoken language %r; routing to whisper-en", language)
        return self._whisper_transcriber().transcribe(pcm, language)

    def warmup(self, language: str) -> None:
        """Preload only the model for `language`, preserving the lazy-per-language behavior."""
        code = (language or "").strip().upper()
        if code == "EGY":
            self._nemo_transcriber().warmup(language)
        else:
            self._whisper_transcriber().warmup(language)


def build_transcriber(config: Config) -> Transcriber:
    if config.asr_backend == "mock":
        return MockTranscriber()
    if config.asr_backend == "model":
        # Real models routed by spoken language. Weights load lazily on first use; install the
        # model deps with `pip install -r requirements-model.txt`.
        return RoutingTranscriber(config)
    raise NotImplementedError(
        f"ASR_BACKEND={config.asr_backend!r} not supported; use 'mock' or 'model'"
    )
