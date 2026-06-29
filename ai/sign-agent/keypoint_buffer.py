import logging
from collections import deque

import numpy as np

from config import Config
from constants import FEATURE_DIM  # 172 floats per frame: 86 keypoints × (x, y)

logger = logging.getLogger("sign-agent.keypoint_buffer")


class KeypointBuffer:
    """Per-signer sliding window over incoming keypoint frames.

    Behaviour
    ---------
    * Frames are pushed in variable-sized batches (the client batches ~100ms of frames).
    * The buffer is **bounded**: when it exceeds ``max_buffer_frames`` the oldest frames
      are silently dropped.  This caps memory use even if the agent falls behind.
    * ``ready_window()`` returns the newest ``window_frames`` as an (T, FEATURE_DIM)
      array only after ``stride_frames`` *new* frames have arrived since the last emit.
      Otherwise it returns ``None``.  This realises the 5s window / 0.1s stride cadence.
    * A single-in-flight rule is enforced by the *caller* (agent.py), not here.

    **Manual (SPACE-key) segmentation** (``sign_segmentation == "manual"``): instead of
    the stride-based sliding window, frames accumulate only between a ``start`` and an
    ``end`` marker (``mark_segment_start`` / ``mark_segment_end``); ``take_segment()``
    then returns the whole utterance once. ``push`` ignores frames while no segment is
    open, so out-of-segment keypoints can never leak in. ``ready_window`` is unused in
    this mode.

    Parameters
    ----------
    config : Config
        Provides ``window_frames``, ``stride_frames``, and ``max_buffer_frames``.
    signer_identity : str
        Used only for log messages.
    """

    def __init__(self, config: Config, signer_identity: str = "?", feature_dim: int = FEATURE_DIM):
        self._window_frames: int = config.window_frames
        self._stride_frames: int = config.stride_frames
        self._max_frames: int = config.max_buffer_frames
        self._identity = signer_identity
        self._feature_dim = feature_dim

        # Rolling buffer of individual frames (each a 1-D ndarray of FEATURE_DIM floats).
        self._buf: deque[np.ndarray] = deque()
        # How many new frames have arrived since the last window was emitted.
        self._new_since_emit: int = 0

        # ── Manual (SPACE-key) segmentation state ──────────────────────────────
        self._manual: bool = config.sign_segmentation == "manual"
        self._max_segment_frames: int = config.max_segment_frames
        self._segment_open: bool = False     # between a start and end marker
        self._segment_closed: bool = False   # end received, awaiting take_segment()

    # ── Public API ────────────────────────────────────────────────────────────

    def push(self, frames: np.ndarray) -> None:
        """Append *frames* (shape: N × FEATURE_DIM or FEATURE_DIM for a single frame).

        Enforces the buffer cap by dropping the oldest frames when it overflows. In
        manual segmentation mode, frames are ignored unless a segment is currently
        open, so out-of-segment keypoints never leak into an utterance.
        """
        # Manual mode: only accumulate while an utterance is open.
        if self._manual and not self._segment_open:
            return

        if frames.ndim == 1:
            frames = frames[np.newaxis, :]           # (1, feature_dim)
        if frames.shape[1] != self._feature_dim:
            logger.warning(
                "signer %s: unexpected frame width %d (expected %d); dropping batch",
                self._identity, frames.shape[1], self._feature_dim,
            )
            return

        n = frames.shape[0]
        for i in range(n):
            self._buf.append(frames[i])

        self._new_since_emit += n

        # Drop oldest frames if the buffer has grown past the active cap.
        cap = self._max_segment_frames if self._manual else self._max_frames
        overflow = len(self._buf) - cap
        if overflow > 0:
            for _ in range(overflow):
                self._buf.popleft()
            logger.debug(
                "signer %s: buffer capped — dropped %d oldest frames",
                self._identity, overflow,
            )

    def ready_window(self) -> np.ndarray | None:
        """Return the newest window of frames if stride has elapsed; else ``None``.

        Returns an (T, FEATURE_DIM) float32 array where T == ``window_frames``.
        Resets the stride counter on emit so the next window fires after another
        ``stride_frames`` new frames arrive.
        """
        if len(self._buf) < self._window_frames:
            return None                              # not enough history yet
        if self._new_since_emit < self._stride_frames:
            return None                              # stride not elapsed

        # Slice the newest window_frames off the tail of the buffer.
        buf_list = list(self._buf)
        window = np.stack(buf_list[-self._window_frames:], axis=0).astype(np.float32)
        self._new_since_emit = 0
        logger.debug(
            "signer %s: emitting window shape=%s", self._identity, window.shape
        )
        return window

    # ── Manual (SPACE-key) segmentation ─────────────────────────────────────────

    def mark_segment_start(self) -> None:
        """Open a new utterance: clear any buffered frames and start accumulating.

        A second ``start`` without an intervening ``end`` resets the buffer
        (last-writer-wins), discarding the partial utterance.
        """
        self._buf.clear()
        self._new_since_emit = 0
        self._segment_open = True
        self._segment_closed = False
        logger.debug("signer %s: segment started", self._identity)

    def mark_segment_end(self) -> None:
        """Close the current utterance. Accumulated frames stay buffered until
        ``take_segment()`` consumes them."""
        self._segment_open = False
        self._segment_closed = True
        logger.debug(
            "signer %s: segment ended (%d frames)", self._identity, len(self._buf)
        )

    def take_segment(self) -> np.ndarray | None:
        """Return the closed utterance as an (T, FEATURE_DIM) array, or ``None``.

        Only returns once, after ``mark_segment_end()``; clears the buffer and resets
        segment state so the next ``start`` begins fresh. Returns ``None`` when no
        segment is closed or no frames were captured — the caller (agent.py) applies
        the ``MIN_SEGMENT_FRAMES`` policy.
        """
        if not self._segment_closed:
            return None
        self._segment_closed = False
        if not self._buf:
            return None
        window = np.stack(list(self._buf), axis=0).astype(np.float32)
        self._buf.clear()
        self._new_since_emit = 0
        logger.debug(
            "signer %s: taking segment shape=%s", self._identity, window.shape
        )
        return window

    # ── Diagnostics ───────────────────────────────────────────────────────────

    @property
    def buffered_frames(self) -> int:
        return len(self._buf)
