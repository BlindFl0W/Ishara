"""
main.py — CLI entry point for the Arabic Video Transcription, Normalization & Summarization pipeline.

Usage:
    python main.py --video path/to/video.mp4
    python main.py --video path/to/video.mp4 --output my_results.txt
    python main.py --video path/to/video.mp4 --transcribe-only
    python main.py --video path/to/video.mp4 --verbose
"""

import argparse
import json
import logging
import os
import shutil
import sys
from datetime import datetime

from config import TEMP_AUDIO_DIR, OUTPUT_DIR
from pipeline import (
    extract_audio,
    split_audio_by_vad,
    transcribe_chunks,
    normalize_all_chunks,
    summarize_all_chunks,
    merge_summaries,
)


# ─────────────────────────────────────────────────────────────────────────────
#  Logging setup
# ─────────────────────────────────────────────────────────────────────────────

def _setup_logging(verbose: bool) -> None:
    level = logging.DEBUG if verbose else logging.INFO
    logging.basicConfig(
        level=level,
        format="%(asctime)s  %(levelname)-8s  %(name)s — %(message)s",
        datefmt="%H:%M:%S",
    )
    # Silence overly chatty third-party loggers unless in verbose mode
    if not verbose:
        for noisy in ("nemo_logger", "pytorch_lightning", "nemo", "urllib3"):
            logging.getLogger(noisy).setLevel(logging.WARNING)


# ─────────────────────────────────────────────────────────────────────────────
#  Output formatting
# ─────────────────────────────────────────────────────────────────────────────

def _build_output(
    video_path: str,
    dialect_chunks: list,
    msa_chunks: list,
    chunk_summaries: list,
    final_summary: str,
) -> str:
    """Format the results into a readable, section-separated text report."""
    sep = "=" * 70
    thin = "-" * 70
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    lines = [
        sep,
        "  Arabic Video Summarization — Results",
        sep,
        f"  Video   : {video_path}",
        f"  Date    : {now}",
        f"  Chunks  : {len(dialect_chunks)}",
        sep,
        "",
        "━" * 70,
        "  SECTION 1 — Egyptian Dialect Transcript (Raw ASR Output)",
        "━" * 70,
    ]

    for i, text in enumerate(dialect_chunks):
        lines.append(f"\n[Chunk {i + 1}/{len(dialect_chunks)}]")
        lines.append(text or "(empty)")

    lines += [
        "",
        "━" * 70,
        "  SECTION 2 — Modern Standard Arabic (Normalized)",
        "━" * 70,
    ]

    for i, text in enumerate(msa_chunks):
        lines.append(f"\n[Chunk {i + 1}/{len(msa_chunks)}]")
        lines.append(text or "(empty)")

    lines += [
        "",
        "━" * 70,
        "  SECTION 3 — Chunk-Level Summaries",
        "━" * 70,
    ]

    for i, text in enumerate(chunk_summaries):
        lines.append(f"\n[Chunk {i + 1}/{len(chunk_summaries)}]")
        lines.append(text or "(empty)")

    lines += [
        "",
        "━" * 70,
        "  SECTION 4 — FINAL GLOBAL SUMMARY",
        "━" * 70,
        "",
        final_summary or "(No summary generated)",
        "",
        sep,
    ]

    return "\n".join(lines)


# ─────────────────────────────────────────────────────────────────────────────
#  Main pipeline
# ─────────────────────────────────────────────────────────────────────────────

