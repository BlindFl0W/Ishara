# 🎙️ Real-Time Egyptian Arabic ASR — Updated Implementation Plan
## Model: `NAMAA-Space/EgypTalk-ASR-v2` (NeMo FastConformer Hybrid Large)

---

## What's Changing & Why

| | **Old (Current Code)** | **New (EgypTalk-ASR-v2)** |
|---|---|---|
| Model | `itshamdi404/Egy_Arabic_whisper-small` | `NAMAA-Space/EgypTalk-ASR-v2` |
| Framework | 🤗 Transformers (Whisper) | NVIDIA NeMo |
| Architecture | Whisper Small | FastConformer Hybrid Large |
| API | `WhisperProcessor` + `WhisperForConditionalGeneration` | `nemo.collections.asr.models.ASRModel` |
| Input | mel-spectrogram features via processor | Raw 16kHz WAV (NeMo handles features internally) |
| Output | Token IDs → `batch_decode()` | Direct string list from `.transcribe()` |
| Inference for RT | Chunk-by-chunk via `processor()` + `model.generate()` | `.transcribe([audio_array])` per chunk |

> [!IMPORTANT]
> The project **folder structure stays exactly the same**. Only the internal logic of 3 files changes:
> `config.py`, `model/loader.py`, and `SpeechRecognition.py`.
> `audio/capture.py`, `audio/vad.py`, and `utils/processor.py` are **untouched**.

---

## Project Structure (Unchanged)

```
real time ASR_hamdi/
├── SpeechRecognition.py     ← MODIFIED (transcribe_chunk logic)
├── config.py                ← MODIFIED (new model ID + NeMo settings)
├── requirements.txt         ← MODIFIED (add nemo_toolkit)
├── audio/
│   ├── capture.py           ← NO CHANGE
│   └── vad.py               ← NO CHANGE
├── model/
│   └── loader.py            ← MODIFIED (NeMo loader instead of Whisper)
└── utils/
    └── processor.py         ← NO CHANGE (still normalizes audio)
```

---

## Step-by-Step Changes

### Step 1 — `requirements.txt`

Replace Whisper/Transformers dependencies with NeMo. NeMo is a heavy framework so we install it carefully.

```diff
- transformers>=4.40.0
- accelerate>=0.27.0
+ nemo_toolkit[asr]>=2.0.0
  torch>=2.1.0
  torchaudio>=2.1.0
  sounddevice>=0.4.6
  soundfile>=0.12.1
  librosa>=0.10.0
  numpy>=1.24.0
+ arabic-reshaper>=3.0.0
+ python-bidi>=0.4.2
+ huggingface_hub>=0.23.0
```

> [!WARNING]
> `nemo_toolkit[asr]` is ~2GB. Install once with:
> ```powershell
> pip install nemo_toolkit[asr]
> ```
> If that fails on Windows, use the conda-friendly install:
> ```powershell
> pip install "nemo_toolkit[asr]" --extra-index-url https://download.pytorch.org/whl/cu118
> ```

---

### Step 2 — `config.py`

```python
# config.py — single source of truth for all settings

MODEL_ID = "NAMAA-Space/EgypTalk-ASR-v2"   # NeMo FastConformer model

SAMPLE_RATE = 16000                          # NeMo expects exactly 16kHz mono
CHUNK_DURATION_SECONDS = 3                   # Lower = more responsive (was 5)
                                             # NeMo FastConformer is faster → can go lower
VAD_ENERGY_THRESHOLD = 0.01                  # Skip chunks quieter than this (silence)
```

> [!NOTE]
> `LANGUAGE` and `TASK` are removed — NeMo's ASRModel does not use them.
> The model is already trained exclusively for Egyptian Arabic.
> `CHUNK_DURATION_SECONDS` reduced from 5→3 because FastConformer is faster than Whisper.

---

### Step 3 — `model/loader.py`

**Replace Whisper loader with NeMo loader:**

```python
# model/loader.py
import torch
from nemo.collections.asr.models import ASRModel
from config import MODEL_ID

def get_device():
    """Automatically select GPU if available, otherwise CPU."""
    if torch.cuda.is_available():
        print("✅ GPU detected — using CUDA.")
        return "cuda"
    print("⚠️  No GPU found — using CPU (slower).")
    return "cpu"

def load_model():
    """
    Load EgypTalk-ASR-v2 via NeMo.
    First run: downloads the .nemo checkpoint from HuggingFace (~1.5GB).
    Subsequent runs: loads instantly from cache (~/.cache/huggingface/).
    Returns: (model, device) — no separate processor needed.
    """
    device = get_device()
    print(f"Loading model: {MODEL_ID} ...")

    # NeMo downloads from HuggingFace Hub automatically
    model = ASRModel.from_pretrained(MODEL_ID)
    model = model.to(device)
    model.eval()

    print("✅ Model loaded successfully.\n")
    return model, device
```

