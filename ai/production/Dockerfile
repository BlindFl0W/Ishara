# ── Stage 1: builder ─────────────────────────────────────────────────────────
# Install dependencies in a separate stage so the final image doesn't carry
# pip's download cache or build tools.
FROM python:3.10-slim AS builder

WORKDIR /install

COPY requirements.txt .

# Install PyTorch CPU-only first (avoids pulling the 2 GB CUDA wheel),
# then install the rest. --extra-index-url keeps torch pinned on the second
# pass so pip doesn't re-resolve it from PyPI.
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu && \
    pip install --no-cache-dir -r requirements.txt --extra-index-url https://download.pytorch.org/whl/cpu

# ── Stage 2: runtime ──────────────────────────────────────────────────────────
FROM python:3.10-slim

# System libraries required by OpenCV (libGL) and MediaPipe (GLib).
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Copy installed Python packages from the builder stage.
COPY --from=builder /usr/local/lib/python3.10/site-packages /usr/local/lib/python3.10/site-packages
COPY --from=builder /usr/local/bin /usr/local/bin

ARG HF_REVISION=main
ARG HF_REPO=A-m-r/GP_Ishara_models

ENV HF_REPO=${HF_REPO} \
    HF_REVISION=${HF_REVISION} \
    ASSETS_DIR=/app/assets

WORKDIR /app

# Bake model weights BEFORE copying application source so that source-code
# edits don't invalidate the model-download cache layer.
RUN python -c "\
import os; \
from huggingface_hub import hf_hub_download; \
files = [ \
    'video_upload/MODEL_CHECKPOINT.pt', \
    'video_upload/GLOSS2TEXT_CHECKPOINT.pt', \
    'video_upload/SIGNBART_ASL.pth', \
    'video_upload/wlasl_300_vocab.json', \
]; \
[hf_hub_download(repo_id=os.environ['HF_REPO'], filename=f, revision=os.environ['HF_REVISION'], local_dir=os.environ['ASSETS_DIR']) for f in files] \
"

COPY . .

# Use --pool=solo to avoid C++ thread/fork issues with MediaPipe and PyTorch.
CMD ["celery", "-A", "celery_app", "worker", "--loglevel=info", "--pool=solo"]
