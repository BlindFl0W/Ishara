"""
pipeline/text_summarizer.py — CPU-optimized text summarization engine.

Loads Qwen2.5-1.5B GGUF with physical thread binding, Flash Attention, and prompt caching.
Automatically detects input language (Arabic/English/etc.) and summarizes in the same language.
Uses a Map-Reduce strategy for long documents.
"""

import os
import re
import logging
from typing import List

from config import (
    TEXT_MODEL_PATH,
    TEXT_CONTEXT_SIZE,
    CPU_THREADS,
    CPU_BATCH_SIZE,
    LLM_TEMPERATURE,
    LLM_TOP_P,
    LLM_TOP_K,
    CHUNK_SUMMARY_MAX_TOKENS,
    GLOBAL_SUMMARY_MAX_TOKENS,
)
from pipeline.text_chunker import chunk_text

logger = logging.getLogger(__name__)

# Module-level singleton for the text LLM
_text_llm = None


def get_text_llm():
    """
    Return the cached Llama instance for text processing, loading it on first call.
    Uses CPU-optimized settings (physical threads, optimized batch size, Flash Attention).
    """
    global _text_llm
    if _text_llm is None:
        if not os.path.isfile(TEXT_MODEL_PATH):
            raise FileNotFoundError(
                f"Qwen2.5-1.5B model not found at: {TEXT_MODEL_PATH}\n"
                "Please download Qwen2.5-1.5B-Instruct-Q4_K_M.gguf and place it in the models/ folder."
            )

        from llama_cpp import Llama  # noqa: PLC0415

        logger.info(f"Loading CPU-optimized text LLM: {TEXT_MODEL_PATH}")
        logger.info(f"Configuring CPU Threads: {CPU_THREADS} (Physical Cores)")
        logger.info(f"Configuring Batch Size: {CPU_BATCH_SIZE}")

        # Try to load with Flash Attention (supported in modern llama-cpp-python)
        try:
            _text_llm = Llama(
                model_path=TEXT_MODEL_PATH,
                n_ctx=TEXT_CONTEXT_SIZE,
                n_gpu_layers=0,  # Force CPU execution
                n_threads=CPU_THREADS,
                n_batch=CPU_BATCH_SIZE,
                flash_attn=True,
                verbose=False,
            )
            logger.info("Llama model loaded with Flash Attention enabled.")
        except TypeError:
            # Fallback if flash_attn is not supported as a parameter in this version
            logger.warning("Flash Attention not supported by llama-cpp-python wrapper. Loading without it.")
            _text_llm = Llama(
                model_path=TEXT_MODEL_PATH,
                n_ctx=TEXT_CONTEXT_SIZE,
                n_gpu_layers=0,
                n_threads=CPU_THREADS,
                n_batch=CPU_BATCH_SIZE,
                verbose=False,
            )
        
        logger.info("Text LLM loaded successfully.")
    return _text_llm


def _call_text_llm(prompt: str, max_tokens: int = 1024) -> str:
    """Helper to call the text LLM."""
    llm = get_text_llm()
    output = llm(
        prompt,
        max_tokens=max_tokens,
        temperature=LLM_TEMPERATURE,
        top_p=LLM_TOP_P,
        top_k=LLM_TOP_K,
        stop=["<|im_end|>", "<|im_start|>"],
        echo=False,
        frequency_penalty=1.3, 
        presence_penalty=1.2,  
    )

    return output["choices"][0]["text"].strip()


def detect_language(text: str) -> str:
    """
    Detect the language of the input text.
    Uses a fast regex check for Arabic (100% offline, zero-latency),
    and falls back to a quick LLM check for other languages.
    """
    # 1. Quick regex check for Arabic (Unicode block for Arabic characters)
    if re.search(r'[\u0600-\u06FF]', text):
        logger.info("Language detected via regex: Arabic")
        return "Arabic"

    # 2. LLM fallback for other languages (using first 100 words)
    logger.info("No Arabic characters found. Running fast LLM language detection...")
    snippet = " ".join(text.split()[:100])
    
    prompt = (
        "<|im_start|>system\n"
        "You are a language detection helper. Respond with ONLY the name of the language "
        "of the input text (e.g., 'English', 'Spanish', 'French', 'German'). Do not write anything else.<|im_end|>\n"
        "<|im_start|>user\n"
        f"Identify the language of this text:\n\n{snippet}<|im_end|>\n"
        "<|im_start|>assistant\n"
    )
    
    try:
        lang = _call_text_llm(prompt, max_tokens=10)
        # Clean up any non-alphabetic characters
        lang = re.sub(r'[^\w\s]', '', lang).strip()
        logger.info(f"Language detected via LLM: {lang}")
        return lang if lang else "English"
    except Exception as e:
        logger.warning(f"Language detection failed ({e}). Defaulting to English.")
        return "English"


