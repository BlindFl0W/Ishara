# Ishara — AI Worker

The Celery-based AI worker that processes sign language translation jobs end-to-end:
**Video → Glosses → Natural Arabic Text**

---

## Architecture

```
tasks.py                  ← Celery task (orchestrator)
│
├── video_processor.py    ← Video I/O · MediaPipe keypoint extraction · normalisation
├── conformer_model.py    ← SignLanguageConformer architecture · CTC decoding
├── gloss_to_text_model.py← GlossToTextTransformer architecture · translation inference
├── model_loader.py       ← Checkpoint deserialisation for both models
│
├── minio_client.py       ← Video download from MinIO object storage
├── callback.py           ← HTTP result callback to the Spring backend
├── celery_app.py         ← Celery app & broker configuration
└── config.py             ← Environment config · resolves model weights (Hugging Face Hub)
```

### Translation Pipeline

```
1. Download video from MinIO
2. extract_features(video_path)          → (T, 172) normalised keypoints
     read_video_at_24fps()               → BGR frames @ 24 FPS
     extract_keypoints_from_frames()     → (T, 86, 2) MediaPipe landmarks
     normalise_sequence()               → (T, 172) body-centric features
3. run_inference_on_chunk(features)      → gloss string  e.g. "انا كتابه"
4. translate_glosses(gloss_string)       → natural text  e.g. "انا اكتب"
5. POST result to Spring backend via callback
```

---

## Job contract (backend → worker)

The Spring backend has no Celery client; `TranslationProducer` hand-builds a **Celery v1** message
and publishes it to `translation.exchange` / `translation.process`. The worker (`task_protocol=1`)
consumes it. The two sides share this contract — keep them in lockstep:

| Envelope field | Value |
|---|---|
| `task` | `ishara_worker.tasks.process_translation` |
| `id` | random UUID (Celery task id) |
| `args` | `[]` (empty — everything is in `kwargs`) |
| `kwargs` | the job payload below |

| `kwargs` key | Maps to `process_translation(...)` param |
|---|---|
| `schemaVersion` | `schemaVersion` (currently `1`) |
| `translationId` | `translationId` |
| `videoObjectKey` | `videoObjectKey` |
| `sourceLanguageCode` | `sourceLanguageCode` |
| `targetLanguageCode` | `targetLanguageCode` |

Bump `TranslationMessage.CURRENT_SCHEMA_VERSION` (backend) when the shape changes. Both
`tests/test_contract.py` (worker) and `TranslationJobContractTest` (backend) guard this against drift.

---

## Prerequisites

| Requirement | Version |
|---|---|
| Python | 3.10+ |
| RabbitMQ | 3.x (broker) |
| MinIO | Any (object storage) |
| CUDA (optional) | 11.8+ for GPU acceleration |

---

## Setup

### 1. Create and activate a virtual environment

```bash
python -m venv .venv

# Windows
.venv\Scripts\activate

# Linux / macOS
source .venv/bin/activate
```

### 2. Install dependencies

```bash
pip install -r requirements.txt
```

### 3. Model checkpoints (automatic)

> ✅ No manual step needed. The weights are fetched from the public Hugging Face repo
> [`A-m-r/GP_Ishara_models`](https://huggingface.co/A-m-r/GP_Ishara_models) (`video_upload/`).
>
> * **Local:** `config.py` downloads them into `assets/video_upload/` on the **first run** (cached afterwards).
> * **Docker:** they are baked into the image at **build time** — no runtime download.
>
> Floats on `HF_REVISION=main`; pin with `HF_REVISION=<sha>`. See [`assets/README.md`](assets/README.md)
> for details and the manual/offline fallback.

### 4. Configure environment variables

Copy the root `.env` file or create a local one. Key variables:

```env
RABBITMQ_URL=amqp://guest:guest@localhost:5672//
SPRING_URL=http://localhost:8080
WORKER_SECRET=ishara_secret_key_123

MINIO_ENDPOINT=localhost:9000
MINIO_ACCESS_KEY=minioadmin
MINIO_SECRET_KEY=minioadmin
MINIO_BUCKET=ishara-videos

# AI model weights (Hugging Face Hub) — see step 3
HF_REPO=A-m-r/GP_Ishara_models
HF_REVISION=main
# ASSETS_DIR=   # optional — defaults to assets/ if not set
```

---

## Running the Worker

```bash
celery -A celery_app worker --loglevel=info --pool=solo
```

> `--pool=solo` is required on **Windows** to avoid inter-process communication
> conflicts with MediaPipe and PyTorch's multiprocessing.

### Expected startup output

```
[INFO] Loading MediaPipe Holistic at worker startup (complexity=2)...
[INFO] MediaPipe Holistic loaded successfully.
[INFO] Loading Conformer model at worker startup...
[INFO] Conformer: output_size=674 | vocab=673 words
[INFO] Epoch: 677 | Val WER: 0.0851 | Val Acc: 82.84%
[INFO] Model loaded successfully.
[INFO] Loading Gloss-to-Text model at worker startup...
[INFO] Gloss-to-Text model loaded: gloss_vocab=686, text_vocab=1482
[INFO] Gloss-to-Text model loaded successfully.
[INFO] celery@<hostname> ready.
```

---

## Module Reference

| Module | Exported API |
|---|---|
| `video_processor` | `extract_features(video_path)` · `read_video_at_24fps()` · `extract_keypoints_from_frames()` · `normalise_sequence()` |
| `conformer_model` | `SignLanguageConformer` · `run_inference_on_chunk(features, model, idx2word)` · `ctc_greedy_decode()` |
| `gloss_to_text_model` | `GlossToTextTransformer` · `Vocabulary` · `translate_glosses(gloss_string, model, g_vocab, t_vocab)` |
| `model_loader` | `load_model(checkpoint_path)` · `load_gloss2text_model(checkpoint_path)` |
