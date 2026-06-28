import os
import time
import logging
from celery.exceptions import Reject, Retry, SoftTimeLimitExceeded
from celery.signals import worker_ready

from celery_app import app
from callback import post_callback, post_stage
from config import MODEL_CHECKPOINT, GLOSS2TEXT_CHECKPOINT, SIGNBART_CHECKPOINT, SIGNBART_VOCAB, MAX_VIDEO_FRAMES
from minio_client import download_video, get_presigned_url
from model_loader import load_model, load_gloss2text_model, load_signbart_model
from video_processor import extract_all_features
from conformer_model import run_inference_on_chunk
from gloss_to_text_model import translate_glosses
from signbart_model import run_signbart_inference
from translator import translate_text
from video_metadata import check_remote_duration

logger = logging.getLogger(__name__)

# ── Models are loaded once at worker startup via the worker_ready signal ──────
# This ensures Celery's logging handlers are fully configured before the INFO
# messages fire, making them visible in the worker output. The signal handler
# is synchronous and blocks task consumption until loading is complete.
_model = _idx2word = None
_g2t_model = _g_vocab = _t_vocab = None
_signbart_model = _signbart_idx2gloss = None
# True only once the primary pipeline models (Conformer + Gloss2Text) have loaded.
# SignBart is optional — if it fails, the worker still serves jobs.
_models_loaded = False
_model_load_error = None


@worker_ready.connect
def load_models_on_startup(sender, **kwargs):
    global _model, _idx2word, _g2t_model, _g_vocab, _t_vocab, \
           _signbart_model, _signbart_idx2gloss, _models_loaded, _model_load_error

    try:
        logger.info("Loading Conformer model at worker startup...")
        _model, _idx2word = load_model(MODEL_CHECKPOINT)
        logger.info("Model loaded successfully.")

        logger.info("Loading Gloss-to-Text model at worker startup...")
        _g2t_model, _g_vocab, _t_vocab = load_gloss2text_model(GLOSS2TEXT_CHECKPOINT)
        logger.info("Gloss-to-Text model loaded successfully.")

        _models_loaded = True
    except Exception as exc:
        # Don't crash the worker (a dead container with no restart policy just leaves jobs stuck);
        # instead stay up and reject every job fast with a clear FATAL log + FAILED callback.
        _model_load_error = str(exc)
        logger.critical(
            "FATAL: model checkpoints failed to load (%s). The worker will reject every job until "
            "the weights exist at the configured paths — see ai/production/assets/README.md.",
            exc, exc_info=True,
        )
        return   # skip SignBart loading if primary pipeline is already broken

    # SignBart is optional: a failure here is logged but does NOT block job processing.
    try:
        logger.info("Loading SignBart model at worker startup...")
        _signbart_model, _signbart_idx2gloss = load_signbart_model(SIGNBART_CHECKPOINT, SIGNBART_VOCAB)
        logger.info("SignBart model loaded successfully.")
    except Exception as exc:
        logger.warning(
            "SignBart checkpoint failed to load (%s). ASL recognition will be skipped "
            "but the primary pipeline (Conformer + Gloss2Text) remains operational.",
            exc, exc_info=True,
        )


def _fail(translation_id, message, traceId=None):
    """Post a terminal FAILED callback, then dead-letter the message (no requeue, no retry)."""
    payload = {"status": "FAILED", "errorMessage": message}
    if traceId:
        payload["traceId"] = traceId
    post_callback(translation_id, payload)
    raise Reject(message, requeue=False)


