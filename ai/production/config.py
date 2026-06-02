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
TASK_SOFT_LIMIT = int(os.getenv("TASK_SOFT_LIMIT", "300"))
TASK_HARD_LIMIT = int(os.getenv("TASK_HARD_LIMIT", "360"))

# MinIO object storage (for downloading uploaded videos)
MINIO_ENDPOINT = os.getenv("MINIO_ENDPOINT", "localhost:9000")
MINIO_ACCESS_KEY = os.getenv("MINIO_ACCESS_KEY", "minioadmin")
MINIO_SECRET_KEY = os.getenv("MINIO_SECRET_KEY", "minioadmin")
MINIO_BUCKET = os.getenv("MINIO_BUCKET", "ishara-videos")
MINIO_SECURE = os.getenv("MINIO_SECURE", "false").lower() == "true"

# Model checkpoint path
MODEL_CHECKPOINT = os.getenv("MODEL_CHECKPOINT", os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "demo", "realtime_conformer",
    "isharah-1000-conformer-pose-dataset-keypoints-pytorch-default-v1",
    "checkpoints_pose_challenge", "epoch_0677.pt",
))

# Gloss-to-text model checkpoint path
GLOSS2TEXT_CHECKPOINT = os.getenv("GLOSS2TEXT_CHECKPOINT", os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "models", "gloss-to-text-isharah1000", "gloss2text_complete1.pt",
))
