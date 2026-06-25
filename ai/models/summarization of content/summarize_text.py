"""
summarize_text.py — CLI entry point for CPU-optimized text summarization.

Supports:
- Direct raw text input via --text
- Text file input via --file
- Automatic download of Qwen2.5-1.5B GGUF if not present locally
- Automatic language detection and same-language summarization

Usage:
    python summarize_text.py --text "Your text here..."
    python summarize_text.py --file document.txt --output summary.txt
"""

import argparse
import logging
import os
import sys
from datetime import datetime

from config import TEXT_MODEL_PATH, OUTPUT_DIR
from pipeline import summarize_text_document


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
    # Silence third-party loggers unless verbose
    if not verbose:
        for noisy in ("huggingface_hub", "urllib3"):
            logging.getLogger(noisy).setLevel(logging.WARNING)


# ─────────────────────────────────────────────────────────────────────────────
#  Model Downloader
# ─────────────────────────────────────────────────────────────────────────────

def _ensure_model_exists() -> None:
    """
    Check if the Qwen2.5-1.5B GGUF model exists locally.
    If not, download it using a robust, resumable requests-based downloader
    that retries on network failures and shows progress.
    """
    if os.path.isfile(TEXT_MODEL_PATH):
        return

    import time
    import requests

    logger = logging.getLogger(__name__)
    models_dir = os.path.dirname(TEXT_MODEL_PATH)
    os.makedirs(models_dir, exist_ok=True)

    url = (
        "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/"
        "qwen2.5-1.5b-instruct-q4_k_m.gguf"
    )

    logger.info("=" * 70)
    logger.info("  Qwen2.5-1.5B GGUF model not found locally.")
    logger.info("  Downloading (~1.2 GB). This runs once and is cached locally.")
    logger.info(f"  Destination: {TEXT_MODEL_PATH}")
    logger.info("=" * 70)

    attempt = 0
    while True:
        attempt += 1
        downloaded_so_far = os.path.getsize(TEXT_MODEL_PATH) if os.path.exists(TEXT_MODEL_PATH) else 0
        headers = {"Range": f"bytes={downloaded_so_far}-"} if downloaded_so_far > 0 else {}

        try:
            logger.info(f"[Attempt {attempt}] Resuming from {downloaded_so_far / 1024**2:.1f} MB ...")
            resp = requests.get(url, headers=headers, stream=True, timeout=60)

            if resp.status_code not in (200, 206):
                logger.error(f"HTTP {resp.status_code} — cannot download model. Aborting.")
                sys.exit(1)

            content_length = resp.headers.get("Content-Length", 0)
            total = downloaded_so_far + int(content_length) if content_length else 0
            mode = "ab" if downloaded_so_far > 0 else "wb"

            with open(TEXT_MODEL_PATH, mode) as f:
                for chunk in resp.iter_content(chunk_size=1024 * 1024):  # 1 MB chunks
                    if chunk:
                        f.write(chunk)
                        downloaded_so_far += len(chunk)
                        pct = downloaded_so_far / total * 100 if total else 0
                        print(
                            f"\r  {downloaded_so_far/1024**3:.3f} / {total/1024**3:.3f} GB  ({pct:.1f}%)",
                            end="",
                            flush=True,
                        )

            print()  # newline after progress bar
            logger.info("✓ Model downloaded successfully!")
            break

        except KeyboardInterrupt:
            logger.warning("\nDownload interrupted by user.")
            sys.exit(1)
        except Exception as e:
            logger.warning(f"\nNetwork error: {type(e).__name__}: {e}")
            if attempt >= 5:
                logger.error("Failed after 5 attempts. Please check your internet connection.")
                logger.error(f"You can also download manually from:\n  {url}")
                logger.error(f"And place the file at: {TEXT_MODEL_PATH}")
                sys.exit(1)
            logger.info("  Retrying in 5 seconds ...")
            time.sleep(5)


# ─────────────────────────────────────────────────────────────────────────────
#  CLI Entry Point
# ─────────────────────────────────────────────────────────────────────────────

def main() -> None:
    parser = argparse.ArgumentParser(
        description="CPU-Optimized Multilingual Text Summarization Pipeline.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "Examples:\n"
            "  python summarize_text.py --text \"هذا نص طويل للتلخيص...\"\n"
            "  python summarize_text.py --file article.txt --output summary.txt\n"
        ),
    )
    
    # Mutually exclusive group: either --text or --file must be provided
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument(
        "--text",
        help="Raw text string to summarize.",
    )
    group.add_argument(
        "--file",
        metavar="PATH",
        help="Path to a text file (.txt) containing the document to summarize.",
    )
    
    parser.add_argument(
        "--output",
        metavar="PATH",
        default=None,
        help="Path to the output results file. Defaults to output/text_summary_<timestamp>.txt",
    )
    parser.add_argument(
        "--verbose",
        action="store_true",
        help="Enable verbose/debug logging.",
    )

    args = parser.parse_args()

    _setup_logging(args.verbose)
    logger = logging.getLogger(__name__)

    # Ensure model is present
    _ensure_model_exists()

    # Read input text
    if args.file:
        file_path = os.path.abspath(args.file)
        if not os.path.isfile(file_path):
            logger.error(f"File not found: {file_path}")
            sys.exit(1)
        try:
            with open(file_path, "r", encoding="utf-8") as f:
                input_text = f.read()
        except Exception as e:
            logger.error(f"Failed to read file {file_path}: {e}")
            sys.exit(1)
        logger.info(f"Loaded text from file: {file_path} ({len(input_text)} characters)")
    else:
        input_text = args.text
        logger.info(f"Loaded raw text from CLI input ({len(input_text)} characters)")

    if not input_text.strip():
        logger.error("Input text is empty.")
        sys.exit(1)

    # Run the summarization pipeline
    try:
        start_time = datetime.now()
        summary = summarize_text_document(input_text)
        duration = (datetime.now() - start_time).total_seconds()
        
        if not summary:
            logger.error("Failed to generate summary.")
            sys.exit(1)
            
        logger.info(f"Summarization completed in {duration:.2f} seconds.")
    except Exception as e:
        logger.exception(f"Pipeline execution failed: {e}")
        sys.exit(1)

    # Determine output path
    if args.output:
        output_file = args.output
    else:
        os.makedirs(OUTPUT_DIR, exist_ok=True)
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        output_file = os.path.join(OUTPUT_DIR, f"text_summary_{timestamp}.txt")

    # Save results
    try:
        with open(output_file, "w", encoding="utf-8") as f:
            f.write(summary)
        logger.info(f"Summary successfully saved to: {output_file}")
    except Exception as e:
        logger.error(f"Failed to save summary to {output_file}: {e}")

    # Output to console
    print("\n" + "=" * 70)
    print("  GENERATE SUMMARY PREVIEW")
    print("=" * 70)
    print(summary)
    print("=" * 70 + "\n")


if __name__ == "__main__":
    main()
