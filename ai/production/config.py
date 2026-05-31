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
WORKER_SECRET = os.getenv("WORKER_SECRET", "change_me")
TASK_SOFT_LIMIT = int(os.getenv("TASK_SOFT_LIMIT", "300"))
TASK_HARD_LIMIT = int(os.getenv("TASK_HARD_LIMIT", "360"))
