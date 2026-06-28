import logging
import random
import threading
import time
from dataclasses import dataclass
from typing import Protocol

import numpy as np

from config import Config
from constants import (
    FEATURE_DIM,
    KP_LEFT_HAND_ROWS,
    KP_LIPS_ROWS,
    KP_POSE_ROWS,
    KP_RIGHT_HAND_ROWS,
    N_KEYPOINTS,
    NORM_VALUE_RANGE,
)

logger = logging.getLogger("sign-agent.translator")

# A small vocabulary for the mock so logs are readable Arabic SL glosses.
_MOCK_WORDS = [
    "مرحبا", "شكرا", "من_فضلك", "نعم", "لا", "أنا", "أنت", "هو", "اسم",
    "أين", "ماذا", "كيف", "فهمت", "أعد", "ببطء", "بسرعة", "آسف", "مرة_أخرى",
    "توقف", "ابدأ", "انتهى", "انتظر", "تعال", "اذهب", "هنا", "هناك",
    "اليوم", "غدا", "ماء", "طعام",
]


@dataclass
class SignResult:
    text: str
    is_final: bool = True


class Translator(Protocol):
    def translate(self, window: np.ndarray, is_segment: bool = False) -> SignResult:
        """Translate one window of keypoints (shape: T × 172) into a SignResult.

        The window contains body-centric-normalised (x, y) coordinates,
        arranged as 86 keypoints per frame flattened to 172 floats:
          rows  0-20   right hand (21 landmarks)
          rows 21-41   left hand  (21 landmarks)
          rows 42-60   lips       (19 landmarks)
          rows 61-85   body pose  (25 landmarks)

        ``is_segment`` marks the window as one complete SPACE-key utterance (manual
        segmentation), so implementations should finalize immediately rather than
        running cross-window stability debounce.
        """
        ...

    def warmup(self) -> None:
        """Preload the model so the first translate() is not blocked by a cold load."""
        ...


class MockTranslator:
    """Returns a random Arabic gloss; sleeps to simulate GPU inference latency.

    The blocking sleep is **deliberate**: the agent calls this via
    ``asyncio.to_thread``, so the artificial delay exercises the thread-offload
    and per-signer backpressure paths exactly as the real Conformer will.

    Mock data validation
    --------------------
    The mock logs the window shape and a per-block presence summary to confirm
    the pipeline is delivering correctly shaped, realistically valued frames:
    - shape must be (T, 172)
    - values should be mostly in NORM_VALUE_RANGE [-2, 2] after body-centric norm
    - right/left hand blocks may be all-zero (hand not detected)
    """

    def __init__(self, delay_seconds: float = 0.3):
        self._delay = delay_seconds
        self._rng = random.Random()

    def translate(self, window: np.ndarray, is_segment: bool = False) -> SignResult:
        # is_segment is irrelevant to the mock — it always returns a final gloss.
        T, D = window.shape
        assert D == FEATURE_DIM, (
            f"MockTranslator: expected window width {FEATURE_DIM}, got {D}. "
            f"Check FEATURE_DIM in constants.py."
        )

        # Reshape to (T, 86, 2) for per-block inspection
        kp = window.reshape(T, N_KEYPOINTS, 2)
        rh_active = not np.allclose(kp[:, KP_RIGHT_HAND_ROWS[0]:KP_RIGHT_HAND_ROWS[1]], 0)
        lh_active = not np.allclose(kp[:, KP_LEFT_HAND_ROWS[0]:KP_LEFT_HAND_ROWS[1]], 0)
        pose_active = not np.allclose(kp[:, KP_POSE_ROWS[0]:KP_POSE_ROWS[1]], 0)
        val_min, val_max = window.min(), window.max()

        logger.info(
            "mock translate: window=(%d, %d) | rh=%s lh=%s pose=%s | "
            "val_range=[%.2f, %.2f] | simulating %.2fs inference",
            T, D,
            "✓" if rh_active else "–",
            "✓" if lh_active else "–",
            "✓" if pose_active else "–",
            val_min, val_max,
            self._delay,
        )

        time.sleep(self._delay)   # simulate blocking GPU work
        word = self._rng.choice(_MOCK_WORDS)
        return SignResult(text=word, is_final=True)

    def warmup(self) -> None:
        logger.info("mock translator warmed up (no-op)")


