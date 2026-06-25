"""Tests for KeypointBuffer — the only non-trivial pure logic in sign-agent.

Feature geometry (from ai/demo/realtime_conformer/test_video_inference.py):
  FEATURE_DIM = 172  (86 keypoints × 2 coords, body-centric-normalised)
  TARGET_FPS  = 24
  WINDOW_SECONDS = 5.0  → 120 frames per window
  STRIDE_SECONDS = 0.1  →   2 frames per stride at 24 fps

All tests run without any LiveKit or network dependency.
"""

import numpy as np
import pytest

from config import Config
from constants import FEATURE_DIM, TARGET_FPS
from keypoint_buffer import KeypointBuffer


# ── Fixtures ──────────────────────────────────────────────────────────────────

def _make_config(
    window_seconds: float = 1.0,
    stride_seconds: float = 0.5,
    assumed_fps: int = TARGET_FPS,      # 24 — matches training pipeline
    max_window_buffer_seconds: float | None = None,
) -> Config:
    """Build a minimal Config with controllable frame counts."""
    if max_window_buffer_seconds is None:
        max_window_buffer_seconds = max(2.0, window_seconds * 1.5)
    return Config(
        livekit_url="ws://localhost:7880",
        livekit_api_key="k",
        livekit_api_secret="s",
        sign_backend="mock",
        window_seconds=window_seconds,
        stride_seconds=stride_seconds,
        assumed_fps=assumed_fps,
        max_window_buffer_seconds=max_window_buffer_seconds,
        mock_delay_seconds=0.0,
        spring_url="http://localhost:8080",
        worker_secret="secret",
        sign_model_repo="A-m-r/GP_Ishara_models",
        sign_model_revision="main",
        sign_model_folder="realtime_sign",
        sign_model_file="MODEL_CHECKPOINT.pt",
        sign_gloss2text_file="GLOSS2TEXT_CHECKPOINT.pt",
        sign_blank_ratio_max=0.85,
        sign_stability_windows=3,
        sign_log_gloss2text=True,
    )


def _frames(n: int, value: float = 0.0) -> np.ndarray:
    """Return (n, FEATURE_DIM=172) float32 array filled with `value`.

    Simulates body-centric-normalised keypoints in roughly [-2, 2].
    """
    return np.full((n, FEATURE_DIM), value, dtype=np.float32)


# ── Sanity: feature dim matches real model contract ───────────────────────────

def test_feature_dim_is_172():
    """FEATURE_DIM must be 172 to match the Isharah-1000 Conformer input."""
    assert FEATURE_DIM == 172, (
        f"Expected FEATURE_DIM=172 (86 keypoints × 2 coords), got {FEATURE_DIM}. "
        "Check constants.py and test_video_inference.py."
    )


def test_target_fps_is_24():
    """TARGET_FPS must be 24 to match the training pipeline."""
    assert TARGET_FPS == 24, (
        f"Expected TARGET_FPS=24 (matches training pipeline), got {TARGET_FPS}."
    )


# ── Basic push / ready_window ─────────────────────────────────────────────────

def test_no_window_before_enough_frames():
    # window_frames = 24*1 = 24, stride_frames = max(1, 24*0.5) = 12
    cfg = _make_config(window_seconds=1.0, stride_seconds=0.5, assumed_fps=24)
    buf = KeypointBuffer(cfg)
    buf.push(_frames(23))          # one short
    assert buf.ready_window() is None


def test_window_returned_when_full():
    cfg = _make_config(window_seconds=1.0, stride_seconds=0.5, assumed_fps=24)
    buf = KeypointBuffer(cfg)
    buf.push(_frames(24))
    w = buf.ready_window()
    assert w is not None
    assert w.shape == (24, FEATURE_DIM)   # (24, 172)


def test_window_shape_real_params():
    """5s window at 24 fps = 120 frames, stride 0.1s = 2 frames."""
    cfg = _make_config(window_seconds=5.0, stride_seconds=0.1, assumed_fps=24)
    assert cfg.window_frames == 120
    assert cfg.stride_frames == 2

    buf = KeypointBuffer(cfg)
    buf.push(_frames(120))
    w = buf.ready_window()
    assert w is not None
    assert w.shape == (120, FEATURE_DIM)  # (120, 172)


def test_window_contains_newest_frames():
    """The returned window must be the most-recent frames, not the oldest."""
    # 10 fps, 2s window = 20 frames, 1s stride = 10 frames
    cfg = _make_config(window_seconds=2.0, stride_seconds=1.0, assumed_fps=10)
    buf = KeypointBuffer(cfg)
    buf.push(_frames(20, value=1.0))
    buf.push(_frames(10, value=2.0))   # 30 total; stride elapsed
    w = buf.ready_window()
    assert w is not None
    # Newest 20 frames: last 10 from push1 (value=1.0) + all of push2 (value=2.0)
    assert np.all(w[:10] == 1.0)
    assert np.all(w[10:] == 2.0)


