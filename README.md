# Ishara

AI-powered sign language translator — converts video gestures into text or speech in real-time, bridging communication gaps for individuals with hearing and speech impairments.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Vite + React 19 + TypeScript + Tailwind CSS v4 |
| Backend | Spring Boot 3, Java 21, Maven |
| Database | PostgreSQL 18 |
| Object storage | MinIO |
| Message broker | RabbitMQ 4 |
| Real-time | WebSocket / STOMP |
| Auth | JWT |
| Container runtime | Docker + Docker Compose |

---

## Project Structure

```
Ishara/
├── docker-compose.yml       # Full-stack orchestration (all services)
├── .env                     # Secrets — never commit this file
├── ai/                      # ML models, datasets, demos
├── backend/
│   └── ishara-back/         # Spring Boot API
│       ├── Dockerfile
│       └── .dockerignore
└── frontend/
    └── ishara-front/        # Vite + React SPA
        ├── Dockerfile
        ├── nginx.conf
        └── .dockerignore
```

---

## Running with Docker (recommended)

### Prerequisites
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) installed and running

### 1. Set up environment variables

Create a `.env` file in the **project root** (`Ishara/.env`):

```env
# PostgreSQL
POSTGRES_DB=ishara
POSTGRES_USER=postgres
POSTGRES_PASSWORD=change_me

# JWT — generate a secure value with: openssl rand -base64 64
JWT_SECRET=

# MinIO
MINIO_ACCESS_KEY=minioadmin
MINIO_SECRET_KEY=minioadmin

# RabbitMQ
RABBITMQ_USER=guest
RABBITMQ_PASS=guest
```

### 2. Start all services

```bash
docker compose up -d --build
```

### 3. Access the application

| Service | URL |
|---|---|
| **App (frontend)** | http://localhost |
| Spring Boot API | http://localhost:8080 |
| MinIO console | http://localhost:9001 |
| RabbitMQ management | http://localhost:15672 |

### Stop all services

```bash
docker compose down
```

To also delete all persisted data (database, storage, queues):

```bash
docker compose down -v
```

---

## Running Locally (without Docker)

### Backend

Requires Java 21 and a running PostgreSQL instance.

```bash
cd backend/ishara-back
./mvnw spring-boot:run
```

### Frontend

```bash
cd frontend/ishara-front
npm install
npm run dev
```

The frontend dev server runs on `http://localhost:5173` and proxies `/api` and `/ws` to the backend at `http://localhost:8080`.

---

## Docker Architecture

All five services run on a single Docker bridge network (`backend-network`). The frontend (Nginx on port 80) is the only public-facing entry point — it proxies API and WebSocket traffic to the backend internally.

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