> [!NOTE]
> NeMo's `ASRModel` bundles the feature extractor + tokenizer + decoder into one object.
> There is **no separate `processor`** — this simplifies the inference loop significantly.

---

### Step 4 — `SpeechRecognition.py`

**Replace the Whisper inference pipeline with NeMo's `.transcribe()` method:**

```python
# SpeechRecognition.py
import numpy as np
import tempfile, os, soundfile as sf
import arabic_reshaper
from bidi.algorithm import get_display

from config import SAMPLE_RATE
from model.loader import load_model
from audio.capture import create_audio_stream, audio_queue
from audio.vad import is_speech
from utils.processor import preprocess_audio


def transcribe_chunk(audio: np.ndarray, model) -> str:
    """
    Run NeMo inference on a single audio chunk.
    NeMo's .transcribe() expects either a file path or a list of file paths.
    We write the chunk to a temp WAV file and pass it in.
    Returns the Arabic transcription string.
    """
    # Write chunk to a temporary WAV file (NeMo requires a file path)
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp_path = tmp.name
        sf.write(tmp_path, audio, SAMPLE_RATE)

    try:
        transcriptions = model.transcribe([tmp_path])
        # transcriptions is a list of strings; get the first result
        result = transcriptions[0] if transcriptions else ""
    finally:
        os.remove(tmp_path)  # Clean up temp file

    return result.strip()


def main():
    # Load model once at startup (no processor needed with NeMo)
    model, device = load_model()

    print("🎙️  Real-Time Egyptian Arabic ASR is running...")
    print("     Speak into your microphone. Press Ctrl+C to stop.\n")

    with create_audio_stream():
        try:
            while True:
                # Wait for the next audio chunk from the microphone
                raw_chunk = audio_queue.get()

                # Preprocess: flatten + normalize
                audio = preprocess_audio(raw_chunk)

                # Skip silent chunks — no need to run inference on silence
                if not is_speech(audio):
                    continue

                # Transcribe the chunk via NeMo
                result = transcribe_chunk(audio, model)

                if result:
                    # Fix disconnected Arabic letters + RTL order for terminal
                    reshaped_text = arabic_reshaper.reshape(result)
                    bidi_text = get_display(reshaped_text)
                    print(f"📝  {bidi_text}")

        except KeyboardInterrupt:
            print("\n\n✅ Stopped.")


if __name__ == "__main__":
    main()
```

> [!NOTE]
> **Why the temp file?** NeMo's `.transcribe()` API currently takes file paths, not raw numpy arrays. 
> This is a one-line write + delete — it adds <1ms of overhead and is the standard pattern.
> If you want zero-file inference, NeMo also exposes lower-level `model.preprocessor` + 
> `model.encoder` + `model.decoder` but the temp-file approach is simpler and well-tested.

---

## Real-Time Performance Strategy

```
Microphone → [audio/capture.py] → Queue → [audio/vad.py] → [SpeechRecognition.py]
                                                ↓ (silence skipped)
                                         [utils/processor.py]  
                                                ↓
                                         [model/loader.py] → NeMo FastConformer
                                                ↓
                                         Arabic text → Terminal
```

| Optimization | Detail |
|---|---|
| **Chunk size = 3s** | Lower than before (was 5s). Faster feedback. Tune to 2s for even more responsiveness. |
| **VAD gate** | Silent frames never reach the model (unchanged from original) |
| **GPU auto-detection** | Model moves to CUDA automatically if available |
| **FastConformer architecture** | Specifically noted as "streaming-capable" in model card — designed for low latency |
| **Temp file overhead** | <1ms — negligible vs. inference time |

---

## Files Affected Summary

| File | Action | Key Change |
|---|---|---|
| `requirements.txt` | ✏️ Modify | Add `nemo_toolkit[asr]`, remove `transformers`/`accelerate` |
| `config.py` | ✏️ Modify | New `MODEL_ID`, remove `LANGUAGE`/`TASK`, reduce chunk duration |
| `model/loader.py` | ✏️ Modify | Use `ASRModel.from_pretrained()` instead of WhisperProcessor + WhisperForConditionalGeneration |
| `SpeechRecognition.py` | ✏️ Modify | Use `model.transcribe([tmp_path])` instead of `processor()` + `model.generate()` |
| `audio/capture.py` | ✅ No change | |
| `audio/vad.py` | ✅ No change | |
| `utils/processor.py` | ✅ No change | |

---

## Installation Order

```powershell
# 1. Install NeMo (large install — do once)
pip install nemo_toolkit[asr]

# 2. Install remaining deps
pip install sounddevice soundfile librosa arabic-reshaper python-bidi huggingface_hub

# 3. Run
python SpeechRecognition.py
```

> [!TIP]
> First run will download ~1.5GB from HuggingFace. Subsequent runs use the local cache.
> The model is stored in `~/.cache/huggingface/hub/`.
