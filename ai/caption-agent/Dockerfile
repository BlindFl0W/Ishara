# Caption agent — standalone LiveKit Agents worker.
#
# Default build is the lean mock image (no torch/NeMo). To bake in the real ASR model deps, build
# with `--build-arg INSTALL_MODELS=true` (or set the compose build arg) and run with
# ASR_BACKEND=model. The model weights themselves are pulled from HuggingFace at first use, not
# baked into the image.
FROM python:3.10-slim

WORKDIR /app

ARG INSTALL_MODELS=false

# Install deps first so the layer is cached across source edits.
COPY requirements.txt requirements-model.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && if [ "$INSTALL_MODELS" = "true" ]; then \
         pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
         && pip install --no-cache-dir -r requirements-model.txt; \
    fi

# Copy the agent source (tests/.venv/etc. excluded via .dockerignore).
COPY . .

# Production worker mode. `dev` is the hot-reload variant; `start` is for deployment.
CMD ["python", "agent.py", "start"]
