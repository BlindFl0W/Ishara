# Egyptian Arabic Video Summarization Pipeline

A local Python CLI tool that takes an Egyptian Arabic video and produces:
1. **Raw Egyptian dialect transcript** (from EgypTalk ASR)
2. **Modern Standard Arabic (MSA) normalized text** (from Qwen3-4B)
3. **Final concise summary in MSA** (from Qwen3-4B, map-reduce)

Everything runs **100% locally** — no internet calls during inference.

---

## Project Structure

```
summarization of content/
│
├── models/
│   └── Qwen3-4B-Q6_K.gguf          # ← Download manually (3.35 GB)
│
├── pipeline/
│   ├── __init__.py
│   ├── audio_extractor.py           # Step 1: ffmpeg → 16 kHz WAV
│   ├── vad_chunker.py               # Step 2: Silero VAD → smart chunks
│   ├── asr_transcriber.py           # Step 3: EgypTalk ASR → dialect text
│   ├── normalizer.py                # Step 4: Qwen3-4B → MSA text
│   └── summarizer.py                # Step 5: Qwen3-4B → final summary
│
├── main.py                          # CLI entry point
├── config.py                        # All settings in one place
└── requirements.txt
```

---

## Setup

### 1. Activate your conda environment

```powershell
conda activate summarize
```

### 2. Install dependencies

> **Note:** `llama-cpp-python` must be installed separately using the pre-built CPU wheel to avoid requiring a C++ compiler.

```powershell
# Install everything except llama-cpp-python
pip install torch==2.1.0 torchaudio==2.1.0 --index-url https://download.pytorch.org/whl/cu121
pip install nemo_toolkit[asr] soundfile ffmpeg-python huggingface_hub tqdm

# Install llama-cpp-python (pre-built CPU wheel — no compiler needed)
pip install llama-cpp-python --extra-index-url https://abetlen.github.io/llama-cpp-python/whl/cpu
```

### 3. Make sure ffmpeg is available

```powershell
ffmpeg -version
```

If the command is not found, ffmpeg is at:
`C:\Users\dell\OneDrive\Documents\ffmpeg\ffmpeg.exe`

Add it to your session with:
```powershell
$env:PATH += ";C:\Users\dell\OneDrive\Documents\ffmpeg"
```

### 4. Download the Qwen3-4B GGUF model

The `models/Qwen3-4B-Q6_K.gguf` file (~3.35 GB) should already be in the `models/` folder.

If not, download it:
```python
from huggingface_hub import hf_hub_download
hf_hub_download(
    repo_id="Qwen/Qwen3-4B-GGUF",
    filename="Qwen3-4B-Q6_K.gguf",
    local_dir="./models"
)
```

---

## Usage

```powershell
# Basic usage
python main.py --video path/to/video.mp4

# Custom output file
python main.py --video lecture.mp4 --output lecture_summary.txt

# Verbose logging (shows debug details for each step)
python main.py --video interview.mp4 --verbose

# Keep temp audio files after processing (for debugging)
python main.py --video video.mp4 --keep-temp
```

---

## Pipeline

```
Video File (.mp4 / .avi / etc.)
         │
         ▼
  [audio_extractor.py]
  ffmpeg → 16 kHz mono WAV
         │
         ▼
  [vad_chunker.py]
  Silero VAD → chunk_001.wav, chunk_002.wav …
         │
         ▼
  [asr_transcriber.py]          (EgypTalk ASR — NeMo)
  chunk_001.wav → "أنا رايح البيت بكرة..."
         │
         ▼
  [normalizer.py]               (Qwen3-4B Q6_K — llama-cpp)
  dialect chunk → MSA chunk
         │
         ▼
  [summarizer.py — Phase A]     (Qwen3-4B Q6_K — llama-cpp)
  MSA chunk → chunk summary
         │
         ▼
  [summarizer.py — Phase B]     (Qwen3-4B Q6_K — llama-cpp)
  all chunk summaries → Final Global Summary
         │
         ▼
  output/results_<timestamp>.txt
```

---

## Output File Format

The output file contains four sections:

```
======================================================================
  SECTION 1 — Egyptian Dialect Transcript (Raw ASR Output)
======================================================================
[Chunk 1/3]
أنا رايح البيت بكرة...

======================================================================
  SECTION 2 — Modern Standard Arabic (Normalized)
======================================================================
[Chunk 1/3]
سأذهب إلى المنزل غداً...

======================================================================
  SECTION 3 — Chunk-Level Summaries
======================================================================
[Chunk 1/3]
يتحدث المتحدث عن خططه للزيارة...

======================================================================
  SECTION 4 — FINAL GLOBAL SUMMARY
======================================================================
ملخص شامل للفيديو...
```

---

## Models

| Model | Source | Purpose |
|---|---|---|
| **EgypTalk-ASR-v2** | [NAMAA-Space/EgypTalk-ASR-v2](https://huggingface.co/NAMAA-Space/EgypTalk-ASR-v2) | Speech-to-text (Egyptian Arabic) |
| **Qwen3-4B Q6_K** | [Qwen/Qwen3-4B-GGUF](https://huggingface.co/Qwen/Qwen3-4B-GGUF) | Normalization + Summarization |
