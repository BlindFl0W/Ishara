import os
from dataclasses import dataclass

from dotenv import load_dotenv

# Load the repo-root .env if present (same approach as caption-agent/config.py).
_current_dir = os.path.dirname(os.path.abspath(__file__))
_root_dir = os.path.dirname(os.path.dirname(_current_dir))  # ai/sign-agent -> ai -> repo root
_dotenv_path = os.path.join(_root_dir, ".env")
if os.path.exists(_dotenv_path):
    load_dotenv(dotenv_path=_dotenv_path)
else:
    load_dotenv()

from constants import ASSUMED_FPS, TARGET_FPS, WINDOW_SECONDS, STRIDE_SECONDS  # noqa: E402


@dataclass(frozen=True)
class Config:
    livekit_url: str
    livekit_api_key: str
    livekit_api_secret: str
    sign_backend: str           # "mock" | "model"
    window_seconds: float       # length of the sliding window fed to the model
    stride_seconds: float       # how often a new window is emitted
    assumed_fps: int            # assumed client camera fps (for frame counting)
    max_window_buffer_seconds: float  # rolling buffer cap (>= window_seconds)
    mock_delay_seconds: float   # simulated inference time in mock mode
    spring_url: str
    worker_secret: str

    # ── Derived frame counts ──────────────────────────────────────────────────
    @property
    def window_frames(self) -> int:
        """Number of frames that make up one model input window."""
        return int(self.assumed_fps * self.window_seconds)

    @property
    def stride_frames(self) -> int:
        """Minimum new frames before a fresh window is emitted."""
        return max(1, int(self.assumed_fps * self.stride_seconds))

    @property
    def max_buffer_frames(self) -> int:
        """Hard cap on the rolling frame buffer (drop-oldest when exceeded)."""
        return int(self.assumed_fps * self.max_window_buffer_seconds)

    @classmethod
    def from_env(cls) -> "Config":
        return cls(
            livekit_url=os.getenv("LIVEKIT_URL", "ws://localhost:7880"),
            livekit_api_key=os.getenv("LIVEKIT_API_KEY", "devkey"),
            livekit_api_secret=os.getenv("LIVEKIT_API_SECRET", "secret"),
            sign_backend=os.getenv("SIGN_BACKEND", "mock"),
            window_seconds=float(os.getenv("SIGN_WINDOW_SECONDS", str(WINDOW_SECONDS))),
            stride_seconds=float(os.getenv("SIGN_STRIDE_SECONDS", str(STRIDE_SECONDS))),
            assumed_fps=int(os.getenv("SIGN_ASSUMED_FPS", str(TARGET_FPS))),
            max_window_buffer_seconds=float(os.getenv("SIGN_MAX_BUFFER_SECONDS", "6.0")),
            mock_delay_seconds=float(os.getenv("MOCK_DELAY_SECONDS", "0.3")),
            spring_url=os.getenv("SPRING_URL", "http://localhost:8080"),
            worker_secret=os.getenv("WORKER_SECRET", "dev-worker-secret"),
        )
