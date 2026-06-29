"""Configuration for the summary-agent worker.

Named ``settings`` rather than ``config`` on purpose: in ``model`` mode we add the existing
summarization pipeline (``ai/models/summarization of content``) to ``sys.path`` and import it, and
that package has its own top-level ``config`` module — sharing the name would shadow it.
"""

import os
from dataclasses import dataclass

from dotenv import load_dotenv

# Load the repo-root .env if present (same approach as the caption-agent).
_current_dir = os.path.dirname(os.path.abspath(__file__))
_root_dir = os.path.dirname(os.path.dirname(_current_dir))  # ai/summary-agent -> ai -> repo root
_dotenv_path = os.path.join(_root_dir, ".env")
if os.path.exists(_dotenv_path):
    load_dotenv(dotenv_path=_dotenv_path)
else:
    load_dotenv()


@dataclass(frozen=True)
class Config:
    rabbitmq_url: str
    spring_url: str
    worker_secret: str
    # "mock" (default) emits a placeholder summary; "model" runs the real Qwen pipeline.
    summary_backend: str
    # Location of the existing summarization pipeline, imported lazily in model mode.
    summarization_dir: str
    # RabbitMQ topology — must match RabbitMQConfig on the backend.
    exchange: str
    queue: str
    routing_key: str
    dlx: str
    dlq: str
    dlq_routing_key: str

    @classmethod
    def from_env(cls) -> "Config":
        default_summ_dir = os.path.join(_root_dir, "ai", "models", "summarization of content")
        return cls(
            rabbitmq_url=os.getenv("RABBITMQ_URL", "amqp://guest:guest@localhost:5672/%2F"),
            spring_url=os.getenv("SPRING_URL", "http://localhost:8080"),
            worker_secret=os.getenv("WORKER_SECRET", "dev-worker-secret"),
            summary_backend=os.getenv("SUMMARY_BACKEND", "mock").lower(),
            summarization_dir=os.getenv("SUMMARIZATION_DIR", default_summ_dir),
            exchange=os.getenv("SUMMARY_EXCHANGE", "summary.exchange"),
            queue=os.getenv("SUMMARY_QUEUE", "summary.queue"),
            routing_key=os.getenv("SUMMARY_ROUTING_KEY", "summary.process"),
            dlx=os.getenv("SUMMARY_DLX", "summary.dlx"),
            dlq=os.getenv("SUMMARY_DLQ", "summary.dlq"),
            dlq_routing_key=os.getenv("SUMMARY_DLQ_ROUTING_KEY", "summary.dead"),
        )
