"""
pipeline/__init__.py — Public surface of the text summarization pipeline package.
"""

from pipeline.text_chunker import chunk_text
from pipeline.text_summarizer import summarize_text_document

__all__ = [
    "chunk_text",
    "summarize_text_document",
]
