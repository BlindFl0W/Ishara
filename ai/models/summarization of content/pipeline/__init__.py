"""
pipeline/__init__.py — Public surface of the pipeline package.
"""

from pipeline.audio_extractor import extract_audio
from pipeline.vad_chunker import split_audio_by_vad
from pipeline.asr_transcriber import transcribe_chunks
from pipeline.normalizer import normalize_all_chunks
from pipeline.summarizer import summarize_all_chunks, merge_summaries

__all__ = [
    "extract_audio",
    "split_audio_by_vad",
    "transcribe_chunks",
    "normalize_all_chunks",
    "summarize_all_chunks",
    "merge_summaries",
]
