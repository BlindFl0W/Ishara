from celery import Celery
from kombu import Queue, Exchange
from config import RABBITMQ_URL, TASK_SOFT_LIMIT, TASK_HARD_LIMIT

app = Celery("ishara_worker", broker=RABBITMQ_URL, include=["tasks"])

app.conf.update(
    task_queues=(
        Queue(
            "translation.queue",
            Exchange("translation.exchange", type="direct"),
            routing_key="translation.process",
            # Dead-letter rejected (poison) messages. MUST match the backend's queue args exactly
            # (config/RabbitMQConfig.java) or RabbitMQ rejects the redeclare with PRECONDITION_FAILED.
            queue_arguments={
                "x-dead-letter-exchange": "translation.dlx",
                "x-dead-letter-routing-key": "translation.dead",
            },
        ),
    ),
    task_default_queue="translation.queue",
    task_default_exchange="translation.exchange",
    task_default_routing_key="translation.process",
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    task_protocol=1,  # Celery v1 protocol for cross-language compatibility
    task_acks_late=True,  # Ack only after task execution finishes
    worker_prefetch_multiplier=1,  # Strict prefetch limit of 1 task per worker (GPU-safe)
    task_soft_time_limit=TASK_SOFT_LIMIT,
    task_time_limit=TASK_HARD_LIMIT
)

if __name__ == "__main__":
    app.start()

