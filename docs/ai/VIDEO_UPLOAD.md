# Video Upload & Translation Feature

End-to-end reference for the asynchronous video-translation feature, tracing a single request across **frontend → Spring Boot backend → MinIO → RabbitMQ → Python Celery worker → callback → WebSocket**.

This document focuses on the **cross-service seam** — the contracts and timing that span service boundaries and live in no single codebase. For the ML internals (landmark extraction, models), see [`PIPELINE.md`](PIPELINE.md). For the worker's module layout, see [`ai/production/README.md`](../../ai/production/README.md).

---

## End-to-End Flow

```
 Browser                Spring Boot               MinIO   RabbitMQ        Celery Worker
   │ POST /api/translations  │                      │        │                 │
   │ (multipart video) ─────►│ validate + upload ──►│        │                 │
   │                         │ save DB (PROCESSING) │        │                 │
   │◄── 200 {id, PROCESSING} │                      │        │                 │
   │                         │ afterCommit publish ─────────►│ translation.queue
   │  (poll GET /{id})       │                      │        │ ──── consume ──►│
   │                         │                      │◄── download video ───────│
   │                         │                      │        │   run pipeline  │
   │                         │ POST /internal/.../complete (X-Worker-Secret) ◄─│
   │                         │ save DB (COMPLETED/FAILED)    │                 │
   │◄ STOMP /user/queue/translation/status ─ notify          │                 │
```

The upload call **returns immediately** with `PROCESSING`. The frontend then either polls `GET /api/translations/{id}` or waits for the STOMP notification (it stops polling once the WS message arrives).

---

## 1. Upload — `POST /api/translations`

`VideoTranslationController.translate()` → `VideoTranslationService.translate()`

- **Auth**: JWT required; uploader resolved from the authenticated principal's email.
- **Content type**: `multipart/form-data`.

| Param | Required | Notes |
| :--- | :--- | :--- |
| `video` | yes | The video file |
| `sourceLanguage` | yes | Sign-language code (must exist in `Language` table) |
| `targetLanguage` | yes | Spoken-language code (must exist) |
| `videoTitle` | no | Sanitised: HTML tags stripped, max 255 chars |

### File validation (`MinioStorageService.validateVideoFile`)
1. Non-empty.
2. Size ≤ **500 MB**.
3. Extension ∈ `{mp4, webm, mov, avi}`.
4. Client `Content-Type` ∈ `{video/mp4, video/webm, video/quicktime, video/x-msvideo}`.
5. **Magic-byte detection** via Apache Tika — the real content type must match an allowed video type (defeats renamed files).

### Storage
- Uploaded to MinIO bucket **`ishara-videos`** with object key:
  ```
  users/{userId}/videos/{uuid}.{extension}
  ```
- A `VideoTranslation` row is saved with `status = PROCESSING` and `videoPath = objectKey`.

### Response
Returns `ApiResponse<TranslationResponse>` immediately (`"Translation submitted"`). The job has **not** run yet.

---

## 2. Publish to RabbitMQ — publish-after-commit

`VideoTranslationService` registers a `TransactionSynchronization.afterCommit()` so the message is **only published after the DB transaction commits**. This guarantees the worker never sees a `translationId` that isn't yet persisted.

`TranslationProducer.sendTranslationRequest()` wraps the job in a **Celery v1** envelope and sends it via `RabbitTemplate` (JSON, `JacksonJsonMessageConverter`):

```jsonc
// CeleryMessage<TranslationMessage>
{
  "task": "ishara_worker.tasks.process_translation",
  "id":   "<random-uuid>",        // Celery task id
  "args": [],
  "kwargs": {                      // TranslationMessage
    "translationId":      123,
    "videoObjectKey":     "users/7/videos/<uuid>.mp4",
    "sourceLanguageCode": "...",
    "targetLanguageCode": "..."
  }
}
```

### Messaging topology (must match on both sides)

| Setting | Value | Backend (`RabbitMQConfig`) | Worker (`celery_app.py`) |
| :--- | :--- | :--- | :--- |
| Exchange | `translation.exchange` (direct) | ✓ | ✓ |
| Queue | `translation.queue` (durable) | ✓ | ✓ |
| Routing key | `translation.process` | ✓ | ✓ |
| Protocol | Celery **v1** | sets envelope shape | `task_protocol=1` |
| Serializer | JSON | `JacksonJsonMessageConverter` | `task_serializer="json"` |

> ⚠️ **Contract coupling**: the `task` name, the kwargs field names, and the exchange/queue/routing-key triple are a shared contract. Changing any of them requires updating **both** `RabbitMQConfig` / `TranslationProducer` (Java) **and** `celery_app.py` / `tasks.py` (Python).

---

## 3. Worker Processing

`tasks.process_translation(translationId, videoObjectKey, sourceLanguageCode, targetLanguageCode)` — the kwargs map by name onto the task signature.

