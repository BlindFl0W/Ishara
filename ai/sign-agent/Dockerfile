# Sign agent — standalone LiveKit Agents worker.
#
# Default build bakes in the real model deps AND the checkpoints (run with
# SIGN_BACKEND=model). For the lean mock image (no torch) build with
# `--build-arg INSTALL_MODELS=false`.

# ── Stage 1: builder ─────────────────────────────────────────────────────────
FROM python:3.10-slim AS builder

WORKDIR /install

ARG INSTALL_MODELS=true

COPY requirements.txt requirements-model.txt ./

RUN pip install --no-cache-dir -r requirements.txt \
    && if [ "$INSTALL_MODELS" = "true" ]; then \
         pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
         && pip install --no-cache-dir -r requirements-model.txt --extra-index-url https://download.pytorch.org/whl/cpu; \
       fi

# ── Stage 2: runtime ─────────────────────────────────────────────────────────
FROM python:3.10-slim

ARG INSTALL_MODELS=true
ARG SIGN_MODEL_REPO=A-m-r/GP_Ishara_models
ARG HF_REVISION=main
ARG SIGN_MODEL_FOLDER=video_upload
ARG SIGN_MODEL_FILE=MODEL_CHECKPOINT.pt
ARG SIGN_GLOSS2TEXT_FILE=GLOSS2TEXT_CHECKPOINT.pt

# Copy installed packages from builder (no pip cache or build tools in final image).
COPY --from=builder /usr/local/lib/python3.10/site-packages /usr/local/lib/python3.10/site-packages
COPY --from=builder /usr/local/bin /usr/local/bin

WORKDIR /app

# Copy provision_build.py before the model-download layer so that source-code
# edits don't invalidate the cached checkpoint download.
COPY provision_build.py ./

# Bake the checkpoints into the image at build time so production starts with no
# first-run network call. Public repo — no token needed.
RUN if [ "$INSTALL_MODELS" = "true" ]; then \
        SIGN_MODEL_REPO="$SIGN_MODEL_REPO" \
        SIGN_MODEL_FOLDER="$SIGN_MODEL_FOLDER" \
        SIGN_MODEL_FILE="$SIGN_MODEL_FILE" \
        SIGN_GLOSS2TEXT_FILE="$SIGN_GLOSS2TEXT_FILE" \
        HF_REVISION="$HF_REVISION" \
        python provision_build.py; \
    fi

# Copy the agent source (tests/.venv/assets/etc. excluded via .dockerignore).
COPY . .

# Production worker mode. `dev` is the hot-reload variant; `start` is for deployment.
CMD ["python", "agent.py", "start"]
