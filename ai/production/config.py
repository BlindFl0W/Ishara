import os
from dotenv import load_dotenv

# Load configuration from the root .env file if it exists, otherwise fall back to local .env
current_dir = os.path.dirname(os.path.abspath(__file__))
root_dir = os.path.dirname(os.path.dirname(current_dir))
dotenv_path = os.path.join(root_dir, ".env")

if os.path.exists(dotenv_path):
    load_dotenv(dotenv_path=dotenv_path)
else:
    load_dotenv()

RABBITMQ_URL = os.getenv("RABBITMQ_URL", "amqp://guest:guest@localhost:5672//")
SPRING_URL = os.getenv("SPRING_URL", "http://localhost:8080")
WORKER_SECRET = os.getenv("WORKER_SECRET", "ishara_secret_key_123")
GOOGLE_TRANSLATE_API_KEY = os.getenv("GOOGLE_TRANSLATE_API_KEY", "")
TASK_SOFT_LIMIT = int(os.getenv("TASK_SOFT_LIMIT", "300"))
TASK_HARD_LIMIT = int(os.getenv("TASK_HARD_LIMIT", "360"))

# Reject clips longer than this many extracted frames (~24 fps) before running the heavy models.
MAX_VIDEO_FRAMES = int(os.getenv("MAX_VIDEO_FRAMES", "3600"))

# MinIO object storage (for downloading uploaded videos)
MINIO_ENDPOINT = os.getenv("MINIO_ENDPOINT", "localhost:9000")
MINIO_ACCESS_KEY = os.getenv("MINIO_ACCESS_KEY", "minioadmin")
MINIO_SECRET_KEY = os.getenv("MINIO_SECRET_KEY", "minioadmin")
MINIO_BUCKET = os.getenv("MINIO_BUCKET", "ishara-videos")
MINIO_SECURE = os.getenv("MINIO_SECURE", "false").lower() == "true"

# ── AI model checkpoints (Hugging Face Hub) ───────────────────────────────────
# Weights live in the public repo A-m-r/GP_Ishara_models under video_upload/.
# Resolution strategy ("download only if missing"):
#   * If the file already exists in ASSETS_DIR, use it directly (no network):
#       - Docker: baked into the image at build time (see Dockerfile).
#       - Local:  present after the first download.
#   * Otherwise, download it from the Hub into ASSETS_DIR.
from huggingface_hub import hf_hub_download

HF_REPO     = os.getenv("HF_REPO", "A-m-r/GP_Ishara_models")
HF_REVISION = os.getenv("HF_REVISION", "main")
ASSETS_DIR  = os.getenv("ASSETS_DIR", os.path.join(current_dir, "assets"))


def _resolve_checkpoint(filename: str) -> str:
    local_path = os.path.join(ASSETS_DIR, filename)
    if os.path.exists(local_path):
        return local_path
    return hf_hub_download(
        repo_id=HF_REPO,
        filename=filename,
        revision=HF_REVISION,
        local_dir=ASSETS_DIR,
    )


MODEL_CHECKPOINT      = _resolve_checkpoint("video_upload/MODEL_CHECKPOINT.pt")
GLOSS2TEXT_CHECKPOINT = _resolve_checkpoint("video_upload/GLOSS2TEXT_CHECKPOINT.pt")

SIGNBART_CHECKPOINT   = _resolve_checkpoint("video_upload/SIGNBART_ASL.pth")
SIGNBART_VOCAB        = _resolve_checkpoint("video_upload/wlasl_300_vocab.json")