class ConformerTranslator:
    """Real Isharah-1000 Conformer (sign→gloss) + Gloss→Text Transformer.

    Behaviour (see docs/REALTIME_SIGN_MODEL.md):

    * **KD-1/KD-7** — checkpoints are provisioned download-if-missing from the
      *public* HF repo via ``provision.ensure_local`` (no token), then loaded once.
    * **KD-2** — the incoming window is already body-centric-normalised ``(T, 172)``;
      no MediaPipe / no re-normalisation here.  ``translate`` does only
      tensor → Conformer → CTC greedy decode.
    * **KD-4** — high-blank windows are gated out (``is_final=False``); a gloss is
      only marked final once it repeats across ``stability_windows`` windows, which
      collapses the ~98%-overlap duplicate stream.
    * **KD-3** — the *full* pipeline is exercised: on a finalized gloss the
      gloss→text model runs and its natural-Arabic output is **logged** for
      validation.  The client data stream still carries the raw gloss.

    Lazy load + a per-instance lock (KD-6): the model loads on first ``translate``
    or an explicit ``warmup``; the lock serialises the shared model across the
    per-signer worker threads that call in via ``asyncio.to_thread``.
    """

    def __init__(self, config: Config):
        self._cfg = config
        self._blank_max = config.sign_blank_ratio_max
        self._stable_n = config.sign_stability_windows
        self._log_g2t = config.sign_log_gloss2text
        self._lock = threading.Lock()

        self._model = None
        self._idx2word = None
        self._g2t = None
        self._g_vocab = None
        self._t_vocab = None

        # Stability tracking (KD-4).
        self._last_gloss: str | None = None
        self._stable_count = 0

    def provision(self) -> tuple[str, str]:
        """Ensure both checkpoints are on disk (download-if-missing); return their paths.

        Download only — no torch import, no model load. Safe to call at agent
        startup so the (slow) download happens before any meeting rather than on
        the first join.
        """
        from provision import ensure_local

        repo = self._cfg.sign_model_repo
        rev = self._cfg.sign_model_revision
        folder = self._cfg.sign_model_folder
        conf_path = ensure_local(repo, rev, folder, self._cfg.sign_model_file)
        g2t_path = ensure_local(repo, rev, folder, self._cfg.sign_gloss2text_file)
        return conf_path, g2t_path

    def _ensure_model(self) -> None:
        if self._model is not None:
            return
        from model_loader import load_model, load_gloss2text_model

        conf_path, g2t_path = self.provision()
        self._model, self._idx2word = load_model(conf_path)
        logger.info("Conformer loaded (vocab=%d)", len(self._idx2word))

        # Gloss→Text is best-effort: load_gloss2text_model returns (None, None, None)
        # if the checkpoint is missing, so a g2t outage never blocks the gloss path.
        self._g2t, self._g_vocab, self._t_vocab = load_gloss2text_model(g2t_path)
        if self._g2t is None:
            logger.warning("Gloss→Text model unavailable; full-pipeline logging disabled")

    def translate(self, window: np.ndarray, is_segment: bool = False) -> SignResult:
        from conformer_model import run_inference_on_chunk

        with self._lock:
            self._ensure_model()

            # ── LOG 1/3: INPUT — a keypoint window/segment has reached the model.
            T, D = window.shape
            kp = window.reshape(T, N_KEYPOINTS, 2)
            rh = not np.allclose(kp[:, KP_RIGHT_HAND_ROWS[0]:KP_RIGHT_HAND_ROWS[1]], 0)
            lh = not np.allclose(kp[:, KP_LEFT_HAND_ROWS[0]:KP_LEFT_HAND_ROWS[1]], 0)
            pose = not np.allclose(kp[:, KP_POSE_ROWS[0]:KP_POSE_ROWS[1]], 0)
            logger.info(
                "[1/3] INPUT  → window=(%d, %d) is_segment=%s | rh=%s lh=%s pose=%s",
                T, D, is_segment,
                "✓" if rh else "–", "✓" if lh else "–", "✓" if pose else "–",
            )

            gloss, blank_ratio = run_inference_on_chunk(window, self._model, self._idx2word)

            # ── LOG 2/3: GLOSS — raw Conformer CTC-decoded output.
            logger.info("[2/3] GLOSS  → %r (blank=%.2f)", gloss, blank_ratio)

            # KD-4: drop empty / low-confidence (mostly-blank) windows.
            if not gloss or blank_ratio > self._blank_max:
                return SignResult(text="", is_final=False)

            # Manual segmentation: one window == one complete utterance. Skip the
            # cross-window stability debounce and finalize immediately.
            if is_segment:
                self._last_gloss = None
                self._stable_count = 0
                return self._finalize(gloss, blank_ratio)

            # KD-4: stability debounce over the overlapping window stream.
            if gloss == self._last_gloss:
                self._stable_count += 1
            else:
                self._last_gloss = gloss
                self._stable_count = 1

            if self._stable_count < self._stable_n:
                return SignResult(text=gloss, is_final=False)

            return self._finalize(gloss, blank_ratio)

    def _finalize(self, gloss: str, blank_ratio: float) -> SignResult:
        """KD-3: on a finalized gloss, run the full pipeline and LOG the natural text.
        The client stream still carries the gloss (text streaming is deferred)."""
        if self._log_g2t and self._g2t is not None:
            from gloss_to_text_model import translate_glosses
            text = translate_glosses(gloss, self._g2t, self._g_vocab, self._t_vocab)
            # ── LOG 3/3: TEXT — Gloss→Text transformer (final natural-Arabic) output.
            logger.info("[3/3] TEXT   → gloss=%r → text=%r (blank=%.2f)", gloss, text, blank_ratio)
        return SignResult(text=gloss, is_final=True)

    def warmup(self) -> None:
        with self._lock:
            self._ensure_model()
            logger.info("ConformerTranslator warmed up")


