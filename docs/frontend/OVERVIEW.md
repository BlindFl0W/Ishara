# Frontend Overview

This document provides a high-level overview of the Ishara frontend application—an interactive SPA (Single Page Application) that serves as the user-facing interface for video uploads, real-time meetings with WebRTC signaling, chat, and translation status tracking.

---

## Technology Stack

The client application is built with modern web technologies:
1. **Core Library**: **React 19** utilizing functional components, hooks, and Concurrent rendering features.
2. **Build Tool**: **Vite 7**, providing fast HMR (Hot Module Replacement) and optimized production bundles.
3. **Language**: **TypeScript (TS)** in strict mode to ensure type safety.
4. **Styling**: **Tailwind CSS v4** via the Vite-native CSS plugin, utilizing modern CSS variables for theme definition.
5. **Routing**: **React Router DOM v7** for declarative, code-split client-side routing.

---

## Directory Structure

The `src/` folder is modularly structured to enforce separation of concerns:

```
src/
├── assets/             ← Static media assets (logo, landing illustrations)
├── components/         ← Reusable UI elements (inputs, spinner, buttons, modals)
├── contexts/           ← React Contexts (Language, Translation, Meeting media)
├── hooks/              ← Custom hooks encapsulating logic (WebRTC, STOMP, polling)
├── layouts/            ← Layout containers (Auth layout, Meeting layout)
├── pages/              ← Page-level views (Dashboard, Meeting Room, Upload, Profile)
├── services/           ← API clients and WebSockets (Axios instance, STOMP client)
├── styles/             ← Global stylesheet files
├── types/              ← Unified TypeScript interfaces and enums
├── App.tsx             ← Routing entrypoint
└── main.tsx            ← React bootstrap file
```

---

## Routing Map

The application's routing structure is declared in [App.tsx](file:///e:/Eng/Graduation%20Project/Ishara/frontend/ishara-front/src/App.tsx) and categorized into public and protected zones:

### 1. Public Routes
* `/` — **Landing Page**: Public introduction, features showcase, and call-to-actions.
* `/login` — **Login**: Form submission using Zod validation.
* `/register` — **Registration**: User onboarding interface.
* `/forgot-password` — **Password Recovery**: Form requesting reset tokens.

### 2. Protected Routes (Wrapped in `ProtectedRoute` and `MeetingLayout`)
* `/join/:code` — **Join Meeting Lobby**: Camera/mic preview and joining configuration.
* `/meeting/:code` — **Meeting Room**: Multi-user grid, text chat sidebar, control bar, and WebRTC peer visualizer.

### 3. Protected Dashboard Routes (Wrapped in `ProtectedRoute` and `HomeLayout`)
* `/home` — **Dashboard**: Displays user meetings, recent activities, and provides instant/scheduled meeting creation buttons.
* `/home/upload` — **Upload File**: Video upload panel to submit files for translation.
* `/home/upload/history` — **History**: List of previously uploaded videos with filter options and translation details.
* `/home/profile` — **Profile**: Manage personal user details and avatar updates.
* `/home/settings` — **Settings**: Account and configuration settings.

*Any unmatched route is automatically redirected to the root `/` URL.*

---

## Development Environment Config

### Vite Server Proxy
To bypass CORS issues during local development, Vite is configured to proxy requests in [vite.config.ts](file:///e:/Eng/Graduation%20Project/Ishara/frontend/ishara-front/vite.config.ts):
* Requests to `/api/**` are proxied to `http://localhost:8080` (Spring Boot API).
* Requests to `/ws/**` are proxied with WebSocket upgrade flags to `http://localhost:8080` (Spring Boot STOMP socket).

---

## Production Deployment (Docker & Nginx)

In production, the application is bundled and served within a lightweight Docker container.

### Build Pipeline:
1. **Build Stage**: Runs in Node 22-alpine. Installs dependencies using `npm ci`, bakes environmental variables (`VITE_API_BASE_URL` and `VITE_WS_URL`) into the bundle, and runs `npm run build` to generate static assets in `dist/`.
2. **Serve Stage**: Copies the built assets into an **Nginx alpine** image.

### Nginx Configuration (`nginx.conf`):
* **SPA Routing support**: The directive `try_files $uri $uri/ /index.html;` ensures that deep routing paths (e.g., `/home/upload`) are handled by React client-side routing rather than throwing 404s.
* **API Proxying**: Location `/api/` proxies traffic to `http://backend:8080/api/`.
* **WebSocket upgrades**: Location `/ws` upgrades incoming TCP sockets to WebSockets, passing upgrades headers (`Upgrade` / `Connection`) to the backend container with an extended timeout (`3600s`).

---

## Core Dependency Catalog

* **`axios`**: Customized with an interceptor layer (`apiClient`) that attaches the JWT header and handles token expiration (auto-refreshing token via `/refresh` endpoint, and logging out on 401 response).
* **`@stomp/stompjs`**: Client library used to connect to the RabbitMQ/Spring WebSocket broker, handling heartbeats, frame parsing, and dynamic channel subscriptions.
* **`react-hook-form` & `zod`**: Form orchestration and schema validation library for reliable UI inputs.
* **`react-dropzone`**: Powering the translation upload UI, enabling drag-and-drop file imports.
* **`lucide-react`**: Centralized vector icon package.
