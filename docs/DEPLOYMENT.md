# Ishara — DigitalOcean Deployment Guide

> Complete walkthrough for deploying the Ishara application to a DigitalOcean
> Droplet using Docker Compose, Nginx reverse proxy, DuckDNS, and Let's Encrypt
> HTTPS.

---

## Prerequisites

| Item                   | Details                                                    |
| ---------------------- | ---------------------------------------------------------- |
| DigitalOcean Droplet   | Ubuntu (any recent LTS), with a public IP and root password |
| Local machine          | Windows with PowerShell (built-in SSH client)              |
| Domain (free)          | DuckDNS subdomain (e.g. `ishara-app.duckdns.org`)         |
| Project code           | The `Ishara` project folder on your local machine          |

---

## Step 1 — Connect to the Server (SSH)

From a **PowerShell** window on your Windows machine:

```bash
ssh root@<YOUR_DROPLET_IP>
```

- First-time connection: type `yes` when asked about the ECDSA key fingerprint.
- Enter the droplet password (nothing shows on screen while typing — this is normal).
- Success: your prompt changes to something like `root@ubuntu:~#`.

---

## Step 2 — Install Docker & Docker Compose

Run these commands **on the server**:

```bash
# Update system packages
sudo apt update && sudo apt upgrade -y

# Download Docker install script
curl -fsSL https://get.docker.com -o get-docker.sh

# Install Docker + Docker Compose plugin
sudo sh get-docker.sh

# Verify
docker --version
docker compose version
```

> **Note:** If a pink/purple screen appears asking which services to restart,
> just press **Enter** to accept the defaults.

---

## Step 3 — Transfer the Code

### Option A: SCP (copy directly from your Windows machine)

Open a **second PowerShell window** (keep the SSH window open):

```bash
scp -r "E:\Eng\Graduation Project\Ishara" root@<YOUR_DROPLET_IP>:/root/ishara
```

### Option B: Git Clone (if repo is online)

**Public repo:**
```bash
git clone <YOUR_REPO_URL> /root/ishara
```

**Private repo** — use a Personal Access Token (PAT):
1. GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic).
2. Generate a token with the `repo` scope.
3. Clone using the token:
   ```bash
   git clone https://github.com/YourUsername/YourRepo.git /root/ishara
   # Username: your GitHub username
   # Password: paste the PAT (not your GitHub password)
   ```

---

## Step 4 — Configure Environment Variables

### 4.1 Create/edit the `.env` file on the server

```bash
cd /root/ishara
nano .env
```

### 4.2 Critical variables to change for production

| Variable                  | Local Value                  | Production Value                              |
| ------------------------- | ---------------------------- | --------------------------------------------- |
| `LIVEKIT_NODE_IP`         | `192.168.1.x` (LAN IP)      | Your Droplet's **public IP address**          |
| `MINIO_EXTERNAL_ENDPOINT` | `http://localhost:9000`      | `https://ishara-app.duckdns.org`              |
| `LIVEKIT_EXTERNAL_URL`    | *(not set)*                  | `wss://ishara-app.duckdns.org`                |
| `VITE_WS_URL`             | *(not set)*                  | `wss://ishara-app.duckdns.org/ws`             |

### 4.3 Security — change default passwords

For a public server, change these to long random strings:

| Variable              | Default        | Action                                   |
| --------------------- | -------------- | ---------------------------------------- |
| `POSTGRES_PASSWORD`   | `change_me`    | Set a strong password                    |
| `MINIO_ACCESS_KEY`    | `minioadmin`   | Change to a unique key                   |
| `MINIO_SECRET_KEY`    | `minioadmin`   | Change to a unique secret                |
| `RABBITMQ_USER`       | `guest`        | Change username                          |
| `RABBITMQ_PASS`       | `guest`        | Change password                          |
| `LIVEKIT_API_KEY`     | `devkey`       | Change key                               |
| `LIVEKIT_API_SECRET`  | `secret`       | Change secret                            |
| `JWT_SECRET`          | —              | Generate: `openssl rand -base64 64`      |
| `WORKER_SECRET`       | —              | Generate: `openssl rand -base64 64`      |

> **Important:** If you change `RABBITMQ_USER` / `RABBITMQ_PASS`, make sure
> `RABBITMQ_URL` uses the matching credentials.

Save the file: `CTRL+X` → `Y` → `Enter`.

---

## Step 5 — Build & Run the Application

### 5.1 Free up port 80 for Nginx

Edit `docker-compose.yml` on the server:

```bash
nano docker-compose.yml
```

Find the `frontend:` service and change its port mapping:

```yaml
# BEFORE
ports:
  - "80:80"

# AFTER
ports:
  - "3000:80"
```

Save the file.

### 5.2 Start all containers

```bash
cd /root/ishara
docker compose up -d --build
```

> This takes several minutes on first run (downloading base images, building
> custom services, etc.).

### 5.3 Verify

```bash
# Check container status — all should say "Up"
docker compose ps

# Watch logs (Ctrl+C to stop)
docker compose logs -f
```

---

## Step 6 — Setup DuckDNS (Free Domain)