_MOCK_ASL_WORDS = [
    "hello", "thank you", "please", "yes", "no", "me", "you", "name",
    "where", "what", "how", "understand", "repeat", "slowly", "fast", "sorry",
    "again", "stop", "start", "finish", "wait", "come", "go", "here", "there",
    "today", "tomorrow", "water", "food", "book", "computer", "family",
]


class MockTranslator:
    """Returns a random Arabic or English gloss; sleeps to simulate GPU inference latency."""

    def __init__(self, delay_seconds: float = 0.3, language: str = "ARSL"):
        self._delay = delay_seconds
        self._rng = random.Random()
        self._lang = language.upper()

    def translate(self, window: np.ndarray, is_segment: bool = False) -> SignResult:
        T, D = window.shape
        # Check feature dim based on language
        expected_dim = 166 if self._lang == "ASL" else FEATURE_DIM
        assert D == expected_dim, (
            f"MockTranslator: expected window width {expected_dim} for language {self._lang}, got {D}."
        )

        logger.info(
            "mock translate (%s): window=(%d, %d) | simulating %.2fs inference",
            self._lang, T, D, self._delay,
        )

        time.sleep(self._delay)   # simulate blocking GPU work
        word = self._rng.choice(_MOCK_ASL_WORDS if self._lang == "ASL" else _MOCK_WORDS)
        return SignResult(text=word, is_final=True)

    def warmup(self) -> None:
        logger.info("mock translator (%s) warmed up (no-op)", self._lang)