# ── Stride gating ─────────────────────────────────────────────────────────────

def test_stride_gates_second_window():
    # window=1s, stride=0.5s at 10fps → window_frames=10, stride_frames=5
    cfg = _make_config(window_seconds=1.0, stride_seconds=0.5, assumed_fps=10)
    buf = KeypointBuffer(cfg)
    buf.push(_frames(10))
    assert buf.ready_window() is not None   # first window

    buf.push(_frames(4))
    assert buf.ready_window() is None       # stride not elapsed (4 < 5)

    buf.push(_frames(1))
    assert buf.ready_window() is not None   # stride satisfied (5 >= 5)


def test_stride_resets_after_emit():
    cfg = _make_config(window_seconds=1.0, stride_seconds=0.5, assumed_fps=10)
    buf = KeypointBuffer(cfg)
    buf.push(_frames(10))
    buf.ready_window()              # consume → resets stride counter

    buf.push(_frames(4))
    assert buf.ready_window() is None   # still < stride

    buf.push(_frames(1))
    assert buf.ready_window() is not None


def test_real_stride_two_frames():
    """At 24 fps and 0.1s stride, only 2 new frames are needed between windows."""
    cfg = _make_config(window_seconds=5.0, stride_seconds=0.1, assumed_fps=24)
    assert cfg.stride_frames == 2

    buf = KeypointBuffer(cfg)
    buf.push(_frames(120))
    buf.ready_window()    # consume first

    buf.push(_frames(1))
    assert buf.ready_window() is None   # only 1 new frame

    buf.push(_frames(1))
    assert buf.ready_window() is not None  # 2 new frames → stride elapsed


# ── Bounded buffer / drop-oldest ──────────────────────────────────────────────

def test_buffer_cap_enforced():
    # max_buffer = 24*1.5 = 36 frames
    cfg = _make_config(
        window_seconds=1.0, stride_seconds=0.5, assumed_fps=24,
        max_window_buffer_seconds=1.5,
    )
    buf = KeypointBuffer(cfg)
    buf.push(_frames(50))   # well over the 36-frame cap
    assert buf.buffered_frames == 36


def test_drop_oldest_not_newest():
    """After overflow, the *newest* frames survive in the buffer."""
    # max_buffer = 10*1.0 = 10 frames; window = 10; stride = 1
    cfg = _make_config(
        window_seconds=1.0, stride_seconds=0.1, assumed_fps=10,
        max_window_buffer_seconds=1.0,
    )
    buf = KeypointBuffer(cfg)
    buf.push(_frames(5, value=1.0))
    buf.push(_frames(10, value=2.0))   # 15 total → cap 10; 5 oldest dropped
    assert buf.buffered_frames == 10
    w = buf.ready_window()
    assert w is not None
    assert np.all(w == 2.0), "Surviving frames must be the newest (value=2.0)"


# ── Frame geometry ────────────────────────────────────────────────────────────

def test_single_frame_push():
    """push() should accept a 1-D array (one frame) without error."""
    cfg = _make_config(window_seconds=0.5, stride_seconds=0.2, assumed_fps=10)
    buf = KeypointBuffer(cfg)
    single = np.zeros(FEATURE_DIM, dtype=np.float32)  # 172 floats
    buf.push(single)
    assert buf.buffered_frames == 1


def test_normalised_value_range_passes_through():
    """Body-centric-normalised values in [-2, 2] must be preserved exactly."""
    cfg = _make_config(window_seconds=1.0, stride_seconds=0.5, assumed_fps=10)
    buf = KeypointBuffer(cfg)
    realistic = np.random.uniform(-2.0, 2.0, (10, FEATURE_DIM)).astype(np.float32)
    buf.push(realistic)
    w = buf.ready_window()
    assert w is not None
    np.testing.assert_array_equal(w, realistic)


# ── Invalid frame width ───────────────────────────────────────────────────────

def test_wrong_feature_dim_dropped(caplog):
    """Batches with wrong feature width (e.g. old 258-float layout) must be rejected."""
    cfg = _make_config()
    buf = KeypointBuffer(cfg)
    bad = np.zeros((5, 258), dtype=np.float32)   # old incorrect layout
    buf.push(bad)
    assert buf.buffered_frames == 0
    assert "unexpected frame width" in caplog.text


def test_correct_feature_dim_accepted(caplog):
    """Batches with exactly FEATURE_DIM=172 floats must be accepted."""
    cfg = _make_config()
    buf = KeypointBuffer(cfg)
    good = np.zeros((5, FEATURE_DIM), dtype=np.float32)
    buf.push(good)
    assert buf.buffered_frames == 5
    assert "unexpected frame width" not in caplog.text
