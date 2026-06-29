# ── Build stage ──────────────────────────────────────────────────────────────
FROM node:22-alpine AS build
WORKDIR /app

# Install deps first (cached layer — only re-runs when package files change)
COPY package.json package-lock.json ./
RUN npm ci

# Bake Vite env vars into the bundle at build time.
# VITE_WS_URL uses ws://localhost/ws so the browser connects to Nginx on
# port 80, which then proxies the WebSocket to the backend container.
ARG VITE_API_BASE_URL=/api
ARG VITE_WS_URL=ws://localhost/ws
# Segmentation mode — must match the server's SIGN_SEGMENTATION.
# Default manual; override via docker-compose build args or `--build-arg VITE_SIGN_SEGMENTATION=continuous`.
ARG VITE_SIGN_SEGMENTATION=manual
# Mirror the camera horizontally before MediaPipe to match the offline reference demo
# (cv2.flip). Default "true"; set to "false" to feed the raw, un-mirrored frame.
ARG VITE_SIGN_MIRROR_INPUT=true
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_WS_URL=$VITE_WS_URL
ARG GOOGLE_CLIENT_ID
ENV GOOGLE_CLIENT_ID=$GOOGLE_CLIENT_ID
ENV VITE_SIGN_SEGMENTATION=$VITE_SIGN_SEGMENTATION
ENV VITE_SIGN_MIRROR_INPUT=$VITE_SIGN_MIRROR_INPUT

COPY . .
RUN npm run build

# ── Serve stage ───────────────────────────────────────────────────────────────
FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
ARG NGINX_CONF=nginx.dev.conf
COPY ${NGINX_CONF} /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
