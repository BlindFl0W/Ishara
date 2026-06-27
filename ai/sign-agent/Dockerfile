# Sign agent — standalone LiveKit Agents worker.
#
# Default build is the lean mock image (no torch). To bake in the real model deps AND
# the checkpoints, build with `--build-arg INSTALL_MODELS=true` and run with
# SIGN_BACKEND=model.
FROM python:3.10-slim

WORKDIR /app

ARG INSTALL_MODELS=false
# Provisioning args (KD-1): public repo + per-feature folder, pinned by revision.
ARG SIGN_MODEL_REPO=A-m-r/GP_Ishara_models
ARG HF_REVISION=main
ARG SIGN_MODEL_FOLDER=video_upload
ARG SIGN_MODEL_FILE=MODEL_CHECKPOINT.pt
ARG SIGN_GLOSS2TEXT_FILE=GLOSS2TEXT_CHECKPOINT.pt

# Install deps first so the layer is cached across source edits.
COPY requirements.txt requirements-model.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && if [ "$INSTALL_MODELS" = "true" ]; then pip install --no-cache-dir -r requirements-model.txt; fi

# Bake the checkpoints into the image at build time so production starts with no
# first-run network call (mirrors the video-upload Dockerfile). Public repo → no token.
RUN if [ "$INSTALL_MODELS" = "true" ]; then \
        python -c "from huggingface_hub import hf_hub_download; \
import os; d='assets'; \
[hf_hub_download(repo_id='$SIGN_MODEL_REPO', filename='$SIGN_MODEL_FOLDER/'+f, revision='$HF_REVISION', local_dir=d) \
 for f in ['$SIGN_MODEL_FILE', '$SIGN_GLOSS2TEXT_FILE']]"; \
    fi

# Copy the agent source (tests/.venv/etc. excluded via .dockerignore).
COPY . .

# Production worker mode. `dev` is the hot-reload variant; `start` is for deployment.
CMD ["python", "agent.py", "start"]
