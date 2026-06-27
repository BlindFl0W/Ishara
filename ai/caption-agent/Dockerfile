# Caption agent — standalone LiveKit Agents worker.
#
# Default build is the lean mock image (no torch/NeMo). To bake in the real ASR model deps AND
# the checkpoints, build with `--build-arg INSTALL_MODELS=true` (or set the compose build arg)
# and run with ASR_BACKEND=model.
FROM python:3.10-slim

WORKDIR /app

ARG INSTALL_MODELS=false
# Provisioning args: pinned by HF_REVISION (mirrors sign-agent Dockerfile).
ARG NEMO_MODEL_ID=NAMAA-Space/EgypTalk-ASR-v2
ARG NEMO_MODEL_FILE=asr-egyptian-nemo-v2.0.nemo
ARG WHISPER_MODEL_SIZE=base.en
ARG HF_REVISION=main

# Install deps first so the layer is cached across source edits.
COPY requirements.txt requirements-model.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && if [ "$INSTALL_MODELS" = "true" ]; then \
         pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
         && pip install --no-cache-dir -r requirements-model.txt; \
    fi

# Bake the checkpoints into the image at build time so production starts with no
# first-run network call (mirrors sign-agent Dockerfile). Public repos → no token.
RUN if [ "$INSTALL_MODELS" = "true" ]; then \
        python -c " \
import os; \
from huggingface_hub import hf_hub_download, snapshot_download; \
os.makedirs('assets/nemo', exist_ok=True); \
hf_hub_download(repo_id='$NEMO_MODEL_ID', filename='$NEMO_MODEL_FILE', revision='$HF_REVISION', local_dir='assets/nemo'); \
os.makedirs('assets/whisper/$WHISPER_MODEL_SIZE', exist_ok=True); \
snapshot_download(repo_id='Systran/faster-whisper-$WHISPER_MODEL_SIZE', local_dir='assets/whisper/$WHISPER_MODEL_SIZE', revision='$HF_REVISION'); \
"; \
    fi

# Copy the agent source (tests/.venv/etc. excluded via .dockerignore).
COPY . .

# Production worker mode. `dev` is the hot-reload variant; `start` is for deployment.
CMD ["python", "agent.py", "start"]
