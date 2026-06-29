# -*- coding: utf-8 -*-
"""
MinIO client for the Isharah AI worker.

Downloads video files from MinIO object storage to local temporary files
so the inference engine can process them.
"""

import os
import tempfile
import logging
from minio import Minio
from config import MINIO_ENDPOINT, MINIO_ACCESS_KEY, MINIO_SECRET_KEY, MINIO_BUCKET, MINIO_SECURE

logger = logging.getLogger(__name__)

# Initialise the MinIO client once at module level
_client = Minio(
    MINIO_ENDPOINT,
    access_key=MINIO_ACCESS_KEY,
    secret_key=MINIO_SECRET_KEY,
    secure=MINIO_SECURE,
)


def download_video(object_key: str) -> str:
    """
    Download a video from MinIO to a local temporary file.

    Parameters
    ----------
    object_key : str
        The MinIO object key, e.g. "users/3/videos/abc-123.mp4".

    Returns
    -------
    str
        Absolute path to the downloaded temporary file.
        Caller is responsible for cleaning up this file after use.

    Raises
    ------
    Exception
        If the download fails (network error, object not found, etc.).
    """
    # Extract extension from the object key for the temp file
    _, ext = os.path.splitext(object_key)
    if not ext:
        ext = ".mp4"

    # Create a temp file that won't be auto-deleted (caller manages cleanup)
    fd, tmp_path = tempfile.mkstemp(suffix=ext, prefix="ishara_video_")
    os.close(fd)

    try:
        logger.info(f"Downloading video from MinIO: bucket={MINIO_BUCKET}, key={object_key}")
        _client.fget_object(MINIO_BUCKET, object_key, tmp_path)
        file_size = os.path.getsize(tmp_path)
        logger.info(f"Downloaded video to {tmp_path} ({file_size / 1024 / 1024:.1f} MB)")
        return tmp_path
    except Exception:
        # Clean up the temp file if download failed
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
        raise

def get_presigned_url(object_key: str, expires_delta_seconds: int = 3600) -> str:
    """
    Generate a presigned GET URL for a MinIO object.
    
    Parameters
    ----------
    object_key : str
        The MinIO object key.
    expires_delta_seconds : int
        How long the URL is valid in seconds.
        
    Returns
    -------
    str
        The presigned HTTP URL.
    """
    from datetime import timedelta
    logger.info(f"Generating presigned GET URL for {object_key}")
    return _client.presigned_get_object(
        MINIO_BUCKET, 
        object_key, 
        expires=timedelta(seconds=expires_delta_seconds)
    )
