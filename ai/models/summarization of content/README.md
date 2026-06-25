# ⚡ CPU-Optimized Multilingual Text Summarization Pipeline

A lightweight, **100% offline** Python CLI tool that takes any plain text document and produces a concise, coherent summary. It automatically detects the input language (e.g., Arabic, English) and generates the summary in that same language.

This project is fully optimized for **CPUs** (using 4-bit quantization, physical CPU thread binding, and Flash Attention fallback) and requires **no external API keys** or active internet connection during summarization.

---

## 📁 Project Structure

```text
summarization of content/
│
├── models/
│   └── qwen2.5-1.5b-instruct-q4_k_m.gguf   # ← Auto-downloaded on first run (~1.04 GB, Git-ignored)
│
├── pipeline/
│   ├── __init__.py                         # Package public API
│   ├── text_chunker.py                     # Step 1: Smart paragraph & sentence-aware chunking
│   └── text_summarizer.py                  # Step 2: CPU-optimized LLM + map-reduce engine
│
├── output/                                 # Generated summaries (Git-ignored)
│
├── Input/                                  # Folder for input documents
│   └── long_meeting_transcript_test.txt    # Sample test file
│
├── .gitignore                              # Git exclusions (ignores models/ and output/)
├── config.py                               # Configuration parameters (threads, tokens, etc.)
├── requirements.txt                        # Python dependencies
└── README.md                               # This documentation
```

---

## 🛠️ How to Set Up & Run

### 1️⃣ Prerequisites
Make sure you have Python 3.10+ installed.

### 2️⃣ Installation
Install the CPU-optimized version of `llama-cpp-python` and helper libraries:

```bash
# 1. Install llama-cpp-python (pre-built CPU wheel — no C++ compilers needed)
pip install llama-cpp-python --extra-index-url https://abetlen.github.io/llama-cpp-python/whl/cpu

# 2. Install secondary dependencies
pip install -r requirements.txt
```

### 3️⃣ Auto-Download Model (First Run)
There is **no need to download the model manually**. The pipeline automatically downloads `Qwen2.5-1.5B-Instruct-Q4_K_M.gguf` (~1.04 GB) on its very first execution, complete with a real-time progress bar and auto-resume if interrupted.

---

## 🚀 Usage Guide

### Option A: Summarize a Local Text File
Provide the path to a plain `.txt` file using the `--file` flag:
```bash
python summarize_text.py --file "Input/long_meeting_transcript_test.txt"
```

### Option B: Summarize Direct Text Input
Pass a raw text string directly using the `--text` flag:
```bash
python summarize_text.py --text "Artificial intelligence is transforming industries worldwide by automoting tasks and extracting insights."
```

### Option C: Save Summary to a Custom Path
Specify a custom destination file using the `--output` flag:
```bash
python summarize_text.py --file "Input/long_meeting_transcript_test.txt" --output "output/my_custom_summary.md"
```



## ⚙️ Core Configuration Settings
All settings are centralized in [`config.py`](config.py). You can adjust CPU usage, context size, temperature, and tokens:
* `CPU_THREADS`: Binds execution to physical cores (avoids hyperthreading lag).
* `LLM_TEMPERATURE`: Default is `0.3` for factual and structured output.
* `TEXT_CHUNK_SIZE_WORDS`: Max words (`1000`) per chunk.
* `TEXT_CHUNK_OVERLAP_WORDS`: Word overlap (`150`) between chunks to maintain context.
