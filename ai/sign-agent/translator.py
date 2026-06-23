import logging
import random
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
    def translate(self, window: np.ndarray) -> SignResult:
        """Translate one window of keypoints (shape: T × 172) into a SignResult.

        The window contains body-centric-normalised (x, y) coordinates,
        arranged as 86 keypoints per frame flattened to 172 floats:
          rows  0-20   right hand (21 landmarks)
          rows 21-41   left hand  (21 landmarks)
          rows 42-60   lips       (19 landmarks)
          rows 61-85   body pose  (25 landmarks)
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

    def translate(self, window: np.ndarray) -> SignResult:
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


def build_translator(config: Config) -> Translator:
    if config.sign_backend == "mock":
        return MockTranslator(delay_seconds=config.mock_delay_seconds)
    if config.sign_backend == "model":
        raise NotImplementedError(
            "SIGN_BACKEND=model is not yet implemented; use 'mock' for the skeleton. "
            "The real Isharah-1000 Conformer (epoch_0677.pt, input_dim=172) will "
            "drop in here behind the Translator protocol."
        )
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
