# Sign agent — standalone LiveKit Agents worker.
#
# Default build is the lean mock image (no torch). To bake in the real model deps, build
# with `--build-arg INSTALL_MODELS=true` and run with SIGN_BACKEND=model.
# Model weights are pulled at first use, not baked into the image.
FROM python:3.12-slim

WORKDIR /app

ARG INSTALL_MODELS=false

# Install deps first so the layer is cached across source edits.
COPY requirements.txt requirements-model.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && if [ "$INSTALL_MODELS" = "true" ]; then pip install --no-cache-dir -r requirements-model.txt; fi

# Copy the agent source (tests/.venv/etc. excluded via .dockerignore).
COPY . .

# Production worker mode. `dev` is the hot-reload variant; `start` is for deployment.
CMD ["python", "agent.py", "start"]
