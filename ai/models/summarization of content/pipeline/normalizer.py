"""
normalizer.py — Step 4: Convert Egyptian Arabic dialect text → Modern Standard Arabic (MSA).

Uses Qwen3-4B Q6_K (GGUF) via llama-cpp-python in non-thinking mode (/no_think).
The Qwen3 model is shared with summarizer.py via a module-level singleton.
"""

import logging
from typing import List

from config import (
    QWEN_MODEL_PATH,
    QWEN_CONTEXT_SIZE,
    QWEN_GPU_LAYERS,
    QWEN_TEMPERATURE,
    QWEN_TOP_P,
    QWEN_TOP_K,
    QWEN_PRESENCE_PENALTY,
    NORMALIZE_MAX_TOKENS,
)

logger = logging.getLogger(__name__)

# ─────────────────────────────────────────────────────────────────────────────
#  Shared Qwen3-4B model singleton
#  Both normalizer.py and summarizer.py import this, so the model is loaded once.
# ─────────────────────────────────────────────────────────────────────────────

_llm = None


def get_llm():
    """
    Return the cached Llama instance, loading it on first call.
    Import this function from summarizer.py to share the same model object.
    """
    global _llm
    if _llm is None:
        import os  # noqa: PLC0415
        if not os.path.isfile(QWEN_MODEL_PATH):
            raise FileNotFoundError(
                f"Qwen3 GGUF model not found at: {QWEN_MODEL_PATH}\n"
                "Please download Qwen3-4B-Q6_K.gguf from "
                "https://huggingface.co/Qwen/Qwen3-4B-GGUF and place it in the models/ folder."
            )

        from llama_cpp import Llama  # noqa: PLC0415

        logger.info(f"Loading Qwen3-4B GGUF model: {QWEN_MODEL_PATH}")
        _llm = Llama(
            model_path=QWEN_MODEL_PATH,
            n_ctx=QWEN_CONTEXT_SIZE,
            n_gpu_layers=QWEN_GPU_LAYERS,
            verbose=False,
        )
        logger.info("Qwen3-4B loaded successfully.")
    return _llm


# ─────────────────────────────────────────────────────────────────────────────
#  Normalization
# ─────────────────────────────────────────────────────────────────────────────

_NORMALIZE_SYSTEM = (
    "أنت مساعد متخصص في اللغة العربية. "
    "مهمتك تحويل النصوص من اللهجة المصرية العامية إلى اللغة العربية الفصحى الحديثة (MSA). "
    "حافظ على المعنى الكامل ولا تحذف أي معلومة. "
    "لا تضف أي تعليق أو شرح، فقط أعط النص المحوّل مباشرة."
)

_NORMALIZE_USER_TEMPLATE = (
    "قم بتحويل النص التالي من اللهجة المصرية العامية إلى اللغة العربية الفصحى:\n\n"
    "{dialect_text}\n\n"
    "النص بالفصحى:"
)


def _build_normalize_prompt(dialect_text: str) -> str:
    """
    Build the Qwen3 chat prompt for dialect → MSA normalization.
    Appends /no_think to skip chain-of-thought reasoning for speed.
    """
    # Qwen3 chat template (manual construction for llama-cpp-python)
    # System message + user message with /no_think suffix
    user_content = _NORMALIZE_USER_TEMPLATE.format(dialect_text=dialect_text)
    prompt = (
        "<|im_start|>system\n"
        f"{_NORMALIZE_SYSTEM}<|im_end|>\n"
        "<|im_start|>user\n"
        f"{user_content} /no_think<|im_end|>\n"
        "<|im_start|>assistant\n"
        "<think>\n\n</think>\n\n"
    )
    return prompt


def normalize_chunk(dialect_text: str) -> str:
    """
    Normalize a single Egyptian Arabic text chunk to MSA.

    Args:
        dialect_text: Raw transcription text in Egyptian Arabic dialect.

    Returns:
        Normalized text in Modern Standard Arabic.
    """
    if not dialect_text or not dialect_text.strip():
        logger.warning("normalize_chunk received empty text; returning empty string.")
        return ""

    llm = get_llm()
    prompt = _build_normalize_prompt(dialect_text)

    logger.debug(f"Normalizing chunk ({len(dialect_text)} chars) …")

    output = llm(
        prompt,
        max_tokens=NORMALIZE_MAX_TOKENS,
        temperature=QWEN_TEMPERATURE,
        top_p=QWEN_TOP_P,
        top_k=QWEN_TOP_K,
        presence_penalty=QWEN_PRESENCE_PENALTY,
        stop=["<|im_end|>", "<|im_start|>"],
        echo=False,
    )

    normalized = output["choices"][0]["text"].strip()
    logger.debug(f"Normalization result ({len(normalized)} chars): {normalized[:80]!r} …")
    return normalized


def normalize_all_chunks(dialect_chunks: List[str]) -> List[str]:
    """
    Normalize all dialect chunks to MSA.

    Args:
        dialect_chunks: List of Egyptian Arabic transcription strings.

    Returns:
        List of MSA strings in the same order.
    """
    logger.info(f"Normalizing {len(dialect_chunks)} chunk(s) dialect → MSA …")
    msa_chunks = []
    for i, chunk in enumerate(dialect_chunks):
        logger.info(f"  Normalizing chunk {i + 1}/{len(dialect_chunks)} …")
        msa_chunks.append(normalize_chunk(chunk))
    logger.info("Normalization complete.")
    return msa_chunks
