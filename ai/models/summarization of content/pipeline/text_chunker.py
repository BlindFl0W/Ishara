"""
pipeline/text_chunker.py — Smart paragraph- and sentence-aware text chunker.

Splits long text documents into overlapping segments, ensuring that boundaries
such as paragraphs and sentences are respected.
"""

import re
import logging
from typing import List

from config import TEXT_CHUNK_SIZE_WORDS, TEXT_CHUNK_OVERLAP_WORDS

logger = logging.getLogger(__name__)


def split_text_into_sentences(text: str) -> List[str]:
    """
    Split a text paragraph into sentences using English and Arabic punctuation.
    """
    # Regex to split on '.', '!', '?', or Arabic '؟' followed by whitespace or end of string
    sentence_endings = re.compile(r'(?<=[.!?؟])\s+')
    sentences = sentence_endings.split(text)
    return [s.strip() for s in sentences if s.strip()]


def chunk_text(
    text: str,
    chunk_size: int = TEXT_CHUNK_SIZE_WORDS,
    overlap: int = TEXT_CHUNK_OVERLAP_WORDS
) -> List[str]:
    """
    Split a large body of text into smaller overlapping chunks.
    
    Tries to split at paragraph boundaries (double newlines) first.
    If a paragraph is too large, it splits it into sentences.
    If a sentence is still too large, it splits it into words.
    
    Args:
        text: The raw input text to split.
        chunk_size: Target maximum word count per chunk.
        overlap: Target word count overlap between consecutive chunks.
        
    Returns:
        A list of string chunks.
    """
    if not text or not text.strip():
        return []

    # Normalize whitespace/newlines slightly, preserving paragraphs
    # Replace multiple consecutive newlines (3 or more) with double newlines
    text = re.sub(r'\n{3,}', '\n\n', text)
    paragraphs = text.split('\n\n')

    # 1. Break down the text into small "atomic" text units (words, sentences, or paragraphs)
    # We want these units to be as large as possible (paragraphs), but if a unit exceeds chunk_size,
    # we break it down into sentences, and if a sentence exceeds chunk_size, we break it into words.
    atomic_units: List[str] = []
    
    for para in paragraphs:
        para = para.strip()
        if not para:
            continue
        
        para_word_count = len(para.split())
        if para_word_count <= chunk_size:
            atomic_units.append(para)
        else:
            # Paragraph is too big, split into sentences
            sentences = split_text_into_sentences(para)
            for sent in sentences:
                sent_word_count = len(sent.split())
                if sent_word_count <= chunk_size:
                    atomic_units.append(sent)
                else:
                    # Sentence is too big, split into words
                    words = sent.split()
                    # Recombine words into sub-sentence fragments of size chunk_size
                    current_fragment = []
                    for word in words:
                        current_fragment.append(word)
                        if len(current_fragment) >= chunk_size:
                            atomic_units.append(" ".join(current_fragment))
                            current_fragment = []
                    if current_fragment:
                        atomic_units.append(" ".join(current_fragment))

    # 2. Assemble atomic units into overlapping chunks
    chunks: List[str] = []
    current_chunk_units: List[str] = []
    current_chunk_words = 0

    for unit in atomic_units:
        unit_words = len(unit.split())
        
        # If adding this unit exceeds the chunk size, and we already have units in the current chunk
        if current_chunk_words + unit_words > chunk_size and current_chunk_units:
            # Flush the current chunk
            chunk_text_content = "\n\n".join(current_chunk_units)
            chunks.append(chunk_text_content)
            
            # Form the overlap: go backwards through current_chunk_units to gather overlap words
            overlap_units = []
            overlap_word_count = 0
            for u in reversed(current_chunk_units):
                u_words = len(u.split())
                if overlap_word_count + u_words <= overlap:
                    overlap_units.insert(0, u)
                    overlap_word_count += u_words
                else:
                    # If the single last unit itself is larger than the overlap, we still keep at least one unit
                    if not overlap_units:
                        overlap_units.append(u)
                        overlap_word_count += u_words
                    break
            
            current_chunk_units = overlap_units + [unit]
            current_chunk_words = sum(len(u.split()) for u in current_chunk_units)
        else:
            current_chunk_units.append(unit)
            current_chunk_words += unit_words

    # Flush any remaining units
    if current_chunk_units:
        chunks.append("\n\n".join(current_chunk_units))

    logger.info(f"Chunked text into {len(chunks)} segment(s) (target size: {chunk_size} words, overlap: {overlap} words)")
    return chunks
