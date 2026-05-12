# Ishara Demo — Arabic Sign Language Recognition

A Streamlit web app that recognizes Arabic Sign Language from video input and translates it into Arabic text.

## Pipeline

1. **Upload** a sign language video (MP4, AVI, MOV, or WebM)
2. **Extract** pose and hand landmarks using MediaPipe Holistic (65 landmarks → 130 features per frame)
3. **Recognize** sign glosses with a Conformer model (CTC decoding)
4. **Translate** glosses to natural Arabic text with a Seq2Seq Transformer

## Project Structure

```
ai/demo/
├── app.py              # Streamlit web app (entry point)
├── models.py           # SignLanguageConformer & GlossToTextTransformer definitions
├── preprocessing.py    # MediaPipe landmark extraction & interpolation
├── requirements.txt    # Python dependencies
└── assets/
    ├── signlanguageconformer.pt    # Conformer model weights
    ├── glosstotexttransformer.pth  # Transformer model weights
    ├── train.txt                   # Training annotations (used to build vocab)
    └── favicon.svg                 # App icon
```

## Prerequisites

- **Python 3.10+**
- **ffmpeg** (optional, for browser-compatible H.264 landmark videos)

## Setup

### 1. Create a virtual environment

```bash
python -m venv venv

# Windows
venv\Scripts\activate

# macOS / Linux
source venv/bin/activate
```

### 2. Install dependencies

```bash
pip install -r requirements.txt
```

### 3. Place model weights

Download the best model checkpoints from the training notebooks and put them in the `assets/` directory:

| File | Source | Description |
|---|---|---|
| `signlanguageconformer.pt` | [SignLanguageConformer Training Notebook](https://www.kaggle.com/code/amrfl0w/signlanguageconformer-training-notebook-1) | Conformer checkpoint (contains `model_state_dict`) |
| `glosstotexttransformer.pth` | [Gloss-to-Text Translator](https://www.kaggle.com/code/abdallahmahmoudkamel/gloss-to-text-translator) | Transformer state dict |
| `train.txt` | — | Training annotations used to reconstruct vocabularies at runtime |

### 4. (Optional) Install ffmpeg

ffmpeg is used to re-encode the landmark overlay video to H.264 for in-browser playback. The app falls back to raw mp4v if ffmpeg is not found.

```bash
# Windows (with Chocolatey)
choco install ffmpeg

# macOS
brew install ffmpeg

# Ubuntu / Debian
sudo apt install ffmpeg
```

## Running the App

```bash
streamlit run app.py
```

The app will open at **http://localhost:8501** by default.

## Model Details

| Component | Architecture | Input | Output |
|---|---|---|---|
| **Conformer** | 4× Conformer blocks, 8 heads, d=256, conv kernel 31 | `(B, T, 130)` landmarks | `(B, T/4, vocab+2)` CTC logits |
| **Translator** | 1-layer Transformer, 4 heads, d=256 | Gloss token sequence | Arabic text token sequence |

Landmark features (130-dim per frame):
- **Pose**: 23 upper-body landmarks × 2 (x, y) = 46
- **Left hand**: 21 landmarks × 2 (x, y) = 42
- **Right hand**: 21 landmarks × 2 (x, y) = 42
