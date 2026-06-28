# summary-agent

Generates AI summaries of ended meetings. A standalone RabbitMQ consumer (not a LiveKit agent and
not Celery): the backend publishes one job per ended meeting with the whole transcript inline, the
worker summarizes it, and POSTs the result back.

## Flow

```
backend (meeting ENDED, summary enabled)
   └─ assembles captions(ASR+SLR) + chat → SummaryMessage → summary.queue (RabbitMQ)
        └─ summary-agent: summarize() → POST /internal/meetings/{code}/summary  (X-Worker-Secret)
             └─ backend: save Summary(COMPLETED) + email attendees
```

The transcript travels inside the message, so the worker needs **no** database or MinIO access.

## Backends (`SUMMARY_BACKEND`)

- `mock` (default) — deterministic placeholder; no model download or heavy deps. This is the demo
  path and matches the caption-agent's `ASR_BACKEND=mock` convention.
- `model` — converts each segment to the host-chosen target language (per its own source language:
  Egyptian speech → normalize to MSA; English ↔ Arabic translate; sign output is already MSA), then
  runs the Qwen map-reduce pipeline in `ai/models/summarization of content/`.

## Run locally

```bash
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt          # mock
.venv/Scripts/python.exe -m pip install -r requirements-model.txt    # + real model
.venv/Scripts/python.exe agent.py
```

## Run in Docker

Opt in via the `summary` profile (mock by default):

```bash
docker compose --profile summary up --build
```

The bundled image is **mock-only**. For `model` mode in a container you must also make the
`ai/models/summarization of content/` pipeline available (mount it, or build a dedicated image with
a wider context) and install `requirements-model.txt`; the easiest path during development is to run
`SUMMARY_BACKEND=model python agent.py` on the host.

## Env vars

| Var | Default | Purpose |
|---|---|---|
| `RABBITMQ_URL` | `amqp://guest:guest@localhost:5672//` | broker connection |
| `SPRING_URL` | `http://localhost:8080` | backend callback base |
| `WORKER_SECRET` | `dev-worker-secret` | must match the backend |
| `SUMMARY_BACKEND` | `mock` | `mock` or `model` |
| `SUMMARIZATION_DIR` | `../models/summarization of content` | pipeline location (model mode) |

The `SUMMARY_*` exchange/queue/DLQ names default to match `RabbitMQConfig` on the backend.