def _get_prompts_for_language(lang: str) -> tuple:
    """
    Get the system and user prompts for chunk and global summarization
    tailored to the detected language.
    """
    if lang.lower() == "arabic":
        # Arabic prompts
        chunk_system = (
            "أنت مساعد ذكي متخصص في تلخيص تفريغ الاجتماعات والمناقشات بدقة عالية. "
            "مهمتك هي قراءة النص واستخراج النقاط التالية بأسلوب موجز ومباشر:"
            "1. المواضيع والمسائل الرئيسية التي تم مناقشتها.\n"
            "2. القرارات والحلول التي تم الاتفاق عليها.\n"
            "3. المواعيد النهائية، التواريخ، والخطوات القادمة المذكورة.\n\n"
            "شروط صارمة:\n"
            "- (Bulleted list) اكتب الملخص مباشرة في نقاط باللغة العربية الفصحى علي شكل\n"
            "- حافظ على الأسماء، الأرقام، والتواريخ، والمصطلحات الأساسية والخطط المستقبلية كما وردت في النص دون تغيير."
            )
        chunk_user = (
            " لخّص النص التالي مع الحفاظ على النقاط الرئيسية والحفاظ علي جميع المعلومات المهمة:\n\n"
            "{text}\n\n"
            "الملخص:"
        )
        global_system = (
            "أنت مساعد متخصص في تلخيص النصوص العربية. "

            "ادمج الأفكار المتشابهة؛ إذا تكرر قرار أو موضوع في الأجزاء، صغْه في نقطة واحدة غنية بالتفاصيل."

            "مهمتك دمج ملخصات متعددة في ملخص واحد متكامل ومتسق باللغة العربية الفصحى. "

            "لا تضف أي تعليق أو مقدمة، فقط قدّم الملخص النهائي مباشرة."
        )
        global_user = (
            "فيما يلي ملخصات لأجزاء متعددة من نص واحد.\n"
            "قم بدمجها في ملخص واحد متكامل ومتسق باللغة العربية الفصحى:\n\n"
            "{summaries}\n\n"
            "الملخص النهائي:"
        )
    else:
        # English / Generic prompts parameterized by the language name
        chunk_system = (
            "You are a professional assistant specializing in text summarization. "
            "Your task is to extract the main points in a clear and concise manner. "
            f"You MUST write the summary in the same language as the input text ({lang}). "
            "Do not add any commentary or introduction, just provide the summary directly."
        )
        chunk_user = (
            f"Summarize the following text concisely while preserving the key points. "
            f"Write the summary in {lang}:\n\n"
            "{text}\n\n"
            "Summary:"
        )
        global_system = (
            "You are a professional assistant specializing in text summarization. "
            "Your task is to merge multiple partial summaries into a single, cohesive, "
            f"and consistent global summary. You MUST write the final summary in {lang}. "
            "Do not add any commentary or introduction, just provide the summary directly."
        )
        global_user = (
            f"Below are summaries of different parts of a single document. "
            f"Merge them into a single integrated and coherent summary in {lang}:\n\n"
            "{summaries}\n\n"
            "Final Summary:"
        )

    return chunk_system, chunk_user, global_system, global_user


def _build_prompt(system: str, user: str) -> str:
    """Build the ChatML prompt for Qwen2.5."""
    return (
        "<|im_start|>system\n"
        f"{system}<|im_end|>\n"
        "<|im_start|>user\n"
        f"{user}<|im_end|>\n"
        "<|im_start|>assistant\n"
    )


def summarize_text_document(text: str) -> str:
    """
    Orchestrate the entire CPU-optimized text summarization pipeline.
    
    1. Detect language.
    2. Chunk text using the paragraph/sentence-aware chunker.
    3. Phase A (Map): Summarize chunks individually in parallel/sequence.
    4. Phase B (Reduce): Merge summaries if there is more than 1 chunk.
    """
    if not text or not text.strip():
        logger.warning("Empty text received for summarization.")
        return ""

    # Step 1: Detect language
    lang = detect_language(text)
    chunk_system, chunk_user, global_system, global_user = _get_prompts_for_language(lang)

    # Step 2: Chunk the text
    chunks = chunk_text(text)
    if not chunks:
        return ""

    # Step 3: Phase A (Map) - Summarize each chunk
    logger.info(f"Phase A: Summarizing {len(chunks)} text chunk(s) ...")
    chunk_summaries: List[str] = []
    
    for i, chunk in enumerate(chunks):
        logger.info(f"  Processing chunk {i + 1}/{len(chunks)} ...")
        user_content = chunk_user.format(text=chunk)
        prompt = _build_prompt(chunk_system, user_content)
        
        summary = _call_text_llm(prompt, max_tokens=CHUNK_SUMMARY_MAX_TOKENS)
        if summary:
            chunk_summaries.append(summary)
            logger.debug(f"  Chunk {i + 1} Summary: {summary[:100]}...")

    if not chunk_summaries:
        logger.error("Failed to generate any chunk summaries.")
        return ""

    # Step 4: Phase B (Reduce) - Merge summaries if needed
    if len(chunk_summaries) == 1:
        logger.info("Single chunk document. Skipping Phase B (Reduce) merge pass.")
        return chunk_summaries[0]

    logger.info(f"Phase B: Merging {len(chunk_summaries)} chunk summaries into final global summary ...")
    
    # Format the chunk summaries into a list for the merge prompt
    # numbered_summaries = "\n\n".join(
    #     f"Part {i + 1}:\n{s}" for i, s in enumerate(chunk_summaries) if s.strip()
    # )

    numbered_summaries = "\n".join(chunk_summaries)
    
    user_content = global_user.format(summaries=numbered_summaries)
    prompt = _build_prompt(global_system, user_content)
    
    final_summary = _call_text_llm(prompt, max_tokens=GLOBAL_SUMMARY_MAX_TOKENS)
    logger.info("Summarization complete.")
    
    return final_summary
