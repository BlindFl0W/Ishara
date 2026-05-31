from celery_app import app
from callback import post_callback
from celery.exceptions import SoftTimeLimitExceeded
import logging

logger = logging.getLogger(__name__)

@app.task(
    bind=True,
    name="ishara_worker.tasks.process_translation",
    max_retries=3,
    default_retry_delay=30,
)
def process_translation(self, translationId, videoObjectKey, sourceLanguageCode, targetLanguageCode):
    logger.info(f"Processing translation job: id={translationId}, video={videoObjectKey}, {sourceLanguageCode}->{targetLanguageCode}")
    
    try:
        # Simulate processing delay (mocking the AI inference logic)
        import time
        time.sleep(2)
        
        # Hardcoded message mock logic
        result = {
            "status": "COMPLETED",
            "translatedText": "Hello, how are you?",
            "glosses": ["HELLO", "HOW", "YOU"],
            "errorMessage": None
        }
        
        post_callback(translationId, result)
        
    except SoftTimeLimitExceeded as exc:
        logger.warning(f"Soft time limit exceeded for translation id={translationId}, retrying...")
        try:
            self.retry(exc=exc, countdown=60)
        except Exception as retry_exc:
            # Send failure callback if we ran out of retries
            post_callback(translationId, {
                "status": "FAILED",
                "errorMessage": f"Time limit exceeded: {str(retry_exc)}"
            })
            raise retry_exc
            
    except Exception as exc:
        logger.error(f"Error processing translation id={translationId}: {str(exc)}")
        if self.request.retries >= self.max_retries:
            # We reached max retries, report failure to backend
            post_callback(translationId, {
                "status": "FAILED",
                "errorMessage": str(exc)
            })
        else:
            try:
                self.retry(exc=exc, countdown=30)
            except Exception as retry_exc:
                raise retry_exc
