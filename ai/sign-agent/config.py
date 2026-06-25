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

from constants import ASSUMED_FPS, MAX_SEGMENT_SECONDS, TARGET_FPS, WINDOW_SECONDS, STRIDE_SECONDS  # noqa: E402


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

    # ── Real-model provisioning (KD-1/KD-7; only used when sign_backend == "model") ──
    sign_model_repo: str        # public HF repo holding the checkpoints
    sign_model_revision: str    # "main" or a commit SHA to pin (HF_REVISION)
    sign_model_folder: str      # per-feature subfolder inside the repo
    sign_model_file: str        # Conformer (sign→gloss) checkpoint filename
    sign_gloss2text_file: str   # Gloss→Text checkpoint filename

    # ── WLASL SignBart (KD-W1) ─────────────────────────────────────────────────
    wlasl_model_repo: str
    wlasl_model_revision: str
    wlasl_model_folder: str
    wlasl_model_file: str
    wlasl_vocab_file: str
    wlasl_blank_threshold: float
    wlasl_blank_patience: int
    wlasl_emit_threshold: float

    # ── Output gating / full-pipeline logging (KD-3/KD-4) ──────────────────────
    sign_blank_ratio_max: float     # drop windows whose CTC blank ratio exceeds this
    sign_stability_windows: int     # emit a gloss as final after this many stable repeats
    sign_log_gloss2text: bool       # run + log gloss→text on finalized glosses

    # ── Manual (SPACE-key) segmentation ──────────────────────────────────────
    sign_segmentation: str           # "continuous" | "manual" (SIGN_SEGMENTATION env var)
    sign_max_segment_seconds: float  # hard cap on one utterance (drop-oldest beyond)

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

    @property
    def max_segment_frames(self) -> int:
        """Hard cap on one manual utterance in frames (drop-oldest when exceeded)."""
        return int(self.assumed_fps * self.sign_max_segment_seconds)

    @property
    def feature_dim(self) -> int:
        """Frame width in floats expected from the frontend for the active backend."""
        from constants import FEATURE_DIM, WLASL_FEATURE_DIM
        return WLASL_FEATURE_DIM if self.sign_backend == "wlasl" else FEATURE_DIM

    @classmethod
    def from_env(cls) -> "Config":
        return cls(
            livekit_url=os.getenv("LIVEKIT_URL", "ws://localhost:7880"),
            livekit_api_key=os.getenv("LIVEKIT_API_KEY", "devkey"),
            livekit_api_secret=os.getenv("LIVEKIT_API_SECRET", "secret"),
            sign_backend=os.getenv("SIGN_BACKEND", "model"),
            window_seconds=float(os.getenv("SIGN_WINDOW_SECONDS", str(WINDOW_SECONDS))),
            stride_seconds=float(os.getenv("SIGN_STRIDE_SECONDS", str(STRIDE_SECONDS))),
            assumed_fps=int(os.getenv("SIGN_ASSUMED_FPS", str(TARGET_FPS))),
            max_window_buffer_seconds=float(os.getenv("SIGN_MAX_BUFFER_SECONDS", "6.0")),
            mock_delay_seconds=float(os.getenv("MOCK_DELAY_SECONDS", "0.3")),
            spring_url=os.getenv("SPRING_URL", "http://localhost:8080"),
            worker_secret=os.getenv("WORKER_SECRET", "dev-worker-secret"),
            sign_model_repo=os.getenv("SIGN_MODEL_REPO", "A-m-r/GP_Ishara_models"),
            sign_model_revision=os.getenv("HF_REVISION", "main"),
            sign_model_folder=os.getenv("SIGN_MODEL_FOLDER", "video_upload"),
            sign_model_file=os.getenv("SIGN_MODEL_FILE", "MODEL_CHECKPOINT.pt"),
            sign_gloss2text_file=os.getenv("SIGN_GLOSS2TEXT_FILE", "GLOSS2TEXT_CHECKPOINT.pt"),
            wlasl_model_repo=os.getenv("WLASL_MODEL_REPO", "A-m-r/GP_Ishara_models"),
            wlasl_model_revision=os.getenv("HF_REVISION", "main"),
            wlasl_model_folder=os.getenv("WLASL_MODEL_FOLDER", "video_upload"),
            wlasl_model_file=os.getenv("WLASL_MODEL_FILE", "SIGNBART_ASL.pth"),
            wlasl_vocab_file=os.getenv("WLASL_VOCAB_FILE", "wlasl_300_vocab.json"),
            wlasl_blank_threshold=float(os.getenv("WLASL_BLANK_THRESHOLD", "0.20")),
            wlasl_blank_patience=int(os.getenv("WLASL_BLANK_PATIENCE", "6")),
            wlasl_emit_threshold=float(os.getenv("WLASL_EMIT_THRESHOLD", "0.35")),
            sign_blank_ratio_max=float(os.getenv("SIGN_BLANK_RATIO_MAX", "0.99")),
            sign_stability_windows=int(os.getenv("SIGN_STABILITY_WINDOWS", "3")),
            sign_log_gloss2text=os.getenv("SIGN_LOG_GLOSS2TEXT", "1").lower() in ("1", "true", "yes"),
            sign_segmentation=os.getenv("SIGN_SEGMENTATION", "continuous"),
            sign_max_segment_seconds=float(os.getenv("SIGN_MAX_SEGMENT_SECONDS", str(MAX_SEGMENT_SECONDS))),
        )
