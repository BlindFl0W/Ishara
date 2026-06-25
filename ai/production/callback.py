import hashlib
import hmac
import json
import logging
import time
import uuid

import requests
from config import SPRING_URL, WORKER_SECRET

logger = logging.getLogger(__name__)

_MAX_ATTEMPTS = 5
_BASE_BACKOFF_SECONDS = 1.0


def _signed_headers(body: str) -> dict:
    """HMAC-sign "{timestamp}.{body}" so the backend can verify X-Signature/X-Timestamp."""
    timestamp = str(int(time.time()))
    signature = hmac.new(
        WORKER_SECRET.encode("utf-8"),
        f"{timestamp}.{body}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return {
        "Content-Type": "application/json",
        "X-Timestamp": timestamp,
        "X-Signature": signature,
    }


def post_callback(translation_id, payload):
    """
    POST the final result/status callback, signed and retried with backoff.

    A stable `deliveryId` is attached and reused across retries, so a redelivery after a lost
    response is deduped server-side instead of double-applying. The timestamp/signature are
    recomputed each attempt so a slow retry is not rejected for clock skew.
    """
    body_dict = dict(payload)
    body_dict.setdefault("deliveryId", str(uuid.uuid4()))
    body = json.dumps(body_dict)
    url = f"{SPRING_URL}/internal/translations/{translation_id}/complete"

    last_error = None
    for attempt in range(1, _MAX_ATTEMPTS + 1):
        try:
            response = requests.post(url, data=body, headers=_signed_headers(body), timeout=15)
            response.raise_for_status()
            logger.info(
                f"Posted callback for translation_id={translation_id} "
                f"(status={body_dict.get('status')}, attempt={attempt})"
            )
            return
        except Exception as e:
            last_error = e
            logger.warning(
                f"Callback attempt {attempt}/{_MAX_ATTEMPTS} failed for "
                f"translation_id={translation_id}: {e}"
            )
            if attempt < _MAX_ATTEMPTS:
                time.sleep(_BASE_BACKOFF_SECONDS * (2 ** (attempt - 1)))

    logger.error(f"All callback attempts failed for translation_id={translation_id}: {last_error}")
    raise last_error


def post_stage(translation_id, stage):
    """
    Report a processing stage (EXTRACTING / RECOGNIZING / TRANSLATING). Best-effort: a single signed
    request, and failures are swallowed — progress UI must never break the actual translation.
    """
    body = json.dumps({"stage": stage})
    url = f"{SPRING_URL}/internal/translations/{translation_id}/stage"
    try:
        requests.post(url, data=body, headers=_signed_headers(body), timeout=10).raise_for_status()
        logger.info(f"Reported stage '{stage}' for translation_id={translation_id}")
    except Exception as e:
        logger.warning(f"Failed to report stage '{stage}' for translation_id={translation_id}: {e}")
