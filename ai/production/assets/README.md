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

## Download Instructions

Download the model checkpoint files from the Kaggle links listed above, place them in this directory (`ai/production/assets/`), and rename them as:
* Rename `epoch_0677.pt` to `MODEL_CHECKPOINT.pt`
* Rename `gloss2text_complete.pt` to `GLOSS2TEXT_CHECKPOINT.pt`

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
