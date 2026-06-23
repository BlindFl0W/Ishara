# ── Stage 1: builder ─────────────────────────────────────────────────────────
# Install dependencies in a separate stage so the final image doesn't carry
# pip's download cache or build tools.
FROM python:3.10-slim AS builder

WORKDIR /install

COPY requirements.txt .

# Install PyTorch CPU-only first (avoids pulling the 2 GB CUDA wheel),
# then install the rest. Both use --no-cache-dir to keep layers lean.
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu && \
    pip install --no-cache-dir -r requirements.txt

# ── Stage 2: runtime ──────────────────────────────────────────────────────────
FROM python:3.10-slim

# System libraries required by OpenCV (libGL) and MediaPipe (GLib).
# apt-get update refreshes the package index (no packages are upgraded).
# --no-install-recommends prevents pulling optional GUI / documentation deps.
# The cache is cleared in the same layer to avoid bloating the image.
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Copy installed Python packages from the builder stage
COPY --from=builder /usr/local/lib/python3.10/site-packages /usr/local/lib/python3.10/site-packages
COPY --from=builder /usr/local/bin /usr/local/bin

WORKDIR /app

# Copy application source code
COPY . .

# Bake the model weights into the image at build time so containers never need
# to download them at runtime (survives restart AND container recreation).
# The revision floats on `main` by default; override with --build-arg HF_REVISION=<sha>.
ARG HF_REVISION=main
ENV HF_REPO=A-m-r/GP_Ishara_models \
    HF_REVISION=${HF_REVISION} \
    ASSETS_DIR=/app/assets
RUN python -c "from huggingface_hub import hf_hub_download; [hf_hub_download(repo_id='A-m-r/GP_Ishara_models', filename=f, revision='$HF_REVISION', local_dir='/app/assets') for f in ('video_upload/MODEL_CHECKPOINT.pt', 'video_upload/GLOSS2TEXT_CHECKPOINT.pt', 'video_upload/SIGNBART_ASL.pth', 'video_upload/wlasl_300_vocab.json')]"

# Use --pool=solo to avoid C++ thread/fork issues with MediaPipe and PyTorch.
CMD ["celery", "-A", "celery_app", "worker", "--loglevel=info", "--pool=solo"]
