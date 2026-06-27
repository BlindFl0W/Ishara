import os
from dataclasses import dataclass

from dotenv import load_dotenv

# Load the repo-root .env if present (same approach as ai/production/config.py).
_current_dir = os.path.dirname(os.path.abspath(__file__))
_root_dir = os.path.dirname(os.path.dirname(_current_dir))  # ai/caption-agent -> ai -> repo root
_dotenv_path = os.path.join(_root_dir, ".env")
if os.path.exists(_dotenv_path):
    load_dotenv(dotenv_path=_dotenv_path)
else:
    load_dotenv()

SAMPLE_RATE = 16000  # all ASR models expect 16kHz mono


@dataclass(frozen=True)
class Config:
    livekit_url: str
    livekit_api_key: str
    livekit_api_secret: str
    asr_backend: str
    sample_rate: int
    chunk_seconds: float
    vad_threshold: float
    spring_url: str
    worker_secret: str
    # Real-model knobs (used when asr_backend == "model"); ignored in mock mode.
    whisper_model_size: str
    whisper_device: str
    whisper_compute_type: str
    whisper_beam_size: int
    nemo_model_id: str
    nemo_model_file: str
    # Provisioning (mirrors sign-agent): weights live in assets_dir; HF_REVISION pins the commit.
    assets_dir: str
    nemo_model_revision: str
    whisper_model_revision: str

    @property
    def chunk_samples(self) -> int:
        return int(self.sample_rate * self.chunk_seconds)

    @classmethod
    def from_env(cls) -> "Config":
        return cls(
            livekit_url=os.getenv("LIVEKIT_URL", "ws://localhost:7880"),
            livekit_api_key=os.getenv("LIVEKIT_API_KEY", "devkey"),
            livekit_api_secret=os.getenv("LIVEKIT_API_SECRET", "secret"),
            asr_backend=os.getenv("ASR_BACKEND", "model"),
            sample_rate=SAMPLE_RATE,
            chunk_seconds=float(os.getenv("CAPTION_CHUNK_SECONDS", "2.5")),
            vad_threshold=float(os.getenv("CAPTION_VAD_THRESHOLD", "0.01")),
            spring_url=os.getenv("SPRING_URL", "http://localhost:8080"),
            worker_secret=os.getenv("WORKER_SECRET", "dev-worker-secret"),
            whisper_model_size=os.getenv("WHISPER_MODEL_SIZE", "base.en"),
            whisper_device=os.getenv("WHISPER_DEVICE", "cpu"),
            whisper_compute_type=os.getenv("WHISPER_COMPUTE_TYPE", "int8"),
            whisper_beam_size=int(os.getenv("WHISPER_BEAM_SIZE", "5")),
            nemo_model_id=os.getenv("NEMO_MODEL_ID", "NAMAA-Space/EgypTalk-ASR-v2"),
            nemo_model_file=os.getenv("NEMO_MODEL_FILE", "asr-egyptian-nemo-v2.0.nemo"),
            assets_dir=os.getenv(
                "ASSETS_DIR",
                os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets"),
            ),
            nemo_model_revision=os.getenv("HF_REVISION", "main"),
            whisper_model_revision=os.getenv("HF_REVISION", "main"),
        )
