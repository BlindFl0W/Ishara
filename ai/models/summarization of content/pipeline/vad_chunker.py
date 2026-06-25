"""
vad_chunker.py — Step 2: Split extracted audio into smart chunks using Silero VAD.

Silero VAD is loaded directly from torch.hub — no separate pip package required.
Chunks are split on silence boundaries so no word is ever cut mid-speech.
"""

import os
import logging
from typing import List

import torch
import torchaudio

from config import (
    TEMP_AUDIO_DIR,
    ASR_SAMPLE_RATE,
    MAX_CHUNK_DURATION_SEC,
    VAD_MIN_SPEECH_SEC,
    VAD_SPEECH_PAD_SEC,
)

logger = logging.getLogger(__name__)


def _load_silero_vad():
    """Load Silero VAD model and utilities from torch.hub (cached after first download)."""
    logger.info("Loading Silero VAD model from torch.hub …")
    import time
    
    # Try up to 5 times to handle temporary network timeouts
    for attempt in range(5):
        try:
            model, utils = torch.hub.load(
                repo_or_dir="snakers4/silero-vad",
                model="silero_vad",
                force_reload=False,
                onnx=False,
                verbose=False,
                trust_repo=True,
            )
            break
        except Exception as e:
            if attempt == 4:
                logger.error("Failed to download Silero VAD after 5 attempts.")
                raise
            logger.warning(f"Network timeout ({e}). Retrying in 5 seconds (Attempt {attempt+1}/5)...")
            time.sleep(5)
            
    (get_speech_timestamps, _, read_audio, _, _) = utils
    logger.info("Silero VAD loaded.")
    return model, get_speech_timestamps, read_audio


def _save_chunk(waveform: torch.Tensor, sample_rate: int, chunk_index: int) -> str:
    """
    Save a waveform tensor as a WAV file.

    Args:
        waveform: 1-D or 2-D tensor (channels × samples).
        sample_rate: Sample rate of the audio.
        chunk_index: Zero-based chunk index used in the filename.

    Returns:
        Full path to the saved WAV file.
    """
    os.makedirs(TEMP_AUDIO_DIR, exist_ok=True)
    chunk_path = os.path.join(TEMP_AUDIO_DIR, f"chunk_{chunk_index:03d}.wav")

    import soundfile as sf
    if waveform.dim() == 1:
        waveform = waveform.unsqueeze(0)  # (1, samples)

    # sf.write expects (frames, channels), so we transpose the (channels, frames) tensor
    sf.write(chunk_path, waveform.t().cpu().numpy(), sample_rate)
    return chunk_path


def split_audio_by_vad(audio_path: str) -> List[str]:
    """
    Run Silero VAD on the given WAV file and split it into speech chunks.

    Segments that are too short (< VAD_MIN_SPEECH_SEC) are discarded.
    Consecutive segments are merged until they would exceed MAX_CHUNK_DURATION_SEC.

    Args:
        audio_path: Path to the 16 kHz mono WAV file.

    Returns:
        Ordered list of file paths for each audio chunk.

    Raises:
        FileNotFoundError: If audio_path does not exist.
    """
    if not os.path.isfile(audio_path):
        raise FileNotFoundError(f"Audio file not found: {audio_path}")

    # ── Load waveform ──────────────────────────────────────────────────────────
    logger.info(f"Loading audio for VAD: {audio_path}")
    import soundfile as sf
    waveform_np, sr = sf.read(audio_path, dtype="float32")
    waveform = torch.from_numpy(waveform_np)
    if waveform.dim() == 1:
        waveform = waveform.unsqueeze(0)
    else:
        waveform = waveform.t()

    # Resample if needed (should already be 16 kHz from audio_extractor)
    if sr != ASR_SAMPLE_RATE:
        logger.warning(f"Unexpected sample rate {sr}; resampling to {ASR_SAMPLE_RATE}")
        resampler = torchaudio.transforms.Resample(sr, ASR_SAMPLE_RATE)
        waveform = resampler(waveform)

    # Silero VAD expects a 1-D tensor at 16 kHz
    audio_1d = waveform.squeeze(0)

    # ── Run VAD ────────────────────────────────────────────────────────────────
    vad_model, get_speech_timestamps, _ = _load_silero_vad()

    speech_timestamps = get_speech_timestamps(
        audio_1d,
        vad_model,
        sampling_rate=ASR_SAMPLE_RATE,
        min_speech_duration_ms=int(VAD_MIN_SPEECH_SEC * 1000),
        speech_pad_ms=int(VAD_SPEECH_PAD_SEC * 1000),
        return_seconds=False,  # returns sample indices
    )

    if not speech_timestamps:
        logger.warning("VAD found no speech segments. Treating the whole file as one chunk.")
        chunk_path = _save_chunk(audio_1d, ASR_SAMPLE_RATE, 0)
        return [chunk_path]

    logger.info(f"VAD detected {len(speech_timestamps)} raw speech segment(s).")

    # ── Merge segments into ≤ MAX_CHUNK_DURATION_SEC chunks ───────────────────
    max_samples = int(MAX_CHUNK_DURATION_SEC * ASR_SAMPLE_RATE)
    chunks: List[str] = []
    current_start = speech_timestamps[0]["start"]
    current_end = speech_timestamps[0]["end"]

    for seg in speech_timestamps[1:]:
        seg_start = seg["start"]
        seg_end = seg["end"]

        if (seg_end - current_start) <= max_samples:
            # Still within the chunk budget — extend the current chunk
            current_end = seg_end
        else:
            # Flush the current chunk
            chunk_waveform = audio_1d[current_start:current_end]
            chunk_path = _save_chunk(chunk_waveform, ASR_SAMPLE_RATE, len(chunks))
            chunks.append(chunk_path)
            logger.debug(
                f"Chunk {len(chunks):03d}: samples {current_start}–{current_end} "
                f"({(current_end - current_start) / ASR_SAMPLE_RATE:.1f}s)"
            )
            # Start a new chunk at this segment
            current_start = seg_start
            current_end = seg_end

    # Flush the last pending chunk
    chunk_waveform = audio_1d[current_start:current_end]
    chunk_path = _save_chunk(chunk_waveform, ASR_SAMPLE_RATE, len(chunks))
    chunks.append(chunk_path)

    logger.info(f"Created {len(chunks)} audio chunk(s) in {TEMP_AUDIO_DIR}")
    return chunks