1. Go to [duckdns.org](https://www.duckdns.org/) and sign in.
2. Add a new domain (e.g. `ishara-app`).
3. Set the **current IP** to your Droplet's public IP address.
4. Click **update ip**.

Your domain `ishara-app.duckdns.org` now points to your server.

---

## Step 7 — Setup Nginx & HTTPS (Let's Encrypt)

### 7.1 Install Nginx & Certbot

```bash
sudo apt update
sudo apt install nginx certbot python3-certbot-nginx -y
```

### 7.2 Create the Nginx configuration

```bash
sudo nano /etc/nginx/sites-available/ishara
```

Paste the following (replace `ishara-app.duckdns.org` with your actual domain):

```nginx
server {
    listen 80;
    server_name ishara-app.duckdns.org;

    # Frontend (React/Vite)
    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }

    # Spring Boot Backend API
    location /api/ {
        proxy_pass http://localhost:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    # Spring Boot WebSockets
    location /ws {
        proxy_pass http://localhost:8080/ws;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
    }

    # LiveKit WebRTC signaling
    location /rtc {
        proxy_pass http://localhost:7880;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
    }

    # LiveKit API (Twirp RPC)
    location /twirp {
        proxy_pass http://localhost:7880;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
    }

    # MinIO object storage (video uploads/downloads)
    location /ishara-videos/ {
        proxy_pass http://localhost:9000;
        proxy_set_header Host $http_host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 500M;
    }
}
```

### 7.3 Enable the site

```bash
# Remove default Nginx page
sudo rm /etc/nginx/sites-enabled/default

# Enable Ishara config
sudo ln -s /etc/nginx/sites-available/ishara /etc/nginx/sites-enabled/

# Test config for typos
sudo nginx -t

# Restart Nginx
sudo systemctl restart nginx
```

### 7.4 Get the SSL certificate

```bash
sudo certbot --nginx -d ishara-app.duckdns.org
```

- Enter your email address when asked.
- Accept the terms of service.
- Choose to **redirect** HTTP → HTTPS (recommended).

If Certbot cannot auto-install (server_name mismatch), fix the domain in
`/etc/nginx/sites-available/ishara` and run:

```bash
sudo certbot install --cert-name ishara-app.duckdns.org
```

> Certbot auto-renews the certificate. No manual renewal needed.

---

## Step 8 — Open the Firewall (if applicable)

If `ufw` is enabled on the server:

```bash
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 7881/tcp    # LiveKit RTC
sudo ufw allow 7882/udp    # LiveKit UDP media
```

---

## Code Changes Made for Production

The following files were modified to support production deployment:

### `docker-compose.yml`

- Added `LIVEKIT_EXTERNAL_URL: ${LIVEKIT_EXTERNAL_URL:-}` to the backend
  service environment so Spring Boot can tell browsers the correct secure
  WebSocket URL for LiveKit.
- Changed `VITE_WS_URL: ws://localhost/ws` → `VITE_WS_URL: ${VITE_WS_URL:-ws://localhost/ws}` so it can be overridden via `.env` for production builds.

### `backend/.../LiveKitService.java`

- Added a `livekit.external-url` property (`@Value`).
- `getClientUrl()` now returns `LIVEKIT_EXTERNAL_URL` if set, otherwise
  falls back to the original `ws://localhost:7880` derivation for local dev.

### `backend/.../application.yml`

- Added `external-url: ${LIVEKIT_EXTERNAL_URL:}` under the `livekit:` config
  block.

### `.env.example`

- Added documentation and placeholder entries for `LIVEKIT_EXTERNAL_URL` and
  `VITE_WS_URL`.

---

## Quick Reference — Useful Server Commands

```bash
# Start all containers
docker compose up -d

# Rebuild and restart a specific service
docker compose up -d --build backend

# View logs (all services)
docker compose logs -f

# View logs (single service)
docker compose logs -f backend

# Stop everything
docker compose down

# Stop and remove volumes (⚠️ deletes database data!)
docker compose down -v

# Check container status
docker compose ps

# Restart Nginx after config changes
sudo systemctl restart nginx

# Renew SSL certificate manually (usually auto-renews)
sudo certbot renew
```

---

## Troubleshooting

### `WARN: The "USERPROFILE" variable is not set`

Harmless. `USERPROFILE` is a Windows-only variable. On Linux, the HuggingFace
cache defaults to `/.cache/huggingface`. No action needed.

### `strict-origin-when-cross-origin` on video upload

Your `MINIO_EXTERNAL_ENDPOINT` is still pointing to `http://localhost:9000`.
Update it to `https://ishara-app.duckdns.org` and restart the backend.

### `strict-origin-when-cross-origin` on LiveKit (`/rtc/v1/validate`)

Your `LIVEKIT_EXTERNAL_URL` is not set or still points to localhost. Set it to
`wss://ishara-app.duckdns.org` and make sure the `/rtc` and `/twirp` Nginx
location blocks are in place.

### `ws://localhost/ws` WebSocket connection fails

The frontend was built with a hardcoded `ws://localhost/ws`. Set
`VITE_WS_URL=wss://ishara-app.duckdns.org/ws` in `.env` and rebuild the
frontend: `docker compose build --no-cache frontend && docker compose up -d frontend`.

### Docker build times out downloading Python packages

The server's internet connection may be slow. Retry the build — Docker will
resume from where it left off thanks to layer caching:
```bash
docker compose build caption-agent
```
