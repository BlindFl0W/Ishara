import logging
import requests
from config import SPRING_URL, WORKER_SECRET

logger = logging.getLogger(__name__)

def post_callback(translation_id, payload):
    url = f"{SPRING_URL}/internal/translations/{translation_id}/complete"
    headers = {
        "X-Worker-Secret": WORKER_SECRET,
        "Content-Type": "application/json"
    }
    
    logger.info(f"Posting callback to {url} with status={payload.get('status')}")
    
    try:
        response = requests.post(url, json=payload, headers=headers, timeout=15)
        response.raise_for_status()
        logger.info(f"Successfully posted callback for translation_id={translation_id}")
    except Exception as e:
        logger.error(f"Failed to post callback for translation_id={translation_id}: {str(e)}")
        raise e
