# 🚀 Linux VPS Deployment Guide

This guide provides step-by-step instructions to deploy the application (React frontend, Spring Boot backend, PostgreSQL database, MinIO object storage, and RabbitMQ message broker) on a Linux VPS using Docker Compose. It is written to support both **Windows** and **Linux/macOS** local environments and assumes no prior familiarity with the Linux terminal.

---

## 📋 Table of Contents
1. [Linux Terminal Quick Start & Shortcuts](#1-linux-terminal-quick-start--shortcuts)
2. [Connect to Your VPS with a Password & Set Up SSH Keys](#2-connect-to-your-vps-with-a-password--set-up-ssh-keys)
3. [Initial Connection & Package Update (Root)](#3-initial-connection--package-update-root)
4. [Create a Non-Root Deploy User with Sudo & SSH Keys](#4-create-a-non-root-deploy-user-with-sudo--ssh-keys)
5. [Configure UFW Firewall](#5-configure-ufw-firewall)
6. [Install Docker Engine & Docker Compose](#6-install-docker-engine--docker-compose)
7. [Create a DuckDNS Subdomain](#7-create-a-duckdns-subdomain)
8. [Install Certbot with DuckDNS Plugin & Fetch SSL Certificate](#8-install-certbot-with-duckdns-plugin--fetch-ssl-certificate)
9. [Generate DH Parameters & Download SSL Options](#9-generate-dh-parameters--download-ssl-options)
10. [Install Nginx & Configure the SSL Reverse Proxy](#10-install-nginx--configure-the-ssl-reverse-proxy)
11. [Package, Transfer, and Extract Project Code](#11-package-transfer-and-extract-project-code)
12. [Prepare Environment Configurations & Boot Stack](#12-prepare-environment-configurations--boot-stack)
13. [Troubleshooting & Maintenance Commands](#13-troubleshooting--maintenance-commands)

---

## 1. Linux Terminal Quick Start & Shortcuts

If you are new to the Linux terminal, here are the most important shortcuts and commands to help you navigate comfortably.

### Key Terminal Shortcuts
*   **Cancel / Interrupt a running command:** `Ctrl + C` (Stops the active process immediately).
*   **Paste copied text into the terminal:** 
    *   **Windows (PowerShell/CMD):** Right-click or press `Ctrl + V`.
    *   **Linux/macOS Terminal:** `Ctrl + Shift + V` or right-click.
*   **Clear the screen:** `Ctrl + L` or type `clear` and press `Enter`.
*   **Autocomplete file or path names:** Press the `Tab` key while typing.
*   **Cycle through previous commands:** Press the Up Arrow `↑` or Down Arrow `↓` keys.
*   **Execute command with admin/root privileges:** Prefix the command with `sudo` (e.g., `sudo apt update`).

### Editing Files with Nano
`nano` is a simple terminal text editor. When you run `sudo nano filename`:
*   **Move cursor:** Use arrow keys (`↑`, `↓`, `←`, `→`).
*   **Save changes (Write Out):** Press `Ctrl + O`, then press `Enter` to confirm the filename.
*   **Exit Nano:** Press `Ctrl + X` (if you have unsaved changes, press `Y` to save and `Enter` to confirm, or `N` to discard).
*   **Search for text:** Press `Ctrl + W`, type the text, and press `Enter`.

---

## 2. Connect to Your VPS with a Password & Set Up SSH Keys

> **Why this section matters:** Most VPS providers without a dashboard will give you a root password by email when your server is first created. You will use that password for the first login only, then immediately switch to SSH key authentication — which is far more secure and means you will never need to type a password to log in again.

### Step 2.1: First Login Using Your VPS Password

Open your local terminal and connect using the root password emailed to you by your provider:

```bash
ssh root@your_vps_ip
```

When prompted `Are you sure you want to continue connecting (yes/no)?`, type **`yes`** and press `Enter`. Then enter the root password when prompted (note: characters will not appear as you type — this is normal).

### Step 2.2: Generate an SSH Key Pair on Your Local Machine

> **Why:** SSH keys work like a lock and key — your server holds the lock (public key), and only your machine has the matching key (private key). Once set up, no password is ever needed and brute-force attacks become impossible.

Open a **new local terminal window** (do not close your server connection) and run:

*   **💻 Windows (PowerShell)**
    ```powershell
    ssh-keygen -t ed25519 -C "your_email@example.com"
    ```
    Press `Enter` to accept the default file location (`C:\Users\YourUser\.ssh\id_ed25519`). You can optionally set a passphrase or press `Enter` twice to leave it blank.

*   **🐧 Linux / macOS**
    ```bash
    ssh-keygen -t ed25519 -C "your_email@example.com"
    ```

### Step 2.3: Copy Your Public Key to the Server

*   **💻 Windows (PowerShell)**
    ```powershell
    # Print your public key, then copy the output
    Get-Content ~\.ssh\id_ed25519.pub
    ```
    Copy the entire output line (starts with `ssh-ed25519`). Then, back in your **server terminal**, run:
    ```bash
    mkdir -p ~/.ssh
    echo "PASTE_YOUR_PUBLIC_KEY_HERE" >> ~/.ssh/authorized_keys
    chmod 700 ~/.ssh
    chmod 600 ~/.ssh/authorized_keys
    ```

*   **🐧 Linux / macOS**
    This single command copies your key directly to the server (it will ask for your password once):
    ```bash
    ssh-copy-id root@your_vps_ip
    ```

### Step 2.4: Verify Key-Based Login Works

Open a **new terminal window** and confirm you can connect without a password:
```bash
ssh root@your_vps_ip
```
If you connect without being prompted for a password, key-based authentication is working. You can now continue all steps from this connection.

---

## 3. Initial Connection & Package Update (Root)

> **Why:** Before doing anything else, you should update the server's package list and upgrade any outdated software. Unpatched packages are one of the most common ways servers get compromised.

### Step 3.1: Update System Packages
```bash
sudo apt update && sudo apt upgrade -y
```

---

## 4. Create a Non-Root Deploy User with Sudo & SSH Keys

> **Why:** Running services directly as `root` is dangerous — one mistake or exploited vulnerability gives an attacker full control of the server. A limited `deploy` user can still run admin commands via `sudo` when needed, but isn't root by default.

### Step 4.1: Add User `deploy`
```bash
sudo adduser deploy
```
*(Enter a strong password for this user and press `Enter` to skip the optional details)*

### Step 4.2: Grant Sudo (Admin) Access
```bash
sudo usermod -aG sudo deploy
```

### Step 4.3: Copy SSH Keys from Root to Deploy User
We need to copy the public SSH key you just set up into the `deploy` user's home directory so you can log in as `deploy` directly.
```bash
# Create the SSH directory for the deploy user
sudo mkdir -p /home/deploy/.ssh

# Copy the authorized keys list from root
sudo cp /root/.ssh/authorized_keys /home/deploy/.ssh/

# Correct ownership and file permissions
sudo chown -R deploy:deploy /home/deploy/.ssh
sudo chmod 700 /home/deploy/.ssh
sudo chmod 600 /home/deploy/.ssh/authorized_keys
```

### Step 4.4: Verify Deploy SSH Connection
Open a **new terminal window** on your local machine and verify you can connect as `deploy` without a password:
```bash
ssh deploy@your_vps_ip
```
If successful, exit the session by typing `exit`. All future steps should be run as the `deploy` user.

### Step 4.5: (Optional but Recommended) Disable Root SSH Login

> **Why:** Disabling root login over SSH removes the most targeted account from being accessible remotely. Even if someone gets your root password, they can't use it to log in via SSH.

While still connected as `root`, open the SSH configuration file:
```bash
sudo nano /etc/ssh/sshd_config
```
Find the line `#PermitRootLogin yes` (or `PermitRootLogin yes`) and change it to:
```
PermitRootLogin no
```
Save and exit (`Ctrl + O`, `Enter`, `Ctrl + X`), then restart the SSH service:
```bash
sudo systemctl restart sshd
```
> ⚠️ **Important:** Make sure you can successfully log in as `deploy` (Step 4.4) **before** doing this step. Otherwise you may lock yourself out.

---

## 5. Configure UFW Firewall

> **Why:** By default, a new server has all ports open to the internet. UFW lets you define an allowlist — only SSH, HTTP, and HTTPS are needed for this deployment. Everything else gets silently dropped.

```bash
# Set default rules: block incoming, allow outgoing
sudo ufw default deny incoming
sudo ufw default allow outgoing

# Allow necessary ports
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp

# Enable the firewall (press 'y' and Enter to confirm)
sudo ufw enable

# Verify UFW status
sudo ufw status verbose
```

---

## 6. Install Docker Engine & Docker Compose

> **Why:** Docker runs each part of the application (frontend, backend, database, etc.) in isolated containers. Docker Compose manages all of them together with a single command. We install from Docker's official repository rather than Ubuntu's default packages because the official version is significantly newer.

### Step 6.1: Add Docker's Official GPG Key & Repository
```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
```

### Step 6.2: Install Docker Engine Packages
```bash
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

### Step 6.3: Add Deploy User to the Docker Group
> **Why:** By default, only `root` can run Docker commands. Adding `deploy` to the `docker` group means you can run `docker compose` without needing `sudo` every time.

```bash
sudo usermod -aG docker deploy
```
*(Important: For this group assignment to take effect, disconnect from SSH: type `exit` and reconnect as the `deploy` user: `ssh deploy@your_vps_ip`)*

---

## 7. Create a DuckDNS Subdomain

> **Why:** SSL certificates (HTTPS) require a real domain name — they cannot be issued for bare IP addresses. DuckDNS gives you a free subdomain that points to your VPS's IP, which is all Certbot needs.

1. Go to [duckdns.org](https://www.duckdns.org/) and log in using any provider (GitHub, Google, etc.).
2. Under **subdomains**, choose a unique name (e.g., `my-app`) and click **add domain**.
3. Note your **VPS Public IP Address** (e.g., `123.45.67.89`).
4. Paste this IP address into the **ip** box next to your new subdomain and click **update ip**.
5. Note down your full domain (`yourdomain.duckdns.org`) and copy your **DuckDNS Token** from the top of the page.

---

## 8. Install Certbot with DuckDNS Plugin & Fetch SSL Certificate

> **Why:** HTTPS encrypts all traffic between users and your server. Without it, browsers show security warnings, and features like WebSockets over `wss://` won't work. We use the DNS-01 challenge method because it works without exposing port 80 first.

### Step 8.1: Install Certbot & DNS DuckDNS Plugin via Snap
```bash
# Ensure core snapd is up to date
sudo snap install core; sudo snap refresh core

# Install Certbot
sudo snap install certbot --classic

# Configure trust level for Certbot snap plugins
sudo snap set certbot trust-plugin-with-root=ok

# Install the DuckDNS DNS plugin
sudo snap install certbot-dns-duckdns
```

### Step 8.2: Save DuckDNS Token on the Server
```bash
# Create directory for secrets
mkdir -p ~/.secrets/certbot

# Create and edit configuration file
nano ~/.secrets/certbot/duckdns.ini
```
Inside the file, paste the following line (replace with your actual token from the DuckDNS dashboard):
```ini
dns_duckdns_token = YOUR_DUCKDNS_TOKEN_HERE
```
Save the file (`Ctrl + O`, then `Enter`) and exit (`Ctrl + X`).

Lock down the file permissions so other users cannot read your token:
```bash
chmod 600 ~/.secrets/certbot/duckdns.ini
```

### Step 8.3: Request the Wildcard SSL Certificate
Run Certbot using the DNS-01 challenge. This generates a certificate for your domain and any subdomains:
```bash
sudo certbot certonly \
  --authenticator dns-duckdns \
  --dns-duckdns-credentials ~/.secrets/certbot/duckdns.ini \
  -d yourdomain.duckdns.org \
  -d *.yourdomain.duckdns.org \
  --preferred-challenges dns \
  -m your_email@example.com \
  --agree-tos \
  --non-interactive
```
Your certificates will be generated and saved at:
`/etc/letsencrypt/live/yourdomain.duckdns.org/`

### Step 8.4: Test Automatic Certificate Renewal

> **Why:** SSL certificates expire after 90 days. Certbot installs a systemd timer to renew them automatically, but you should verify it works now rather than discovering it's broken when your site goes down.

```bash
sudo certbot renew --dry-run
```
You should see output ending with `Congratulations, all simulated renewals succeeded`. If it fails, check that your DuckDNS token in `duckdns.ini` is correct.

---

## 9. Generate DH Parameters & Download SSL Options

> **Why:** DH (Diffie-Hellman) parameters are used during the SSL handshake to establish an encrypted session. Using a unique, server-generated set is more secure than relying on shared default values. The `options-ssl-nginx.conf` file enforces modern cipher suites and disables old, broken ones (like TLS 1.0/1.1).

### Step 9.1: Generate DH Parameters File
Generate a 4096-bit DH group file (this may take several minutes):
```bash
sudo openssl dhparam -out /etc/ssl/certs/dhparam.pem 4096
```
> If you are in a hurry and want to move faster, you can use 2048-bit instead (`dhparam 2048`). It is still safe, just slightly less future-proof.

### Step 9.2: Download SSL Nginx Config Options
```bash
sudo mkdir -p /etc/letsencrypt
sudo curl -sSo /etc/letsencrypt/options-ssl-nginx.conf \
  https://raw.githubusercontent.com/certbot/certbot/master/certbot-nginx/certbot_nginx/_internal/tls_configs/options-ssl-nginx.conf
```

---

## 10. Install Nginx & Configure the SSL Reverse Proxy

> **Why:** Your Docker containers are not exposed to the public internet directly — only Nginx is. Nginx handles HTTPS termination (decrypting the traffic) and then forwards requests internally to the right container. This keeps container ports private and lets you manage all SSL config in one place.

### Step 10.1: Install Nginx
```bash
sudo apt install -y nginx
sudo systemctl enable --now nginx
```

### Step 10.2: Create the Project Nginx Configuration
Create and edit a new site configuration file:
```bash
sudo nano /etc/nginx/sites-available/your-project-name
```
Paste the following server configuration, replacing `yourdomain.duckdns.org` with your actual DuckDNS domain name in all locations:

```nginx
# Redirect HTTP to HTTPS
server {
    listen 80;
    server_name yourdomain.duckdns.org;
    return 301 https://$host$request_uri;
}

# HTTPS Server block
server {
    listen 443 ssl http2;
    server_name yourdomain.duckdns.org;

    # SSL Certificates
    ssl_certificate /etc/letsencrypt/live/yourdomain.duckdns.org/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/yourdomain.duckdns.org/privkey.pem;
    
    # SSL Best Practices Settings
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/ssl/certs/dhparam.pem;

    # Max body upload size (adjust to match your app's needs)
    client_max_body_size 100M;

    # Proxy root requests to local Docker frontend
    # NOTE: Port 8081 must match the host-side port in your docker-compose.yml
    location / {
        proxy_pass http://127.0.0.1:8081;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Proxy WebSocket signaling connections to Docker frontend
    location /ws {
        proxy_pass http://127.0.0.1:8081/ws;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
    }
}
```
Save the file (`Ctrl + O`, then `Enter`) and exit (`Ctrl + X`).

### Step 10.3: Enable the Site & Remove Default Configuration
```bash
# Link the config to enable it
sudo ln -s /etc/nginx/sites-available/your-project-name /etc/nginx/sites-enabled/

# Remove the default Nginx configuration
sudo rm /etc/nginx/sites-enabled/default
```

### Step 10.4: Test & Reload Nginx
```bash
# Verify Nginx configuration syntax
sudo nginx -t

# Reload Nginx with new configurations active
sudo systemctl reload nginx
```

---

## 11. Package, Transfer, and Extract Project Code

> **Why:** We compress the project locally to make the transfer fast, and explicitly exclude dependency directories (`node_modules`, `target`, `.git`) which can be gigabytes in size and are not needed on the server — Docker will re-fetch all dependencies during the build.

### Step 11.1: Compress Your Project Locally (Excluding Dependencies)
*   **💻 Local System: Windows (PowerShell)**
    Navigate to the parent directory of your project folder. Run:
    ```powershell
    # Compress while excluding build artifacts and dependencies
    $exclude = @("node_modules", "target", ".git", "dist", "build")
    Get-ChildItem .\YourProject | Where-Object { $_.Name -notin $exclude } |
      Compress-Archive -DestinationPath .\project.zip -Force
    ```
    > **Note:** This excludes top-level dependency folders. If your project has multiple nested modules each with their own `node_modules`, consider using the Linux/macOS method via WSL for more reliable recursive exclusion.

*   **🐧 Local System: Linux / macOS (Terminal)**
    ```bash
    zip -r project.zip YourProject \
      -x "**/node_modules/*" \
      -x "**/target/*" \
      -x "**/.git/*" \
      -x "**/dist/*" \
      -x "**/build/*"
    ```

### Step 11.2: Upload Zip File via SCP
*   **💻 Local System: Windows (PowerShell)**
    ```powershell
    scp .\project.zip deploy@your_vps_ip:/home/deploy/
    ```
*   **🐧 Local System: Linux / macOS**
    ```bash
    scp project.zip deploy@your_vps_ip:/home/deploy/
    ```

### Step 11.3: Unzip Project on the VPS
Go to your **VPS SSH connection** (logged in as user `deploy`) and run:
```bash
# Install unzip utility
sudo apt install -y unzip

# Extract the files
unzip /home/deploy/project.zip -d /home/deploy/app

# Navigate to the project root directory
cd /home/deploy/app
```

---

## 12. Prepare Environment Configurations & Boot Stack

### Step 12.1: Configure Environment Variables

> **Why:** Credentials like database passwords and JWT secrets must never be stored in your source code or git repository. The `.env` file lives only on the server and is passed into containers at runtime — it is the single place to manage all sensitive configuration.

Create the production environment file:
```bash
nano .env
```
Paste the following variables, replacing all placeholder values with secure, randomly generated strings:
```env
# PostgreSQL Settings
POSTGRES_DB=your_db_name
POSTGRES_USER=your_db_user
POSTGRES_PASSWORD=Enter_A_Secure_Password

# JWT Secret Encryption (must be at least 64 characters)
JWT_SECRET=Replace_With_A_Long_Random_64_Character_Secret

# MinIO Storage Credentials
MINIO_ACCESS_KEY=minio_production_user
MINIO_SECRET_KEY=Minio_production_strong_password

# RabbitMQ Credentials
RABBITMQ_USER=rabbitmq_production_admin
RABBITMQ_PASS=Rabbit_production_strong_password
```
Save and exit (`Ctrl + O` then `Enter`, then `Ctrl + X`).

### Step 12.2: Configure `docker-compose.yml`

> **Why:** The two settings below are critical for a correct production setup. The frontend port binding `127.0.0.1:8081:80` means the container is only reachable from localhost — all public traffic must go through Nginx. Without `127.0.0.1:`, port 8081 would be publicly accessible, bypassing your SSL and firewall rules entirely.

Open `docker-compose.yml`:
```bash
nano docker-compose.yml
```
Verify that the `frontend:` service is configured with:
1. `VITE_WS_URL: ""` (An empty string so the frontend STOMP connector resolves the WebSocket URL dynamically based on the address bar URL protocol — `wss://` over HTTPS).
2. Ports set to `127.0.0.1:8081:80` (preventing public access bypassing Nginx).

```yaml
  frontend:
    build:
      context: ./frontend/your-frontend-folder
      dockerfile: Dockerfile
      args:
        VITE_API_BASE_URL: /api
        VITE_WS_URL: ""
    container_name: your-project-frontend
    ports:
      - "127.0.0.1:8081:80"
    depends_on:
      - backend
    networks:
      - backend-network
```
Save and exit the file.

### Step 12.3: Build & Launch Docker Compose
```bash
docker compose up -d --build
```
*(This command builds the React and Spring Boot images, pulls databases/queues, and boots them all in background daemon mode)*

### Step 12.4: Verify All Containers Are Running

> **Why:** `docker compose up` returning without errors does not guarantee all services started correctly. Containers can fail silently after launch. Always confirm the actual status before testing in the browser.

```bash
docker compose ps
```
All services should show a status of `Up` or `healthy`. If any show `Exit` or `Restarting`, check their logs before proceeding:
```bash
docker compose logs -f name-of-failing-service
```
Once all containers are `Up`, navigate to **`https://yourdomain.duckdns.org`** to verify your deployment is live.

---

## 13. Troubleshooting & Maintenance Commands

### Checking Service Status
```bash
# List all running containers and their states
docker compose ps

# Check container resource usage (CPU, memory)
docker stats
```

### Viewing Logs (Real-time Stream)
```bash
# View all application logs
docker compose logs -f

# View a specific service's logs only
docker compose logs -f backend
```

### Redeploying After a Code Change

> **Why:** After uploading updated code, you must rebuild the Docker images for your changes to take effect. Simply restarting containers will not pick up new code — the image itself must be rebuilt.

1. Upload your updated project zip and re-extract it (see Section 11).
2. Then, from your project directory on the VPS:
```bash
# Stop and remove existing containers
docker compose down

# Rebuild images and start fresh
docker compose up -d --build

# Verify everything came back up
docker compose ps
```

### SSH Local Port Forwarding (Accessing Admin Panels Securely)

> **Why:** RabbitMQ and MinIO consoles are intentionally not exposed to the public internet (no UFW rule, no Nginx proxy). SSH tunneling creates a secure, encrypted channel that maps those internal container ports to your local machine — so only you can access them.

*   **From your local machine (Windows/Linux/macOS):**
    ```bash
    ssh -L 15672:127.0.0.1:15672 -L 9001:127.0.0.1:9001 deploy@your_vps_ip
    ```
*   Keep that terminal session running and open your local browser:
    *   **RabbitMQ Dashboard:** `http://localhost:15672`
    *   **MinIO Console:** `http://localhost:9001`
