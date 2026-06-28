import logging
import os
import tempfile
import threading
import time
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

    Weights are provisioned download-if-missing via provision.ensure_whisper() (mirrors
    sign-agent); in Docker they are baked at build time so the check is instant.
    """

    def __init__(self, config: Config):
        self._model_size = config.whisper_model_size
        self._assets_dir = config.assets_dir
        self._revision = config.whisper_model_revision
        self._device = config.whisper_device
        self._compute_type = config.whisper_compute_type
        self._beam_size = config.whisper_beam_size
        self._model = None
        self._model_path: str | None = None
        self._lock = threading.Lock()

    def provision(self) -> str:
        """Ensure the faster-whisper weights are on disk; return their local directory path."""
        from provision import ensure_whisper
        return ensure_whisper(self._model_size, self._revision, self._assets_dir)

    def _ensure_model(self) -> None:
        if self._model is None:
            from faster_whisper import WhisperModel

            if self._model_path is None:
                self._model_path = self.provision()
            logger.info(
                "loading faster-whisper '%s' from %s (%s/%s)…",
                self._model_size, self._model_path, self._device, self._compute_type,
            )
            self._model = WhisperModel(
                self._model_path, device=self._device, compute_type=self._compute_type
            )
            logger.info(
                "faster-whisper loaded | device=%s compute=%s",
                self._device, self._compute_type,
            )

    def transcribe(self, pcm: np.ndarray, language: str) -> CaptionResult:
        duration_s = len(pcm) / 16000.0
        logger.info(
            "[1/3] INPUT  → lang=%s samples=%d (%.2fs)",
            language, len(pcm), duration_s,
        )
        with self._lock:
            self._ensure_model()
            t0 = time.perf_counter()
            # faster-whisper returns a lazy generator; materialize it so inference
            # completes inside the timed block before we join the text.
            segments, info = self._model.transcribe(
                pcm, beam_size=self._beam_size, language="en"
            )
            segment_list = list(segments)
            elapsed = time.perf_counter() - t0

        logger.info(
            "[2/3] INFER  → whisper lang_prob=%.2f segments=%d elapsed=%.2fs",
            info.language_probability, len(segment_list), elapsed,
        )
        text = " ".join(seg.text.strip() for seg in segment_list if seg.text.strip())
        logger.info("[3/3] OUTPUT → text=%r final=True", text)
        return CaptionResult(text=text, is_final=True)

    def warmup(self, language: str) -> None:
        with self._lock:
            self._ensure_model()


class NemoTranscriber:
    """Egyptian Arabic ASR via NeMo (EgypTalk-ASR-v2 FastConformer), CPU-viable.

    Adapted from `ai/models/real time captioning/EgypTalk ASR/`: the `.nemo` checkpoint is
    provisioned download-if-missing via provision.ensure_nemo() (mirrors sign-agent), restored
    once, then each chunk is written to a temp WAV and decoded. Lazy deps + a per-model lock.
    """

    def __init__(self, config: Config):
        self._model_id = config.nemo_model_id
        self._model_file = config.nemo_model_file
        self._assets_dir = config.assets_dir
        self._revision = config.nemo_model_revision
        self._sample_rate = config.sample_rate
        self._model = None
        self._model_path: str | None = None
        self._lock = threading.Lock()

    def provision(self) -> str:
        """Ensure the NeMo checkpoint is on disk; return its local file path."""
        from provision import ensure_nemo
        return ensure_nemo(self._model_id, self._model_file, self._revision, self._assets_dir)

    def _ensure_model(self) -> None:
        if self._model is None:
            import torch
            from nemo.collections.asr.models import ASRModel

            if self._model_path is None:
                self._model_path = self.provision()
            logger.info(
                "loading NeMo '%s' from %s…",
                self._model_id, self._model_path,
            )
            model = ASRModel.restore_from(self._model_path)
            device = "cuda" if torch.cuda.is_available() else "cpu"
            model = model.to(device)
            model.eval()
            self._model = model
            logger.info("NeMo loaded | device=%s", device)

    def transcribe(self, pcm: np.ndarray, language: str) -> CaptionResult:
        import soundfile as sf

        duration_s = len(pcm) / float(self._sample_rate)
        logger.info(
            "[1/3] INPUT  → lang=%s samples=%d (%.2fs)",
            language, len(pcm), duration_s,
        )
        with self._lock:
            self._ensure_model()
            # NeMo's transcribe() needs a file path. Create the temp file closed first so
            # soundfile can reopen it on Windows (no double-open lock).
            fd, tmp_path = tempfile.mkstemp(suffix=".wav")
            os.close(fd)
            try:
                sf.write(tmp_path, pcm, self._sample_rate)
                t0 = time.perf_counter()
                out = self._model.transcribe([tmp_path], verbose=False)
                elapsed = time.perf_counter() - t0
                if isinstance(out, tuple):  # some model types return (hyps, all_hyps)
                    out = out[0]
                result = out[0] if out else ""
                if hasattr(result, "text"):  # RNNT/Hypothesis objects
                    result = result.text
                elif not isinstance(result, str):
                    result = str(result)
            finally:
                os.remove(tmp_path)

        logger.info("[2/3] INFER  → nemo elapsed=%.2fs", elapsed)
        text = (result or "").strip()
        logger.info("[3/3] OUTPUT → text=%r final=True", text)
        return CaptionResult(text=text, is_final=True)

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

    def provision(self) -> None:
        """Ensure both model checkpoints are on disk (download-if-missing).

        Download only — no torch import, no model load. Safe to call at agent
        startup so the slow download happens before any meeting rather than on
        the first join.
        """
        self._whisper_transcriber().provision()
        self._nemo_transcriber().provision()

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
