"""
audio_extractor.py — Step 1: Extract 16 kHz mono WAV audio from a video file using ffmpeg.
"""

import os
import subprocess
import logging

from config import TEMP_AUDIO_DIR, ASR_SAMPLE_RATE

logger = logging.getLogger(__name__)


def extract_audio(video_path: str) -> str:
    """
    Extract audio from a video file and save it as a 16 kHz mono WAV.

    Args:
        video_path: Absolute or relative path to the input video file.

    Returns:
        Path to the extracted WAV file (inside TEMP_AUDIO_DIR).

    Raises:
        FileNotFoundError: If the video file does not exist.
        RuntimeError: If ffmpeg fails to extract audio.
    """
    if not os.path.isfile(video_path):
        raise FileNotFoundError(f"Video file not found: {video_path}")

    os.makedirs(TEMP_AUDIO_DIR, exist_ok=True)

    # Output path: temp_audio/audio.wav
    output_path = os.path.join(TEMP_AUDIO_DIR, "audio.wav")

    logger.info(f"Extracting audio from: {video_path}")
    logger.info(f"Output WAV path: {output_path}")

    # Build the ffmpeg command:
    #   -y          → overwrite output without asking
    #   -i          → input file
    #   -ar 16000   → resample to 16 kHz (required by EgypTalk ASR)
    #   -ac 1       → convert to mono
    #   -vn         → strip video stream
    command = [
        "ffmpeg",
        "-y",
        "-i", video_path,
        "-ar", str(ASR_SAMPLE_RATE),
        "-ac", "1",
        "-vn",
        output_path,
    ]

    logger.debug(f"Running: {' '.join(command)}")

    result = subprocess.run(
        command,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )

    if result.returncode != 0:
        raise RuntimeError(
            f"ffmpeg failed with exit code {result.returncode}.\n"
            f"stderr:\n{result.stderr}"
        )

    logger.info(f"Audio extracted successfully → {output_path}")
    return output_path