def run_pipeline(video_path: str, output_file: str, transcribe_only: bool = False) -> None:
    logger = logging.getLogger(__name__)
    log = logger.info

    log("━" * 50)
    log("  Arabic Video Summarization Pipeline")
    log("━" * 50)

    # ── Step 1: Extract audio ──────────────────────────────────────────────
    log("\n[Step 1/5] Extracting audio from video …")
    audio_path = extract_audio(video_path)
    log(f"  ✓ Audio saved to: {audio_path}")

    # ── Step 2: VAD chunking ───────────────────────────────────────────────
    log("\n[Step 2/5] Splitting audio using Voice Activity Detection (Silero VAD) …")
    chunk_paths = split_audio_by_vad(audio_path)
    log(f"  ✓ {len(chunk_paths)} chunk(s) created.")

    # ── Step 3: ASR transcription ──────────────────────────────────────────
    log("\n[Step 3/5] Transcribing chunks with EgypTalk ASR …")
    dialect_chunks = transcribe_chunks(chunk_paths)
    log(f"  ✓ Transcription complete ({len(dialect_chunks)} chunk(s)).")

    # ── Transcribe-only mode: save JSON and exit early ─────────────────────
    if transcribe_only:
        os.makedirs(OUTPUT_DIR, exist_ok=True)
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        json_path = os.path.join(OUTPUT_DIR, f"transcription_{timestamp}.json")
        payload = {
            "video": video_path,
            "created_at": timestamp,
            "chunks": dialect_chunks,
        }
        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
        log(f"\n{'━' * 50}")
        log(f"  [transcribe-only] Transcription saved to: {json_path}")
        log(f"  Upload this JSON to Google Colab for normalization & summarization.")
        log(f"{'━' * 50}\n")
        return

    # ── Step 4: Normalization ──────────────────────────────────────────────
    log("\n[Step 4/5] Normalizing dialect → Modern Standard Arabic (Qwen3-4B) …")
    msa_chunks = normalize_all_chunks(dialect_chunks)
    log(f"  ✓ Normalization complete ({len(msa_chunks)} chunk(s)).")

    # ── Step 5: Summarization ──────────────────────────────────────────────
    log("\n[Step 5/5] Summarizing (map-reduce via Qwen3-4B) …")
    chunk_summaries = summarize_all_chunks(msa_chunks)
    final_summary = merge_summaries(chunk_summaries)
    log(f"  ✓ Summarization complete.")

    # ── Save output ────────────────────────────────────────────────────────
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    report = _build_output(video_path, dialect_chunks, msa_chunks, chunk_summaries, final_summary)

    with open(output_file, "w", encoding="utf-8") as f:
        f.write(report)

    log(f"\n{'━' * 50}")
    log(f"  Results saved to: {output_file}")
    log(f"{'━' * 50}\n")

    # Print the final summary to stdout as a quick preview
    print("\n" + "=" * 70)
    print("  FINAL SUMMARY")
    print("=" * 70)
    print(final_summary)
    print("=" * 70 + "\n")


def _cleanup_temp() -> None:
    """Remove the temp_audio directory after processing."""
    if os.path.isdir(TEMP_AUDIO_DIR):
        shutil.rmtree(TEMP_AUDIO_DIR)
        logging.getLogger(__name__).info(f"Cleaned up temp directory: {TEMP_AUDIO_DIR}")


# ─────────────────────────────────────────────────────────────────────────────
#  CLI
# ─────────────────────────────────────────────────────────────────────────────

def main() -> None:
    parser = argparse.ArgumentParser(
        description="Transcribe, normalize, and summarize Egyptian Arabic videos locally.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "Examples:\n"
            "  python main.py --video lecture.mp4\n"
            "  python main.py --video interview.mp4 --output interview_summary.txt --verbose\n"
        ),
    )
    parser.add_argument(
        "--video",
        required=True,
        metavar="PATH",
        help="Path to the input video file (any format supported by ffmpeg).",
    )
    parser.add_argument(
        "--output",
        metavar="PATH",
        default=None,
        help="Path to the output results file. Defaults to output/results_<timestamp>.txt",
    )
    parser.add_argument(
        "--keep-temp",
        action="store_true",
        help="Keep the temp_audio directory after processing (useful for debugging).",
    )
    parser.add_argument(
        "--transcribe-only",
        action="store_true",
        help="Run only Steps 1-3 (audio extraction, VAD, ASR) and save transcription to a JSON file. Use this to offload normalization/summarization to Google Colab.",
    )
    parser.add_argument(
        "--verbose",
        action="store_true",
        help="Enable verbose/debug logging.",
    )

    args = parser.parse_args()

    _setup_logging(args.verbose)
    logger = logging.getLogger(__name__)

    # Resolve output path
    if args.output:
        output_file = args.output
    else:
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        output_file = os.path.join(OUTPUT_DIR, f"results_{timestamp}.txt")

    # Validate input
    video_path = os.path.abspath(args.video)
    if not os.path.isfile(video_path):
        logger.error(f"Video file not found: {video_path}")
        sys.exit(1)

    try:
        run_pipeline(video_path, output_file, transcribe_only=args.transcribe_only)
    except Exception as exc:
        logger.exception(f"Pipeline failed: {exc}")
        sys.exit(1)
    finally:
        if not args.keep_temp:
            _cleanup_temp()


if __name__ == "__main__":
    main()
