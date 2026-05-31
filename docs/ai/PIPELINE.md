# AI & ML Translation Pipeline

This document details the Machine Learning (ML) architecture powering the Arabic Sign Language translator in Ishara. It covers landmark extraction, data preprocessing, model topologies, checkpoints, and current/planned integration paths.

---

## Pipeline Overview

The Ishara translation pipeline converts raw sign language video files into natural Arabic text sentences in six sequential phases:

| Stage | Input Data | Operation | Output Data | Technology / Model Used |
| :--- | :--- | :--- | :--- | :--- |
| **1. Capture** | Raw Video File | MediaPipe Holistic Landmark extraction. | 258-dim raw frame vectors | OpenCV & MediaPipe |
| **2. Clean** | 258-dim vectors | 1D Linear Interpolation for occluded hand data. | Cleaned 258-dim vectors | NumPy & SciPy |
| **3. Select** | Cleaned vectors | Slicing 2D coordinate pairs for key joints. | 130-dim vector sequence | Python / PyTorch slicing |
| **4. Recognition** | 130-dim vector | Temporal 4x subsampling & Conformer logic. | Gloss sequence (e.g. "انا ذهاب سينما") | Conformer + CTC Decoder |
| **5. Translation** | Gloss sequence | Autoregressive seq2seq Transformer translation. | Arabic text (e.g. "أنا ذاهب إلى السينما") | PyTorch Seq2Seq Transformer |

---

## Processing Stages

### Phase 1: Raw Landmark Extraction
The pipeline processes videos frame-by-frame using the **MediaPipe Holistic** solution to extract 3D/4D body coordinate landmarks.
* **Input**: Video frame RGB tensor.
* **Output**: A flattened vector of **258** numerical features per frame:
  * **Pose landmarks** (indices `0–131`): 33 landmarks × 4 values (`x, y, z, visibility`) = 132 features.
  * **Left Hand landmarks** (indices `132–194`): 21 landmarks × 3 values (`x, y, z`) = 63 features.
  * **Right Hand landmarks** (indices `195–257`): 21 landmarks × 3 values (`x, y, z`) = 63 features.

### Phase 2: Smart Occlusion Interpolation
Hands are frequently occluded during continuous signing or move out of the camera's field of view, causing coordinates to fall to `0`.
* **Interpolation Logic**:
  * Tracks if hand data exists (checks if sum of coordinates is non-zero).
  * Applies **one-dimensional linear interpolation** (`np.interp`) independently on each feature index.
  * Computes missing frames based on the nearest valid preceding and succeeding frames to maintain coordinate continuity.

### Phase 3: Key Feature Selection
Slices the interpolated 258-dimensional vector down to a compact 130-dimensional vector containing only essential 2D coordinates:
* **Pose Selection**: Slices the first 23 upper-body landmarks (indices `0` to `22` representing face, shoulders, elbows, and wrists) and discards Z/visibility, keeping only `x` and `y` coordinates (23 × 2 = **46 features**).
* **Hands Selection**: Keeps only `x` and `y` coordinates for the 21 left-hand landmarks (21 × 2 = **42 features**) and 21 right-hand landmarks (21 × 2 = **42 features**).
* **Final Shape**: `(T, 130)` where `T` is the number of video frames.

---

## Model Architectures

### 1. Sign Language Conformer
The Conformer processes the temporal sequence of coordinate vectors `(Batch, Time, 130)` to predict sign language gloss sequences.

```
       Input (B, T, 130)
              │
      [Linear Projection]
              │
    [ConvSubsampling (4x)] ──► Reduces frame rate to avoid redundancy
              │
    [Positional Encoding]
              │
     [4x Conformer Blocks] ──► Multi-Head Attention (8 heads) + Conv Modules (kernel 31)
              │
       [Linear Head]
              │
   CTC Decoder (Greedy)   ──► Removes blanks (<blank>) and duplicate tokens
              │
      Output Gloss String
```

* **Parameters**:
  * `input_dim`: 130
  * `d_model`: 256
  * `num_heads`: 8
  * `num_layers`: 4 conformer blocks
  * `conv_kernel_size`: 31
* **Temporal Subsampling**: The `ConvSubsampling` layer uses two 1D convolution layers with a stride of 2, reducing the frame rate by **4x** to accelerate inference.
* **Decoding**: Output logits of shape `(Batch, Time/4, VocabSize + 2)` are decoded using Connectionist Temporal Classification (CTC) greedy decoding (skipping `<blank>` token 0 and compressing consecutive duplicates).

---

### 2. Gloss-to-Text Seq2Seq Transformer
Translates the predicted sign language gloss sequences (e.g. "انا ذهاب سينما الان ليل") into natural Arabic sentences (e.g. "أنا ذاهب الى السينما الليله").
* **Parameters**:
  * `d_model`: 256
  * `nhead`: 4
  * `num_encoder_layers` / `num_decoder_layers`: 1
* **Tokenization**: Uses a dual-vocabulary scheme built from the training dataset.
  * Gloss (Source): Index-mapped from 4 base tokens (`<PAD>=0, <SOS>=1, <EOS>=2, <UNK>=3`) and vocabulary.
  * Text (Target): Standard index-mapped tokens.
* **Decoding**: Greedy autoregressive decoding starting with `<SOS>` and ending when the model outputs `<EOS>`.

---

## Training Setup

* **Datasets**: Features are trained on the **Isharah Arabic Sign Language Dataset**.
* **Training Notebooks**:
  * `signlanguageconformer-training-notebook-1.ipynb`: Conformer training using CTC Loss and Adam optimizer.
  * `gloss-to-text-translator.ipynb`: Transformer translation training utilizing CrossEntropy loss.
* **Pretrained Checkpoints**: Checkpoints are stored in the demo assets directory:
  * Conformer: `ai/demo/assets/signlanguageconformer.pt` (91 MB)
  * Transformer: `ai/demo/assets/glosstotexttransformer.pth` (13 MB)

---

## Integration Architecture

```
┌────────────────────────┐                   ┌────────────────────────┐
│                        │   RabbitMQ Queue  │                        │
│   Spring Boot Backend  ├──────────────────►│  Python Celery Worker  │
│                        │ (Celery v1 Msg)   │                        │
│  - Storage (MinIO)     │                   │  - MediaPipe Extract   │
│  - WebSockets (STOMP)  │◄──────────────────┤  - Model Inference     │
└───────────▲────────────┘    HTTP POST      └────────────────────────┘
            │               Callback with
            │              Translated Text
            └───────────────────────────────┘
```

1. **Current (Demo State)**: Standalone Streamlit interface (`ai/demo/app.py`) accepting camera uploads or sample videos, running local CPU/GPU PyTorch inference, and rendering overlays.
2. **Production State**:
  * The Java Spring Boot backend uploads the video to MinIO.
  * The Java backend publishes a message formatted in Celery v1 protocol structure to RabbitMQ on the `translation.queue` queue.
  * The Python Celery worker consumes the message from the queue, runs pipeline inference locally (landmark extraction, model inference), and obtains the result.
  * The Celery worker POSTs the result (either `COMPLETED` with translated text and glosses or `FAILED` with an error message) to the backend's callback endpoint: `/internal/translations/{id}/complete` using the configured `X-Worker-Secret` header.
  * The Java backend updates the database and broadcasts the final translation status to the uploader over a WebSocket session.
