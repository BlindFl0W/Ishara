# Ishara — System Architecture

AI-powered Arabic Sign Language translator that converts video gestures into text in real-time, bridging communication gaps for individuals with hearing and speech impairments.

---

## Tech Stack

| Layer             | Technology                                      |
|-------------------|------------------------------------------------|
| Frontend          | Vite 7 + React 19 + TypeScript + Tailwind CSS v4 |
| Backend           | Spring Boot 4, Java 21, Maven                   |
| Database          | PostgreSQL 18                                   |
| Object Storage    | MinIO (S3-compatible)                           |
| Message Broker    | RabbitMQ 4                                      |
| Real-time         | WebSocket / STOMP (in-memory Simple Broker)     |
| Auth              | JWT (jjwt 0.12.5, HS512)                       |
| AI/ML             | Python, PyTorch, MediaPipe, Conformer + Transformer |
| Container Runtime | Docker + Docker Compose                         |

---

## High-Level Data Flow

```
┌─────────────┐         ┌──────────────┐         ┌───────────────┐
│   Browser    │ ──REST──▶  Spring Boot │ ──JPA───▶  PostgreSQL   │
│  (React SPA) │ ──WS────▶  (port 8080) │ ──SDK───▶  MinIO        │
│              │◀──STOMP──│             │ ──AMQP──▶  RabbitMQ     │
└─────────────┘         └──────────────┘         └───────────────┘
                                                        │
                                                 ┌──────▼───────┐
                                                 │  AI Service   │
                                                 │  (Python)     │
                                                 │  Conformer +  │
                                                 │  Transformer  │
                                                 └──────────────┘
```

---

## Service Map (Docker Compose)

All five services run on a single Docker bridge network (`backend-network`).

| Service    | Container Name     | Image                  | Ports              | Purpose                        |
|------------|-------------------|------------------------|--------------------|--------------------------------|
| `postgres` | `postgres-db`      | `postgres:18-alpine`   | `5432:5432`        | Primary relational database    |
| `minio`    | `minio-storage`    | `minio/minio`          | `9000, 9001`       | Video/file object storage      |
| `rabbitmq` | `rabbitmq-broker`  | `rabbitmq:4-management`| `5672, 15672`      | Async translation job queue    |
| `backend`  | `spring-backend`   | Custom (Dockerfile)    | `8080:8080`        | REST API + WebSocket server    |
| `frontend` | `ishara-frontend`  | Custom (Dockerfile)    | `80:80`            | Nginx serving React SPA        |

### Network Topology

```
Browser → http://localhost (port 80)
              │
           Nginx (frontend container)
              ├── /api/*  →  backend:8080
              ├── /ws     →  backend:8080 (WebSocket upgrade)
              └── /*      →  serves React SPA (index.html)
                                │
                             backend:8080
                              ├── postgres:5432
                              ├── minio:9000
                              └── rabbitmq:5672
```

The frontend (Nginx on port 80) is the **only public-facing entry point** — it reverse-proxies API and WebSocket traffic to the backend internally.

---

## Communication Patterns

### 1. REST API (HTTP)
Used for: CRUD operations, authentication, meeting management, translation submission.

- All endpoints are under `/api/` prefix
- Wrapped in `ApiResponse<T>` envelope: `{ success, message, data, timestamp }`
- JWT Bearer token in `Authorization` header

### 2. WebSocket / STOMP (Real-time)
Used for: Meeting events, WebRTC signaling, chat, media state changes.

- Endpoint: `/ws` (raw WebSocket) or `/ws-sockjs` (SockJS fallback)
- JWT passed as STOMP CONNECT header
- Topic layout:
  - `/topic/meeting/{code}/events` — broadcast (join, leave, media state)
  - `/topic/meeting/{code}/chat` — broadcast chat messages
  - `/user/queue/meeting/signal` — private WebRTC signals (offer/answer/ICE)
  - `/user/queue/errors` — per-user error messages

### 3. RabbitMQ & Python Celery (Async Processing)
Used for: Video translation pipeline (upload → process → complete).

- Queue: `translation.queue`
- `TranslationProducer` publishes job in Celery v1 protocol format to RabbitMQ after video upload
- Python Celery worker consumes the task, executes inference, and reports completion back to the backend via REST callback
- Results are updated in the database and a WebSocket notification is dispatched to the user

---

## Translation Pipeline

```
1. User uploads video       →  POST /api/translations (multipart)
2. Backend saves to MinIO   →  Object key: users/{userId}/videos/{uuid}.{extension}
3. DB record created        →  status = PROCESSING
4. Published to RabbitMQ    →  CeleryMessage wrapper containing TranslationMessage
5. Celery Worker consumes   →  runs Python ML models on the video from MinIO
6. Worker posts callback    →  POST /internal/translations/{id}/complete (secured via secret header)
7. DB record updated        →  status = COMPLETED, translatedText + glosses stored
8. WebSocket notification   →  notifies user of job completion
9. Frontend receives WS     →  updates UI (stops polling)
```


---

## WebRTC Meeting Architecture

Ishara uses a **mesh topology** for WebRTC — each participant creates a direct peer connection to every other participant. The backend acts only as a **signaling relay**, never touching media streams.

```
Participant A ──────── Participant B
      ╲                    ╱
       ╲                  ╱
        ╲                ╱
         Participant C

Signaling flows through the backend (STOMP).
Media flows directly peer-to-peer.
```

- **Max participants**: 10 (mesh works well up to ~10 peers)
- **ICE servers**: Google public STUN servers (configurable via `application.yml`)
- **Session tracking**: STOMP session ID linked to `MeetingParticipant.sessionId` for auto-leave on disconnect

---

## Infrastructure Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Object storage | MinIO over S3 | Self-hosted, S3-compatible, no cloud dependency for dev/staging |
| Message broker | RabbitMQ over Kafka | Simpler for task queues; no event streaming needed |
| WebRTC topology | Mesh over SFU | Simpler, no media server needed for ≤10 participants |
| WS broker | Simple (in-memory) over RabbitMQ STOMP | Sufficient for single-instance; upgrade if horizontally scaling |
| DB schema | Hibernate `ddl-auto: update` | Fast iteration for development; migrate to Flyway for production |
| Frontend proxy | Nginx reverse proxy | Single entry point; handles SPA routing, API proxy, WS upgrade |
| HTTP version | HTTP/1.1 (HTTP/2 disabled) | WebSocket uses HTTP/1.1 Upgrade mechanism, incompatible with HTTP/2 without TLS |

---

## Environment Variables

Defined in root `.env` file, consumed by `docker-compose.yml`:

| Variable            | Used By      | Purpose                           |
|---------------------|-------------|-----------------------------------|
| `POSTGRES_DB`       | PostgreSQL   | Database name                     |
| `POSTGRES_USER`     | PostgreSQL   | Database username                 |
| `POSTGRES_PASSWORD` | PostgreSQL   | Database password                 |
| `JWT_SECRET`        | Backend      | Base64-encoded HMAC key for JWT   |
| `MINIO_ACCESS_KEY`  | MinIO, Backend | MinIO root user / access key   |
| `MINIO_SECRET_KEY`  | MinIO, Backend | MinIO root password / secret   |
| `RABBITMQ_USER`     | RabbitMQ, Backend | RabbitMQ default user        |
| `RABBITMQ_PASS`     | RabbitMQ, Backend | RabbitMQ default password    |

Backend also uses local env vars (`DB_URL`, `DB_USER`, `DB_PASS`) for non-Docker runs — see `application.yml`.