class SignBartTranslator:
    """Real WLASL SignBart (sign→gloss) Transformer.

    Loads the SignBart model checkpoint lazily on first translate() or warmup().
    Runs inference on the 166-float window by reshaping to (T, 83, 2), applying
    advanced_part_normalize(), and passing to SignBart.
    """

    def __init__(self, config: Config):
        self._cfg = config
        self._lock = threading.Lock()
        self._model = None
        self._idx2gloss = None

    def provision(self) -> str:
        from provision import ensure_local
        repo = self._cfg.sign_model_repo
        rev = self._cfg.sign_model_revision
        folder = self._cfg.sign_model_folder
        model_path = ensure_local(repo, rev, folder, self._cfg.sign_wlasl_model_file)
        # Ensure vocab file is also downloaded
        ensure_local(repo, rev, folder, self._cfg.sign_wlasl_vocab_file)
        return model_path

    def _ensure_model(self) -> None:
        if self._model is not None:
            return
        from model_loader import load_signbart_model
        import os
        model_path = self.provision()
        vocab_path = os.path.join(os.path.dirname(model_path), self._cfg.sign_wlasl_vocab_file)
        self._model, self._idx2gloss = load_signbart_model(model_path, vocab_path)
        if self._model is None:
            raise RuntimeError("Failed to load WLASL (SignBart) model checkpoint")

    def translate(self, window: np.ndarray, is_segment: bool = False) -> SignResult:
        from signbart_model import run_signbart_inference
        from constants import WLASL_N_KEYPOINTS
        with self._lock:
            self._ensure_model()
            T, D = window.shape
            assert D == 166, f"SignBartTranslator: expected window width 166, got {D}"
            kp = window.reshape(T, WLASL_N_KEYPOINTS, 2)

            logger.info(
                "[1/2] WLASL INPUT  → window=(%d, %d) is_segment=%s",
                T, D, is_segment,
            )

            gloss = run_signbart_inference(kp, self._model, self._idx2gloss, max_frames=128)

            logger.info("[2/2] WLASL GLOSS  → %r", gloss)

            if not gloss or gloss == "<unk>":
                return SignResult(text="", is_final=False)

            return SignResult(text=gloss, is_final=True)

    def warmup(self) -> None:
        with self._lock:
            self._ensure_model()
            logger.info("SignBartTranslator warmed up")


def build_translator(config: Config) -> Translator:
    if config.sign_backend == "mock":
        return MockTranslator(delay_seconds=config.mock_delay_seconds)
    if config.sign_backend == "model":
        return ConformerTranslator(config)
    raise NotImplementedError(
        f"SIGN_BACKEND={config.sign_backend!r} not supported; use 'mock' or 'model'"
    )


# ── Mock frame generator (used by frontend mock publisher) ────────────────────
#
# Generates a single frame of realistic-looking normalised keypoints.
# Values in NORM_VALUE_RANGE [-2, 2]; hand blocks randomly zeroed to simulate
# frames where a hand is not detected (common in real data).
#
def mock_frame(rng: random.Random | None = None) -> np.ndarray:
    """Return one (172,) float32 frame of mock body-centric-normalised keypoints.

    Suitable for use in the frontend mock publisher (useSignKeypointPublisher.ts)
    as the reference distribution:
    - Pose/lip block: random in [-2, 2]
    - Hand blocks: 50% chance of being all-zero (hand not detected)
    """
    r = rng or random.Random()
    lo, hi = NORM_VALUE_RANGE
    kp = np.zeros((N_KEYPOINTS, 2), dtype=np.float32)

    # Body / lips are always present
    kp[KP_LIPS_ROWS[0]:KP_LIPS_ROWS[1]] = np.random.uniform(lo, hi, (19, 2)).astype(np.float32)
    kp[KP_POSE_ROWS[0]:KP_POSE_ROWS[1]] = np.random.uniform(lo, hi, (25, 2)).astype(np.float32)

    # Hands: randomly present (~70% of frames)
    if r.random() > 0.3:
        kp[KP_RIGHT_HAND_ROWS[0]:KP_RIGHT_HAND_ROWS[1]] = np.random.uniform(lo, hi, (21, 2)).astype(np.float32)
    if r.random() > 0.3:
        kp[KP_LEFT_HAND_ROWS[0]:KP_LEFT_HAND_ROWS[1]] = np.random.uniform(lo, hi, (21, 2)).astype(np.float32)

    return kp.flatten()
