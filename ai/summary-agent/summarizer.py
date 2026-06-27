"""Turns an assembled meeting transcript into a summary.

Two backends, selected by ``SUMMARY_BACKEND`` (mirrors the caption-agent's ``ASR_BACKEND``):

* ``mock`` (default) — a deterministic placeholder, so the whole feature is demoable with no
  model download or heavy deps.
* ``model`` — converts every segment to the host-chosen target language according to its own
  source language, then runs the existing Qwen map-reduce pipeline
  (``ai/models/summarization of content``).
"""

import logging
import re
import sys

from settings import Config

logger = logging.getLogger("summary-agent.summarizer")

_ARABIC_RE = re.compile(r"[؀-ۿ]")

# Per-language conversion prompts (model mode only).
_NORMALIZE_EGY_TO_MSA = (
    "حوّل النص التالي من اللهجة المصرية العامية إلى اللغة العربية الفصحى الحديثة دون حذف أي "
    "معلومة. أعد النص المحوّل فقط دون أي تعليق."
)
_TRANSLATE_TO_AR = (
    "ترجم النص التالي إلى اللغة العربية الفصحى الحديثة. أعد الترجمة فقط دون أي تعليق."
)
_TRANSLATE_TO_EN = (
    "Translate the following text into clear English. Return only the translation, with no "
    "extra commentary."
)


def summarize(segments: list[dict], target_language: str, config: Config) -> tuple[str, str]:
    """Return ``(summary_text, model_name)``. Raises on hard failure (worker reports FAILED)."""
    if config.summary_backend == "mock":
        return _mock_summary(segments, target_language), "mock"
    return _model_summary(segments, target_language, config)


# ── helpers ─────────────────────────────────────────────────────────────────────

def _fmt_time(seconds) -> str:
    s = int(seconds or 0)
    return f"{s // 60:02d}:{s % 60:02d}"


def _mock_summary(segments: list[dict], target_language: str) -> str:
    speakers: list[str] = []
    for seg in segments:
        name = seg.get("speakerName") or "Unknown"
        if name not in speakers:
            speakers.append(name)
    n = len(segments)
    if target_language == "EN":
        return "\n".join([
            "[MOCK SUMMARY]",
            "This is a placeholder summary generated without the real model.",
            f"The meeting had {n} transcript line(s) from: "
            f"{', '.join(speakers) if speakers else 'no participants'}.",
            "Set SUMMARY_BACKEND=model to produce a real summary.",
        ])
    return "\n".join([
        "[ملخص تجريبي]",
        "هذا ملخص مؤقت تم إنشاؤه بدون النموذج الحقيقي.",
        f"تضمّن الاجتماع {n} سطرًا من: "
        f"{('، '.join(speakers)) if speakers else 'لا أحد'}.",
        "اضبط SUMMARY_BACKEND=model للحصول على ملخص حقيقي.",
    ])


def _model_summary(segments: list[dict], target_language: str, config: Config) -> tuple[str, str]:
    if config.summarization_dir not in sys.path:
        sys.path.insert(0, config.summarization_dir)

    # Auto-download the model if missing, then import the pipeline (its own `config` module is now
    # importable because the worker's config is named `settings`).
    import summarize_text as cli  # noqa: PLC0415
    cli._ensure_model_exists()
    from pipeline import summarize_text_document  # noqa: PLC0415
    from pipeline.text_summarizer import get_text_llm  # noqa: PLC0415

    lines: list[str] = []
    for seg in sorted(segments, key=lambda x: x.get("offsetSeconds", 0)):
        text = (seg.get("text") or "").strip()
        if not text:
            continue
        converted = _convert_segment(
            text, seg.get("source"), seg.get("languageCode"), target_language, get_text_llm
        )
        speaker = seg.get("speakerName") or "Unknown"
        lines.append(f"[{_fmt_time(seg.get('offsetSeconds'))}] {speaker}: {converted}")

    transcript = "\n".join(lines)
    if not transcript.strip():
        raise RuntimeError("Transcript was empty after conversion")

    summary = summarize_text_document(transcript)
    if not summary or not summary.strip():
        raise RuntimeError("Model returned an empty summary")
    return summary, "Qwen2.5-1.5B"


def _convert_segment(text, source, language_code, target, get_llm) -> str:
    """Convert one line to the target language based on its source language. No-op when already there."""
    has_arabic = bool(_ARABIC_RE.search(text))
    lc = (language_code or "").upper()

    if target == "AR":
        if source == "SLR":
            return text  # sign output is already MSA Arabic
        if lc == "EGY" or (has_arabic and source == "ASR"):
            return _llm(get_llm, _NORMALIZE_EGY_TO_MSA, text)
        if not has_arabic:
            return _llm(get_llm, _TRANSLATE_TO_AR, text)
        return text

    # target == "EN"
    if not has_arabic:
        return text
    return _llm(get_llm, _TRANSLATE_TO_EN, text)


def _llm(get_llm, system_prompt: str, text: str) -> str:
    llm = get_llm()
    prompt = (
        "<|im_start|>system\n" + system_prompt + "<|im_end|>\n"
        "<|im_start|>user\n" + text + "<|im_end|>\n"
        "<|im_start|>assistant\n"
    )
    try:
        out = llm(
            prompt,
            max_tokens=512,
            temperature=0.0,
            stop=["<|im_end|>", "<|im_start|>"],
            echo=False,
        )
        return out["choices"][0]["text"].strip() or text
    except Exception:  # noqa: BLE001 — fall back to the original text on any conversion error
        logger.exception("segment conversion failed; using original text")
        return text
