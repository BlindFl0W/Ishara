# Running the stack

Two configurations, selected by which env file and compose files you pass.

## Dev (local)

Uses the default root **`.env`** (git-ignored, per-machine — keep it on dev values) plus the
base `docker-compose.yml` (which already wires `nginx.dev.conf` and `livekit.dev.yaml`):

```bash
docker compose up -d --build
```

App entrypoint: <http://localhost>. Other consoles: backend `:8080`, Adminer `:8081`,
MinIO `:9001`, RabbitMQ `:15672`, LiveKit `:7880`.

## Prod

Needs **both** the prod override file and `--env-file .env.prod`. The override flips nginx and
LiveKit to their prod configs and adds 443/TLS; `--env-file` alone only swaps `${VAR}` values and
would leave you on the dev nginx/LiveKit:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

## How env selection works

- Every service reads its config via `${VAR}` interpolation, so the selected env file controls the
  **entire** stack (backend, frontend, livekit, postgres, ai-worker).
- The root **`.env`** is the silent default for any command without `--env-file`. Keep it on dev
  values so plain `docker compose ...` stays correct.
- `--env-file .env.prod` replaces `.env` for that command only.

## Switching env on the same machine: flush the presigned-URL cache

MinIO presigned URLs (avatars, videos) are signed against `MINIO_EXTERNAL_ENDPOINT` and **cached in
Redis for ~50 min**. The `redis-livekit` container outlives backend restarts, so after switching
dev↔prod the backend will keep serving URLs signed against the *old* host → images/videos fail to
load. Flush only the affected keys (never `FLUSHALL` — Redis is shared with LiveKit):

```bash
docker exec redis-livekit sh -lc 'redis-cli --scan --pattern "presignedUrls::*" | xargs -r -n1 redis-cli del'
```

This is only relevant when you run dev and prod on the **same** machine. Separate machines each have
their own Redis and never collide.

## Teardown

```bash
docker compose down            # stop containers, keep volumes
docker compose down -v         # stop and wipe all volumes (Postgres, MinIO, etc.)
```
