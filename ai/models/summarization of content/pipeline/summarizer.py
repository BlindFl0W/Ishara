"""
summarizer.py — Step 5: Summarize MSA chunks using Qwen3-4B (map-reduce strategy).

Phase A: Summarize each normalized MSA chunk individually.
Phase B: Merge all chunk summaries into one final coherent global summary.

Reuses the shared Qwen3-4B model singleton from normalizer.py.
"""

import logging
from typing import List

from config import (
    QWEN_TEMPERATURE,
    QWEN_TOP_P,
    QWEN_TOP_K,
    QWEN_PRESENCE_PENALTY,
    CHUNK_SUMMARY_MAX_TOKENS,
    GLOBAL_SUMMARY_MAX_TOKENS,
)

logger = logging.getLogger(__name__)

# ─────────────────────────────────────────────────────────────────────────────
#  Prompt templates
# ─────────────────────────────────────────────────────────────────────────────

_SUMMARIZE_SYSTEM = (
    "أنت مساعد متخصص في تلخيص النصوص العربية. "
    "مهمتك استخلاص النقاط الرئيسية بأسلوب واضح وموجز باللغة العربية الفصحى. "
    "لا تضف أي تعليق أو مقدمة، فقط قدّم الملخص مباشرة."
)

_CHUNK_SUMMARY_USER_TEMPLATE = (
    "لخّص النص التالي بإيجاز مع الحفاظ على النقاط الرئيسية:\n\n"
    "{msa_text}\n\n"
    "الملخص:"
)

_GLOBAL_SUMMARY_USER_TEMPLATE = (
    "فيما يلي ملخصات لأجزاء متعددة من مقطع فيديو واحد.\n"
    "قم بدمجها في ملخص واحد متكامل ومتسق:\n\n"
    "{chunk_summaries_joined}\n\n"
    "الملخص النهائي:"
)


def _build_prompt(system: str, user: str) -> str:
    """
    Build a Qwen3 chat prompt with /no_think to skip chain-of-thought.
    """
    return (
        "<|im_start|>system\n"
        f"{system}<|im_end|>\n"
        "<|im_start|>user\n"
        f"{user} /no_think<|im_end|>\n"
        "<|im_start|>assistant\n"
        "<think>\n\n</think>\n\n"
    )


def _call_llm(prompt: str, max_tokens: int) -> str:
    """
    Call the shared Qwen3-4B model with the given prompt.
    Imports get_llm from normalizer to reuse the singleton.
    """
    from pipeline.normalizer import get_llm  # noqa: PLC0415

    llm = get_llm()
    output = llm(
        prompt,
        max_tokens=max_tokens,
        temperature=QWEN_TEMPERATURE,
        top_p=QWEN_TOP_P,
        top_k=QWEN_TOP_K,
        presence_penalty=QWEN_PRESENCE_PENALTY,
        stop=["<|im_end|>", "<|im_start|>"],
        echo=False,
    )
    return output["choices"][0]["text"].strip()


# ─────────────────────────────────────────────────────────────────────────────
#  Phase A — Per-chunk summarization
# ─────────────────────────────────────────────────────────────────────────────

def summarize_chunk(msa_text: str) -> str:
    """
    Generate a concise summary for a single MSA-normalized chunk.

    Args:
        msa_text: Normalized Modern Standard Arabic text.

    Returns:
        A short Arabic summary string.
    """
    if not msa_text or not msa_text.strip():
        return ""

    user_content = _CHUNK_SUMMARY_USER_TEMPLATE.format(msa_text=msa_text)
    prompt = _build_prompt(_SUMMARIZE_SYSTEM, user_content)

    logger.debug(f"Summarizing chunk ({len(msa_text)} chars) …")
    result = _call_llm(prompt, CHUNK_SUMMARY_MAX_TOKENS)
    logger.debug(f"Chunk summary: {result[:80]!r} …")
    return result


def summarize_all_chunks(msa_chunks: List[str]) -> List[str]:
    """
    Summarize all MSA chunks (Phase A of map-reduce).

    Args:
        msa_chunks: List of normalized MSA text strings.

    Returns:
        List of per-chunk summary strings.
    """
    logger.info(f"Phase A — Summarizing {len(msa_chunks)} chunk(s) individually …")
    summaries = []
    for i, chunk in enumerate(msa_chunks):
        logger.info(f"  Summarizing chunk {i + 1}/{len(msa_chunks)} …")
        summaries.append(summarize_chunk(chunk))
    logger.info("Phase A complete.")
    return summaries


# ─────────────────────────────────────────────────────────────────────────────
#  Phase B — Global merge summary
# ─────────────────────────────────────────────────────────────────────────────

def merge_summaries(chunk_summaries: List[str]) -> str:
    """
    Merge all per-chunk summaries into one final coherent summary (Phase B).

    Args:
        chunk_summaries: List of per-chunk summary strings.

    Returns:
        One final Arabic summary string.
    """
    if not chunk_summaries:
        return ""

    # If there's only one chunk, no merge is needed
    if len(chunk_summaries) == 1:
        logger.info("Only one chunk — skipping merge pass.")
        return chunk_summaries[0]

    logger.info(f"Phase B — Merging {len(chunk_summaries)} chunk summaries into final summary …")

    numbered_summaries = "\n\n".join(
        f"الجزء {i + 1}:\n{s}" for i, s in enumerate(chunk_summaries) if s.strip()
    )

    user_content = _GLOBAL_SUMMARY_USER_TEMPLATE.format(
        chunk_summaries_joined=numbered_summaries
    )
    prompt = _build_prompt(_SUMMARIZE_SYSTEM, user_content)

    final_summary = _call_llm(prompt, GLOBAL_SUMMARY_MAX_TOKENS)
    logger.info("Phase B complete — final summary generated.")
    return final_summary
