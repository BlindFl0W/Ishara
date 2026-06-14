import os
import time
import logging
from celery.exceptions import SoftTimeLimitExceeded
from celery.signals import worker_ready

from celery_app import app
from callback import post_callback
from config import MODEL_CHECKPOINT, GLOSS2TEXT_CHECKPOINT
from minio_client import download_video
from model_loader import load_model, load_gloss2text_model
from video_processor import extract_features
from conformer_model import run_inference_on_chunk
from gloss_to_text_model import translate_glosses

logger = logging.getLogger(__name__)

# ── Models are loaded once at worker startup via the worker_ready signal ──────
# This ensures Celery's logging handlers are fully configured before the INFO
# messages fire, making them visible in the worker output. The signal handler
# is synchronous and blocks task consumption until loading is complete.
_model = _idx2word = None
_g2t_model = _g_vocab = _t_vocab = None


@worker_ready.connect
def load_models_on_startup(sender, **kwargs):
    global _model, _idx2word, _g2t_model, _g_vocab, _t_vocab

    logger.info("Loading Conformer model at worker startup...")
    _model, _idx2word = load_model(MODEL_CHECKPOINT)
    logger.info("Model loaded successfully.")

    logger.info("Loading Gloss-to-Text model at worker startup...")
    _g2t_model, _g_vocab, _t_vocab = load_gloss2text_model(GLOSS2TEXT_CHECKPOINT)
    logger.info("Gloss-to-Text model loaded successfully.")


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

        t_start = time.time()

        # Step 2: Video → model-ready features (T, 172)
        features = extract_features(video_path)

        # Step 3: Conformer → gloss string + blank ratio
        gloss_string, blank_ratio = run_inference_on_chunk(features, _model, _idx2word)
        logger.info(f"Conformer result: glosses='{gloss_string}' | blank_ratio={blank_ratio:.1%}")

        # Step 4: Gloss string → natural text
        translated_text = translate_glosses(gloss_string, _g2t_model, _g_vocab, _t_vocab)
        logger.info(f"Gloss-to-text result: '{translated_text}'")

        processing_time_ms = int((time.time() - t_start) * 1000)
        glosses = gloss_string.split() if gloss_string else []
        
        result = {
            "status": "COMPLETED",
            "translatedText": translated_text,
            "glosses": glosses,
            "processingTimeMs": processing_time_ms,
            "errorMessage": None,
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
