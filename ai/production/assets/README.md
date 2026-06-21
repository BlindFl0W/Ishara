# AI Production Model Checkpoints

This directory is the storage location for the model weights (checkpoints) used by the Celery worker for sign language inference and translation.

---

## Model Information

The production environment utilizes two primary deep learning models:

### 1. Conformer Pose Model (Sign-to-Gloss)
*   **Original File:** `epoch_0677.pt`
*   **Source:** [Kaggle - isharah-pose-challenge-conformer](https://www.kaggle.com/code/ziadnasser19/isharah-pose-challenge-conformer/output)
*   **Purpose:** Extracts and processes pose landmarks from sign language video frames to produce glosses.
*   **Destination Name:** `MODEL_CHECKPOINT.pt`

### 2. Gloss-to-Text Translator Model (Gloss-to-Text)
*   **Original File:** `gloss2text_complete.pt`
*   **Source:** [Kaggle - gloss_to_text_complete](https://www.kaggle.com/code/abdallahmahmoudkamel/gloss-to-text-complete/output)
*   **Purpose:** Translates sign language glosses (sequences of words) into grammatically correct, natural Arabic text.
*   **Destination Name:** `GLOSS2TEXT_CHECKPOINT.pt`

---

## How the weights are provisioned

The weights are **fetched automatically** from the public Hugging Face repo
[`A-m-r/GP_Ishara_models`](https://huggingface.co/A-m-r/GP_Ishara_models) (folder `video_upload/`)
— no manual placement is required. The Kaggle links above are the original training output.

| Environment | How it arrives | Re-download? |
|---|---|---|
| **Local** (`celery -A celery_app worker`) | `config.py` downloads into `ai/production/assets/video_upload/` on the **first run** if absent | No — cached on disk afterwards |
| **Docker** | Baked into the image at **build time** (`Dockerfile` `RUN huggingface_hub`) | No — present in the image; survives restart and recreation |

`config.py` uses a *download-only-if-missing* check, so a file already on disk (local cache or
baked image) is used directly with no network call.

### Manual download (fallback / offline)

If you need to place files by hand, download from the Kaggle links above and rename into
`ai/production/assets/video_upload/`:
* `epoch_0677.pt` → `MODEL_CHECKPOINT.pt`
* `gloss2text_complete.pt` → `GLOSS2TEXT_CHECKPOINT.pt`

### Pinning a version

Both `config.py` and the Docker build float on `HF_REVISION=main`. To lock an exact version,
set `HF_REVISION=<commit-sha>` (env locally, or `--build-arg HF_REVISION=<sha>` for Docker).

---

## Verification
When starting the Celery worker via:
```bash
celery -A celery_app worker --loglevel=info --pool=solo
```
The logs should output confirmation of successful model loading at worker startup:
```text
[INFO] Loading Conformer model at worker startup...
[INFO] Model loaded successfully.
[INFO] Loading Gloss-to-Text model at worker startup...
[INFO] Gloss-to-Text model loaded successfully.
```
