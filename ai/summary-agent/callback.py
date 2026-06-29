"""Posts the finished (or failed) summary back to the Spring backend.

Mirrors the caption-agent's callback contract: a service-to-service POST guarded by the shared
``X-Worker-Secret`` header. Best-effort — failures are logged, not raised.
"""

import logging

import requests

from settings import Config

logger = logging.getLogger("summary-agent.callback")


def post_summary_result(
    config: Config,
    meeting_code: str,
    status: str,
    summary_text: str | None = None,
    ai_model_used: str | None = None,
    error_message: str | None = None,
) -> None:
    url = f"{config.spring_url}/internal/meetings/{meeting_code}/summary"
    payload = {
        "status": status,
        "summaryText": summary_text,
        "aiModelUsed": ai_model_used,
        "errorMessage": error_message,
    }
    try:
        resp = requests.post(
            url,
            json=payload,
            headers={"X-Worker-Secret": config.worker_secret},
            timeout=30,
        )
        if resp.status_code >= 400:
            logger.warning("summary callback failed: %s %s", resp.status_code, resp.text[:200])
        else:
            logger.info("summary callback ok for meeting %s (status=%s)", meeting_code, status)
    except Exception:  # noqa: BLE001 — callback is best-effort
        logger.exception("summary callback POST errored for meeting %s", meeting_code)