1. Download the video from MinIO to a temp file.
2. Run the pipeline: `extract_features` → Conformer (glosses) → gloss-to-text (Arabic). See [`PIPELINE.md`](PIPELINE.md).
3. POST the result back (step 4).
4. **Always** delete the temp file in a `finally` block.

### Reliability settings (`celery_app.py`)
- `task_acks_late=True` — message is acked only **after** the task finishes (survives worker crash mid-job).
- `worker_prefetch_multiplier=1` — one job at a time per worker (GPU/CPU-safe).
- `task_soft_time_limit=300s`, `task_time_limit=360s` (overridable via `TASK_SOFT_LIMIT` / `TASK_HARD_LIMIT`).

### Retry semantics (`tasks.py`)
- `max_retries=3`, `default_retry_delay=30s`.
- `SoftTimeLimitExceeded` → retry with `countdown=60`.
- On any other exception, retry (countdown 30) until retries are exhausted, then post a **`FAILED`** callback.

---

## 4. Callback — `POST /internal/translations/{id}/complete`

`callback.post_callback()` (worker) → `TranslationCallbackController` → `TranslationCallbackService`.

- **Auth**: header **`X-Worker-Secret`** must equal the backend's `worker.secret` (`WORKER_SECRET` env). Mismatch → **403**. This endpoint is under `/internal/**`, not `/api/**`.
- **Body** (`TranslationCallback`):

```jsonc
{
  "status": "COMPLETED",            // or "FAILED"
  "translatedText": "انا اكتب",
  "glosses": ["انا", "كتابه"],
  "processingTimeMs": 8423,
  "errorMessage": null              // populated when status = FAILED
}
```

- `COMPLETED` → store `translatedText`, `glosses`, `processingTimeMs`; set status `COMPLETED`; clear error.
- Anything else → status `FAILED` with `errorMessage`.

---

## 5. Real-Time Notification (STOMP)

After saving, `TranslationCallbackService.notifyUser()` pushes the updated `TranslationResponse` to the uploader:

```
convertAndSendToUser(userEmail, "/queue/translation/status", response)
```

The client subscribes to **`/user/queue/translation/status`** (the principal is the JWT subject = email). On receipt, the frontend updates the UI and stops polling.

---

## Status Lifecycle

`TranslationStatus`: `PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`.

```
upload ─► PROCESSING ─► COMPLETED   (worker success)
              │
              └────────► FAILED ──► (retry) ──► PROCESSING ─► ...
```

> Note: the enum defines `PENDING`, but the upload path sets `PROCESSING` directly — `PENDING` is currently unused by this flow.

### Adjacent endpoints
| Endpoint | Purpose |
| :--- | :--- |
| `GET /api/translations/{id}` | Poll a single translation |
| `GET /api/translations/history` | Paginated history (filter by `status`, sortable) |
| `POST /api/translations/{id}/retry` | Re-enqueue a **FAILED** job (video already in MinIO — no re-upload) |
| `DELETE /api/translations/{id}` | Delete translation + its MinIO object |

---

## Failure Modes & Where They Surface

| Failure | Surfaced as | Notes |
| :--- | :--- | :--- |
| Invalid/oversized/spoofed file | `400` at upload | Rejected before MinIO/DB write |
| Unknown language code | `404` at upload | `Language` lookup |
| Worker exception / bad video | `FAILED` callback → DB + WS | After ≤3 retries |
| Job exceeds time limit | Soft-limit retry, then `FAILED` | 300s soft / 360s hard |
| Wrong/missing worker secret | `403` on callback | DB not updated; investigate `WORKER_SECRET` parity |
| Worker can't reach backend | Callback raises, logged | Job result lost unless re-driven |

---

## Configuration Parity Checklist

These values must agree across `docker-compose.yml`, the backend `application.yml`/env, and the worker `config.py`:

- `WORKER_SECRET` — backend `worker.secret` **=** worker `WORKER_SECRET`.
- MinIO bucket `ishara-videos`, plus endpoint / access / secret keys.
- RabbitMQ exchange `translation.exchange`, queue `translation.queue`, routing key `translation.process`.
- Celery task name `ishara_worker.tasks.process_translation`.

### Model weights provisioning

The Conformer and gloss-to-text checkpoints are **not in git**. They are fetched from the public
Hugging Face repo `A-m-r/GP_Ishara_models` (`video_upload/`):

- **Local worker:** `config.py` downloads them into `ai/production/assets/video_upload/` on the first run (cached afterwards).
- **Docker:** baked into the image at **build time** — no runtime download, survives restart and recreation.
- Version floats on `HF_REVISION=main`; pin to a commit SHA (env, or `--build-arg HF_REVISION=<sha>`) for reproducibility.

See [`../../ai/production/assets/README.md`](../../ai/production/assets/README.md).
