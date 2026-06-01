import os
import time
import logging
from celery.exceptions import SoftTimeLimitExceeded

from celery_app import app
from callback import post_callback
from config import MODEL_CHECKPOINT
from inference_engine import load_model, run_full_pipeline
from minio_client import download_video

logger = logging.getLogger(__name__)

# ── Eager-load model once at worker startup ──────────────────────────
# This avoids the ~5-10s checkpoint load on every task.
logger.info("Loading Conformer model at worker startup...")
_model, _idx2word = load_model(MODEL_CHECKPOINT)
logger.info("Model loaded successfully.")


@app.task(
    bind=True,
    name="ishara_worker.tasks.process_translation",
    max_retries=3,
    default_retry_delay=30,
)
def process_translation(self, translationId, videoObjectKey, sourceLanguageCode, targetLanguageCode):
    logger.info(f"Processing translation job: id={translationId}, video={videoObjectKey}, {sourceLanguageCode}->{targetLanguageCode}")
    
    video_path = None
    try:
        # Step 1: Download video from MinIO to a local temp file
        video_path = download_video(videoObjectKey)
        
        # Step 2: Run the full inference pipeline (whole-window mode)
        t_start = time.time()
        glosses = run_full_pipeline(video_path, _model, _idx2word)
        processing_time_ms = int((time.time() - t_start) * 1000)
        
        # Step 3: Build result
        # translatedText is a placeholder (space-joined glosses) until
        # a dedicated text generation model is integrated later.
        gloss_text = " ".join(glosses) if glosses else ""
        
        result = {
            "status": "COMPLETED",
            "translatedText": gloss_text,
            "glosses": glosses,
            "processingTimeMs": processing_time_ms,
            "errorMessage": None
        }
        
        logger.info(f"Inference complete for id={translationId}: glosses={glosses}")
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
    finally:
        # Always clean up the temp video file
        if video_path and os.path.exists(video_path):
            try:
                os.remove(video_path)
                logger.info(f"Cleaned up temp video: {video_path}")
            except OSError as e:
                logger.warning(f"Failed to clean up temp video {video_path}: {e}")
