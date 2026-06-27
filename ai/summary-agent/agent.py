"""summary-agent — consumes meeting-summary jobs from RabbitMQ and posts results back.

One job per ended meeting (published by the backend's SummaryProducer). For each job we summarize
the transcript (mock or real Qwen, see summarizer.py) and POST the result to the backend, which
persists it and emails the attendees.
"""

import json
import logging
import time

import pika

from callback import post_summary_result
from settings import Config
from summarizer import summarize

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("summary-agent")

CONFIG = Config.from_env()


def _declare_topology(channel) -> None:
    """Declare the same exchange/queue/DLQ the backend declares, so either can start first."""
    channel.exchange_declare(CONFIG.exchange, exchange_type="direct", durable=True)
    channel.exchange_declare(CONFIG.dlx, exchange_type="direct", durable=True)
    channel.queue_declare(CONFIG.dlq, durable=True)
    channel.queue_bind(CONFIG.dlq, CONFIG.dlx, routing_key=CONFIG.dlq_routing_key)
    channel.queue_declare(
        CONFIG.queue,
        durable=True,
        arguments={
            "x-dead-letter-exchange": CONFIG.dlx,
            "x-dead-letter-routing-key": CONFIG.dlq_routing_key,
        },
    )
    channel.queue_bind(CONFIG.queue, CONFIG.exchange, routing_key=CONFIG.routing_key)


def _on_message(channel, method, _properties, body) -> None:
    try:
        msg = json.loads(body)
    except (ValueError, TypeError):
        logger.exception("Unparseable message — dead-lettering")
        channel.basic_nack(method.delivery_tag, requeue=False)
        return

    meeting_code = msg.get("meetingCode")
    summary_id = msg.get("summaryId")
    segments = msg.get("segments") or []
    target = (msg.get("targetLanguage") or "AR").upper()
    logger.info(
        "Summarizing meeting=%s summaryId=%s segments=%d target=%s",
        meeting_code, summary_id, len(segments), target,
    )

    try:
        text, model_name = summarize(segments, target, CONFIG)
        post_summary_result(
            CONFIG, meeting_code, status="COMPLETED",
            summary_text=text, ai_model_used=model_name,
        )
    except Exception as exc:  # noqa: BLE001 — report failure, never crash the consumer loop
        logger.exception("Summarization failed for meeting %s", meeting_code)
        post_summary_result(
            CONFIG, meeting_code, status="FAILED",
            error_message=str(exc), ai_model_used=CONFIG.summary_backend,
        )

    channel.basic_ack(method.delivery_tag)


def main() -> None:
    params = pika.URLParameters(CONFIG.rabbitmq_url)
    while True:
        try:
            connection = pika.BlockingConnection(params)
            channel = connection.channel()
            _declare_topology(channel)
            channel.basic_qos(prefetch_count=1)
            channel.basic_consume(CONFIG.queue, on_message_callback=_on_message)
            logger.info("summary-agent ready (backend=%s) — waiting for jobs", CONFIG.summary_backend)
            channel.start_consuming()
        except pika.exceptions.AMQPConnectionError:
            logger.warning("RabbitMQ unavailable; retrying in 5s")
            time.sleep(5)
        except KeyboardInterrupt:
            logger.info("shutting down")
            break


if __name__ == "__main__":
    main()
