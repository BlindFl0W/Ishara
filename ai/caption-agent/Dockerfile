# Mock caption agent — standalone LiveKit Agents worker.
# Mock-only image: no torch/NeMo weights (real models arrive in a later plan).
FROM python:3.12-slim

WORKDIR /app

# Install deps first so the layer is cached across source edits.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy the agent source (tests/.venv/etc. excluded via .dockerignore).
COPY . .

# Production worker mode. `dev` is the hot-reload variant; `start` is for deployment.
CMD ["python", "agent.py", "start"]
