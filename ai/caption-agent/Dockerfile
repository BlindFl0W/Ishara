# Caption agent — standalone LiveKit Agents worker.
#
# Default build bakes in the real ASR model deps AND the checkpoints (run with
# ASR_BACKEND=model). For the lean mock image (no torch/NeMo) build with
# `--build-arg INSTALL_MODELS=false`.

# ── Stage 1: builder ─────────────────────────────────────────────────────────
FROM python:3.10-slim AS builder

WORKDIR /install

ARG INSTALL_MODELS=true

COPY requirements.txt requirements-model.txt ./

# Install base deps; optionally add torch + model deps for the full ASR image.
RUN pip install --no-cache-dir -r requirements.txt \
    && if [ "$INSTALL_MODELS" = "true" ]; then \
         pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
         && pip install --no-cache-dir -r requirements-model.txt --extra-index-url https://download.pytorch.org/whl/cpu; \
       fi

# ── Stage 2: runtime ─────────────────────────────────────────────────────────
FROM python:3.10-slim

ARG INSTALL_MODELS=true
ARG NEMO_MODEL_ID=NAMAA-Space/EgypTalk-ASR-v2
ARG NEMO_MODEL_FILE=asr-egyptian-nemo-v2.0.nemo
ARG WHISPER_MODEL_SIZE=base.en
ARG HF_REVISION=main

# Copy installed packages from builder (no pip cache or build tools in final image).
COPY --from=builder /usr/local/lib/python3.10/site-packages /usr/local/lib/python3.10/site-packages
COPY --from=builder /usr/local/bin /usr/local/bin

WORKDIR /app

# Copy provision scripts before the model-download layer so that source-code
# edits don't invalidate the cached checkpoint download.
COPY provision.py provision_build.py ./

# Bake the checkpoints into the image at build time so production starts with no
# first-run network call. Public repos — no token needed.
RUN if [ "$INSTALL_MODELS" = "true" ]; then \
        NEMO_MODEL_ID="$NEMO_MODEL_ID" \
        NEMO_MODEL_FILE="$NEMO_MODEL_FILE" \
        WHISPER_MODEL_SIZE="$WHISPER_MODEL_SIZE" \
        HF_REVISION="$HF_REVISION" \
        python provision_build.py; \
    fi

# Copy the rest of the agent source (tests/.venv/assets/etc. excluded via .dockerignore).
COPY . .

# Production worker mode. `dev` is the hot-reload variant; `start` is for deployment.
CMD ["python", "agent.py", "start"]
