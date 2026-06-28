import requests
from celery.utils.log import get_task_logger
from config import GOOGLE_TRANSLATE_API_KEY

logger = get_task_logger(__name__)

def translate_text(text: str, target_code: str, source_code: str = "ar") -> str:
    """
    Translates text using Google Cloud Translation v2 (Basic) REST API.
    Returns the original text if missing key, languages match, or API fails.
    Raises on HTTP or parse errors.
    """
    if not text or not text.strip() or not GOOGLE_TRANSLATE_API_KEY:
        return text

    if source_code.lower() == target_code.lower():
        return text

    url = f"https://translation.googleapis.com/language/translate/v2?key={GOOGLE_TRANSLATE_API_KEY}"
    payload = {
        "q": text,
        "source": source_code,
        "target": target_code,
        "format": "text",
        "model": "nmt"
    }

    response = requests.post(url, json=payload, timeout=10)
    response.raise_for_status()

    data = response.json()
    return data["data"]["translations"][0]["translatedText"]
