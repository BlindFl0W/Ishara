"""
asr_transcriber.py — Step 3: Transcribe audio chunks using EgypTalk ASR.

Model: NAMAA-Space/EgypTalk-ASR-v2 (via NVIDIA NeMo)
Input: List of 16 kHz mono WAV file paths
Output: List of Egyptian Arabic dialect text strings
"""

import logging
from typing import List

from config import EGYPTALK_MODEL_ID

logger = logging.getLogger(__name__)

# Module-level singleton — model is loaded once and reused across all chunks
_asr_model = None


def _get_asr_model():
    """
    Load the EgypTalk ASR model from NeMo (downloads on first run, cached after).
    Returns the cached model on subsequent calls.
    """
    global _asr_model
    if _asr_model is None:
        logger.info(f"Loading EgypTalk ASR model: {EGYPTALK_MODEL_ID}")
        logger.info("(First run will download model weights from HuggingFace — may take a while)")

        # Import here to avoid NeMo's heavy import cost at module load time
        from nemo.collections.asr.models import ASRModel  # noqa: PLC0415
        from huggingface_hub import hf_hub_download

        logger.info("Downloading .nemo file from HuggingFace (if not cached) …")
        nemo_file_path = hf_hub_download(
            repo_id=EGYPTALK_MODEL_ID,
            filename="asr-egyptian-nemo-v2.0.nemo"
        )

        logger.info(f"Restoring model from {nemo_file_path} …")
        _asr_model = ASRModel.restore_from(nemo_file_path)
        _asr_model.eval()
        logger.info("EgypTalk ASR model loaded successfully.")

    return _asr_model


def transcribe_chunks(chunk_paths: List[str]) -> List[str]:
    """
    Transcribe a list of audio chunk files using EgypTalk ASR.

    Args:
        chunk_paths: Ordered list of 16 kHz mono WAV file paths.

    Returns:
        Ordered list of transcription strings in Egyptian Arabic dialect.
        Each string corresponds to one chunk.

    Raises:
        ValueError: If chunk_paths is empty.
        FileNotFoundError: If any chunk file does not exist.
    """
    if not chunk_paths:
        raise ValueError("chunk_paths must not be empty.")

    import os  # noqa: PLC0415

    for path in chunk_paths:
        if not os.path.isfile(path):
            raise FileNotFoundError(f"Chunk file not found: {path}")

    model = _get_asr_model()

    logger.info(f"Transcribing {len(chunk_paths)} chunk(s) with EgypTalk ASR …")

    # batch_size=1 keeps memory usage low on CPU-only machines.
    # In newer NeMo versions, this may return a tuple or a list of Hypothesis objects.
    raw_output = model.transcribe(chunk_paths, batch_size=1)
    if isinstance(raw_output, tuple):
        raw_output = raw_output[0]

    transcriptions = []
    for i, (path, item) in enumerate(zip(chunk_paths, raw_output)):
        # Extract text whether it's a Hypothesis object or a string
        text = item.text if hasattr(item, "text") else str(item)
        transcriptions.append(text)

        preview = text[:80].replace("\n", " ")
        logger.debug(f"Chunk {i:03d}: {preview!r} …")

    logger.info("Transcription complete.")
    return transcriptions