@app.task(
    bind=True,
    name="ishara_worker.tasks.process_translation",
    max_retries=3,
    default_retry_delay=30,
)
def process_translation(self, translationId, videoObjectKey, sourceLanguageCode, targetLanguageCode, schemaVersion=1, traceId=None):
    # schemaVersion mirrors TranslationMessage.CURRENT_SCHEMA_VERSION on the backend; accepted (and
    # ignored for v1) so the contract is explicit and forward-compatible. See README "Job contract".
    trace_prefix = f"[Trace:{traceId}] " if traceId else ""
    logger.info(f"{trace_prefix}Processing translation job: id={translationId}, video={videoObjectKey}, {sourceLanguageCode}->{targetLanguageCode} (schema v{schemaVersion})")

    # Fail fast if the models never loaded: retrying cannot help, and re-running extraction would
    # waste minutes per attempt (the 'EXTRACTING → RECOGNIZING → EXTRACTING' loop on a None model).
    if not _models_loaded:
        logger.error(f"{trace_prefix}Rejecting translation id={translationId}: models not loaded ({_model_load_error})")
        _fail(translationId, "Translation service is temporarily unavailable (model not loaded).", traceId=traceId)

    video_path = None
    try:
        # Transient phase — verify duration and download from MinIO.
        post_stage(translationId, "EXTRACTING")
        
        # Check duration via remote HTTP stream to avoid downloading huge files
        presigned_url = get_presigned_url(videoObjectKey)
        duration = check_remote_duration(presigned_url)
        if duration > 360.0:
            logger.warning(f"{trace_prefix}Video too long for id={translationId}: {duration:.1f}s > 360s")
            _fail(translationId, "The video is too long. Please upload a shorter clip.", traceId=traceId)

        try:
            video_path = download_video(videoObjectKey)
        except Exception as exc:
            logger.warning(f"{trace_prefix}Transient download failure for id={translationId} "
                           f"(attempt {self.request.retries + 1}): {exc}")
            raise self.retry(exc=exc, countdown=30)

        # Deterministic phase — extract → recognize → translate. A failure here won't fix itself on a
        # replay, so it fails the job immediately (dead-letters) instead of looping the whole pipeline.
        t_start = time.time()
        
        post_stage(translationId, "RECOGNIZING")

        t_extract_start = time.time()
        # Video → model-ready features for both models (single MediaPipe pass)
        conformer_features, signbart_keypoints = extract_all_features(video_path)
        extraction_time_ms = int((time.time() - t_extract_start) * 1000)

        # Guard: reject overly long clips before the heavy models run.
        if len(conformer_features) > MAX_VIDEO_FRAMES:
            logger.warning(f"{trace_prefix}Video too long for id={translationId}: {len(conformer_features)} > {MAX_VIDEO_FRAMES} frames")
            _fail(translationId, "The video is too long. Please upload a shorter clip.", traceId=traceId)

        t_recognize_start = time.time()
        # Conformer → gloss string + blank ratio
        source_lang = str(sourceLanguageCode).strip().upper()
        text_lang = "ar"
        if source_lang == "ARSL":
            # Conformer → gloss string + blank ratio
            gloss_string, blank_ratio = run_inference_on_chunk(conformer_features, _model, _idx2word)
            logger.info(f"{trace_prefix}Conformer result: glosses='{gloss_string}' | blank_ratio={blank_ratio:.1%}")

            # Gloss string → natural text
            source_text = translate_glosses(gloss_string, _g2t_model, _g_vocab, _t_vocab)
            logger.info(f"{trace_prefix}Gloss-to-text result: '{source_text}'")

            glosses = gloss_string.split() if gloss_string else []
            text_lang = "ar"
        elif source_lang == "ASL":
            if _signbart_model is None:
                _fail(translationId, "ASL model (SignBart) is not loaded on this worker.", traceId=traceId)
            source_text = run_signbart_inference(signbart_keypoints, _signbart_model, _signbart_idx2gloss)
            logger.info(f"{trace_prefix}SignBart result: '{source_text}'")
            glosses = [source_text] if source_text else []
            text_lang = "en"
        else:
            _fail(translationId, f"Unsupported source language code: {sourceLanguageCode}", traceId=traceId)
        
        recognition_time_ms = int((time.time() - t_recognize_start) * 1000)


        post_stage(translationId, "TRANSLATING")
        t_translate_start = time.time()
        try:
            translated_text = translate_text(source_text, targetLanguageCode, text_lang)
        except Exception as exc:
            logger.warning(f"{trace_prefix}Translation to {targetLanguageCode} failed for id={translationId}: {exc} — falling back to original")
            translated_text = source_text
        translation_time_ms = int((time.time() - t_translate_start) * 1000)

        processing_time_ms = int((time.time() - t_start) * 1000)

        result = {
            "status": "COMPLETED",
            "sourceText": source_text,
            "translatedText": translated_text,
            "glosses": glosses,
            "processingTimeMs": processing_time_ms,
            "extractionTimeMs": extraction_time_ms,
            "recognitionTimeMs": recognition_time_ms,
            "translationTimeMs": translation_time_ms,
            "errorMessage": None,
        }
        if traceId:
            result["traceId"] = traceId

        logger.info(f"{trace_prefix}Inference complete for id={translationId}: source_lang={sourceLanguageCode} | glosses={glosses} | translatedText='{translated_text}'")
        post_callback(translationId, result)

    except (Reject, Retry):
        # _fail() / self.retry() already decided the outcome — let Celery act on it.
        raise

    except SoftTimeLimitExceeded as exc:
        logger.warning(f"{trace_prefix}Soft time limit exceeded for translation id={translationId}, retrying...")
        try:
            self.retry(exc=exc, countdown=60)
        except Exception as retry_exc:
            # Out of retries: fail and dead-letter to translation.dlq for inspection.
            _fail(translationId, f"Time limit exceeded: {retry_exc}", traceId=traceId)

    except Exception as exc:
        # Deterministic processing error (bad/corrupt video, model/data mismatch, …). Do NOT replay
        # the whole pipeline — fail the job and dead-letter it instead of looping.
        logger.error(f"{trace_prefix}Non-retryable processing error for translation id={translationId}: {exc}")
        _fail(translationId, f"Could not process the video: {exc}", traceId=traceId)

    finally:
        # Always clean up the temp video file
        if video_path and os.path.exists(video_path):
            try:
                os.remove(video_path)
                logger.info(f"Cleaned up temp video: {video_path}")
            except OSError as e:
                logger.warning(f"Failed to clean up temp video {video_path}: {e}")
