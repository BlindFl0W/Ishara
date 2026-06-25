# AI & ML Translation Pipeline

This document details the Machine Learning (ML) architecture powering the Arabic Sign Language translator in Ishara. It covers landmark extraction, preprocessing, model topologies, checkpoints, and integration.

> **Two pipelines exist.** The **Production pipeline** (`ai/production/`) is what runs in the deployed Celery worker and is the source of truth — document and reason about this one first. The **Demo/Legacy pipeline** (`ai/demo/`) is the older Streamlit prototype kept for reference; it uses a *different* feature scheme and model input dimension. See [Appendix: Demo / Legacy Pipeline](#appendix-demo--legacy-pipeline) for that variant. Do not mix their numbers.

---

## Production Pipeline (`ai/production/`)

The production worker converts a raw video file into natural Arabic text in five sequential stages. Source of truth: `video_processor.py`, `conformer_model.py`, `gloss_to_text_model.py`.

| Stage | Input | Operation | Output | Code |
| :--- | :--- | :--- | :--- | :--- |
| **1. Sample** | Raw video file | Resample frames to a fixed **24 FPS** | BGR frames | `read_video_at_24fps()` |
| **2. Extract** | BGR frames | MediaPipe Holistic landmark extraction (complexity=2, refined face) | `(T, 86, 2)` keypoints | `extract_keypoints_from_frames()` |
| **3. Normalise** | `(T, 86, 2)` | Body-centric normalisation + flatten | `(T, 172)` features | `normalise_sequence()` |
| **4. Recognition** | `(T, 172)` | 4× temporal subsampling + Conformer + CTC greedy decode | Gloss string (e.g. `"انا كتابه"`) | `run_inference_on_chunk()` |
| **5. Translation** | Gloss string | Autoregressive seq2seq Transformer | Arabic text (e.g. `"انا اكتب"`) | `translate_glosses()` |

### Stage 1 — 24 FPS Sampling
The source video is resampled to a fixed **24 FPS** regardless of its native frame rate, so the Conformer's temporal assumptions hold across inputs. Source frames are selected by the ratio of source FPS to the 24 FPS target; videos with fewer than 4 sampled frames are rejected.

### Stage 2 — MediaPipe Keypoint Extraction
Each sampled frame is run through **MediaPipe Holistic** (`model_complexity=2`, `refine_face_landmarks=True`). The pipeline assembles **86 keypoints**, each as an `(x, y)` pair, with a 1:1 square center-crop coordinate simulation:

| Block | Rows | Count | Source |
| :--- | :--- | :--- | :--- |
| Right hand | `0–20` | 21 | `right_hand_landmarks` |
| Left hand | `21–41` | 21 | `left_hand_landmarks` |
| **Lips** | `42–60` | 19 | 19 Face-Mesh lip indices |
| Body (pose) | `61–85` | 25 | first 25 `pose_landmarks` |

> **Note the lips.** Unlike the demo pipeline, production includes **19 face-mesh lip landmarks** — mouthing carries linguistic meaning in signing. Missing landmarks (undetected hand/face/pose) are left as zeros; there is **no interpolation step**.

### Stage 3 — Body-Centric Normalisation
The `(T, 86, 2)` keypoints are normalised per frame to be invariant to signer position and scale, then flattened to `(T, 172)`:

1. **Anchor** — take the left shoulder (row 72) and right shoulder (row 73) from the body block.
2. **Center** — translate all points so the chest (shoulder midpoint) is the origin.
3. **Scale** — divide by the shoulder width (`clip(min=1e-6)` to avoid divide-by-zero).
4. **Clean** — `nan_to_num` replaces any NaN/Inf with 0.
5. **Flatten** — `(T, 86, 2)` → `(T, 172)`, `float32`.

The result `(T, 172)` is the model-ready feature array.

---

## Model Architectures

### 1. Sign Language Conformer
Processes the temporal sequence `(Batch, T, 172)` to predict gloss sequences. Architecture is built from a config dict deserialised from the checkpoint (`SignLanguageConformer.__init__`).

```
       Input (B, T, 172)
              │
   [Linear Proj + LayerNorm]   ── input_proj: 172 → d_model
              │
    [ConvSubsampling (4x)]     ── two Conv1d, stride 2 → frame rate ÷ 4
              │
    [Positional Encoding]
              │
     [N× Conformer Blocks]     ── FFN ½ · MHSA (8 heads) · Conv (kernel 31) · FFN ½
              │
      [Classifier Head]        ── → output_size = vocab_size + 1
              │
   CTC Greedy Decode (blank=0) ── drop <blank>, compress duplicates
              │
       Output Gloss String  (+ blank_ratio)
```

* **Config** (from checkpoint): `input_dim=172`, `d_model=256`, `num_heads=8`, `num_layers=4`, `conv_kernel_size=31`.
* **Subsampling**: `ConvSubsampling` uses two 1D convolutions with stride 2, reducing the frame rate **4×**.
* **Output**: `output_size = vocab_size + 1` with the `<blank>` token at index 0. Decoded with CTC greedy decoding (skip blanks, compress consecutive duplicates). Also returns a **blank ratio** for diagnostics.
* **Loaded checkpoint**: `output_size=674` (vocab=673 words), reported `Val WER 0.0851 / Val Acc 82.84%` (epoch 677).

### 2. Gloss-to-Text Seq2Seq Transformer
Translates the predicted gloss sequence into natural Arabic (e.g. `"انا كتابه"` → `"انا اكتب"`).

* **Config**: `d_model=256`, `nhead=4`, `num_encoder_layers=1`, `num_decoder_layers=1`.
* **Tokenisation**: dual-vocabulary scheme. Base tokens `<PAD>=0, <SOS>=1, <EOS>=2, <UNK>=3` plus dataset vocabulary. Loaded checkpoint: `gloss_vocab=686`, `text_vocab=1482`.
* **Decoding**: greedy autoregressive — start at `<SOS>`, stop at `<EOS>`.

---

## Checkpoints

Both `.pt` files live in `ai/production/assets/` and are **not** committed to the repo (downloaded from Kaggle and renamed — see `ai/production/assets/README.md`). They are loaded once at worker startup via the `worker_ready` Celery signal.

| Model | File | Original | Size |
| :--- | :--- | :--- | :--- |
| Conformer (sign→gloss) | `MODEL_CHECKPOINT.pt` | `epoch_0677.pt` | ~77 MB |
| Transformer (gloss→text) | `GLOSS2TEXT_CHECKPOINT.pt` | `gloss2text_complete.pt` | ~27 MB |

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

1. The Spring Boot backend uploads the video to MinIO and publishes a **Celery v1 protocol** message to RabbitMQ on the `translation.queue`.
2. The Celery worker consumes the message, downloads the video from MinIO, and runs the production pipeline (sample → extract → normalise → Conformer → gloss-to-text).
3. The worker POSTs the result to `/internal/translations/{id}/complete` using the `X-Worker-Secret` header — either `COMPLETED` (with translated text + glosses) or `FAILED` (with an error message). Retries up to 3× on transient errors / soft time-limit.
4. The backend updates the database and broadcasts the final status to the uploader over their WebSocket session.

See [`VIDEO_UPLOAD.md`](VIDEO_UPLOAD.md) for the full end-to-end feature contract (upload → publish → callback → WebSocket), and `ai/production/README.md` for the per-module reference and run instructions.

---

## Training Setup

* **Dataset**: the **Isharah Arabic Sign Language Dataset** (`ai/datasets/isharah-500`, isharah-1000).
* **Training notebooks**:
  * `signlanguageconformer-training-notebook-1.ipynb` — Conformer with CTC Loss + Adam.
  * `gloss-to-text-translator.ipynb` — Transformer translation with CrossEntropy loss.

---

## Appendix: Demo / Legacy Pipeline

> ⚠️ **Reference only — not used in production.** This describes the older Streamlit prototype in `ai/demo/` (`app.py`, `preprocessing.py`, `models.py`). It uses a **130-dim** feature scheme with **no lips** and a **different Conformer input dimension** from production. Do not apply these numbers to `ai/production/`.

The demo converts video to text in three preprocessing phases before inference:

| Stage | Input | Operation | Output | Code |
| :--- | :--- | :--- | :--- | :--- |
| **1. Capture** | Raw video | MediaPipe Holistic, flatten all landmarks | `(T, 258)` raw vectors | `extract_landmarks_from_frame()` |
| **2. Clean** | `(T, 258)` | 1D linear interpolation for occluded hands | Cleaned `(T, 258)` | `smart_interpolate()` |
| **3. Select** | Cleaned `(T, 258)` | Slice 65 key landmarks, keep `x, y` only | `(T, 130)` | `extract_key_features()` (in `app.py`) |

### Demo Phase 1 — Raw Landmark Extraction (258-dim)
A flattened **258**-feature vector per frame:
* **Pose** (`0–131`): 33 landmarks × 4 (`x, y, z, visibility`) = 132.
* **Left hand** (`132–194`): 21 × 3 (`x, y, z`) = 63.
* **Right hand** (`195–257`): 21 × 3 (`x, y, z`) = 63.

### Demo Phase 2 — Smart Occlusion Interpolation
When a hand is undetected (its coordinate block sums to 0), `smart_interpolate()` applies **1D linear interpolation** (`np.interp`) per feature index, filling gaps from the nearest valid frames. (Production replaces this entirely with body-centric normalisation.)

### Demo Phase 3 — Key Feature Selection (130-dim)
Slices the 258-dim vector to **130** by keeping `x, y` only for 65 landmarks:
* Pose: first 23 upper-body landmarks × 2 = **46**.
* Left hand: 21 × 2 = **42**.
* Right hand: 21 × 2 = **42**.

### Demo Conformer
Same family as production but **`input_dim=130`**, `d_model=256`. No lips, no 24 FPS resampling, no body-centric normalisation.

### Key Differences: Production vs Demo

| Aspect | Production (`ai/production/`) | Demo (`ai/demo/`) |
| :--- | :--- | :--- |
| Frame sampling | Fixed 24 FPS | Native FPS |
| Landmarks | Hands + **lips** + body (86 pts) | Pose + hands (65 pts) |
| Occlusion handling | None (zeros + normalisation) | 1D linear interpolation |
| Per-frame features | **172** (86 × 2) | **130** (65 × 2) |
| Spatial normalisation | Body-centric (shoulder-anchored) | None |
| Conformer `input_dim` | 172 | 130 |
| Interface | Celery worker (RabbitMQ + MinIO) | Standalone Streamlit app |
