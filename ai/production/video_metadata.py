import cv2
import logging

logger = logging.getLogger(__name__)

def check_remote_duration(url: str) -> float:
    """
    Check the duration of a video via an HTTP/HTTPS URL using OpenCV.
    OpenCV streams the headers/moov atom to determine the duration
    without downloading the entire file.
    
    Parameters
    ----------
    url : str
        The remote video URL (e.g. MinIO presigned GET URL).
        
    Returns
    -------
    float
        The duration of the video in seconds, or 0.0 if it cannot be determined.
    """
    logger.info("Checking remote video duration via OpenCV stream...")
    try:
        cap = cv2.VideoCapture(url)
        if not cap.isOpened():
            logger.warning("Failed to open remote video stream for duration check.")
            return 0.0
            
        fps = cap.get(cv2.CAP_PROP_FPS)
        total_frames = cap.get(cv2.CAP_PROP_FRAME_COUNT)
        cap.release()
        
        if fps > 0 and total_frames > 0:
            duration = total_frames / fps
            logger.info(f"Remote video duration is {duration:.1f} seconds (fps={fps}, frames={total_frames})")
            return duration
            
        logger.warning(f"Could not determine valid duration: fps={fps}, frames={total_frames}")
        return 0.0
    except Exception as e:
        logger.error(f"Error checking remote duration: {e}")
        return 0.0
