# Containerize the Caption Agent (mock) — Design

**Date:** 2026-06-15
**Status:** Approved
**Branch:** ISH-52-RT-MEETING

## Goal

Run the existing mock caption-agent (`ai/caption-agent/`) as a Docker container so its
WebRTC **media path to the dockerized LiveKit actually connects**, unblocking the live
end-to-end test (deferred task #9). Success = mock caption lines render in the meeting
captions panel, attributed to the speaker.

## Background — the precise blocker

LiveKit runs in `docker-compose.yml` with `--node-ip 127.0.0.1`. It advertises ICE
candidates pointing at `127.0.0.1:7882` (UDP) / `:7881` (TCP) to every client:

- A **host browser** resolves `127.0.0.1` to the host, where those ports are published →
  media works (this is why the frontend already works).
- The **native libwebrtc agent on the Windows host** failed (`wait_pc_connection timed
  out`) — Docker Desktop's loopback UDP NAT for native WebRTC is unreliable.
- A naive **agent container on `backend-network`** would also fail: it would resolve the
  advertised `127.0.0.1` to *its own* container loopback, not LiveKit. So simply moving the
  agent into a container does **not** fix media on its own.

The fix must change *how the agent reaches LiveKit's media* without disturbing the
already-working browser path.

## Decision — networking

The agent container **shares LiveKit's network namespace**:
`network_mode: "service:livekit"`.

Consequences:

- The agent reaches LiveKit signaling at `ws://127.0.0.1:7880`, and the advertised ICE
  candidate `127.0.0.1:7882`/`:7881` resolves — for the agent — to the *same* network
  stack LiveKit is bound to. Media connects.
- `--node-ip 127.0.0.1` is left **unchanged**, so the browser path is not touched at all.
  Blast radius = only the new container.
- A service using `network_mode: "service:<name>"` **cannot** declare its own `ports:` or
  `networks:`; it inherits LiveKit's. The mock agent needs neither — it talks only to
  LiveKit. (livekit-agents' default worker health server on `:8081` does not collide with
  LiveKit's `7880/7881/7882`.)

## Decision — compose integration

The agent is an **opt-in** service via a compose profile (`profiles: ["captions"]`), so the
default `docker compose up` stays lean and does not build the agent. Bring captions up
explicitly:

```
docker compose --profile captions up --build
```

LiveKit (a dependency) and the always-on services start regardless of profile; the agent
is added only when the `captions` profile is requested.

## Scope

**In scope** (this slice):
- A Dockerfile for the mock agent (mock dependencies only — no torch/NeMo weights).
- A `caption-agent` compose service wired per the decisions above.
- Docs + the live e2e verification (closes task #9).

**Out of scope** (each its own later plan, per `docs/LIVE_CAPTIONS.md`):
- Real ASR models / `spokenLanguageCode` routing
- Persistence callback to Spring
- Demand signaling / `captionsActive` gate
- Translation (Phase 2)

## Components & files

### New: `ai/caption-agent/Dockerfile`
- Base `python:3.12-slim`.
- `pip install --no-cache-dir -r requirements.txt` (mock deps only: `livekit-agents==1.6.0`,
  `livekit==1.1.8`, `numpy`, `python-dotenv`).
- Copy the agent source (`*.py`).
- `CMD ["python", "agent.py", "start"]` — production worker mode (not `dev`, which is the
  hot-reload variant).

### New: `ai/caption-agent/.dockerignore`
- Exclude `.venv/`, `__pycache__/`, `.pytest_cache/`, `tests/`, `*.log`, `.env`.

### Modify: `docker-compose.yml`
Add (under `services:`):

```yaml
  caption-agent:
    build:
      context: ./ai/caption-agent
      dockerfile: Dockerfile
    container_name: caption-agent
    network_mode: "service:livekit"   # share LiveKit's stack so 127.0.0.1 reaches its media
    environment:
      LIVEKIT_URL: ws://127.0.0.1:7880
      LIVEKIT_API_KEY: ${LIVEKIT_API_KEY:-devkey}
      LIVEKIT_API_SECRET: ${LIVEKIT_API_SECRET:-secret}
      ASR_BACKEND: mock
      CAPTION_CHUNK_SECONDS: "2.5"
      CAPTION_VAD_THRESHOLD: "0.01"
    depends_on:
      - livekit
    profiles: ["captions"]
```

Note: no `ports:` and no `networks:` on this service (forbidden with
`network_mode: "service:*"`).

### No code change
`agent.py` and the Python logic are already env-driven (`Config.from_env`). When no
repo-root `.env` is mounted, `config.py` falls back to `load_dotenv()` and then `os.environ`,
which compose populates via `environment:`. The env-var names are unchanged: `LIVEKIT_URL`,
`LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `ASR_BACKEND`, `CAPTION_CHUNK_SECONDS`,
`CAPTION_VAD_THRESHOLD`.

### Docs
- `ai/caption-agent/README.md` — replace the "Known limitation (deferred)" section with the
  containerized run recipe (shared-namespace rationale + `docker compose --profile captions`
  command). Update the media-path status only after the verification run actually passes.
- `docs/LIVE_CAPTIONS.md` — note the agent is containerized via the `captions` profile and
  shares LiveKit's namespace.

## Verification (end-to-end)

1. `docker compose --profile captions up --build` → the `caption-agent` container starts and
   registers with LiveKit (logs: worker registered / job received).
2. Two browsers join the same meeting and enable captions.
3. When a participant speaks, mock caption lines appear in the captions panel **attributed to
   the speaking participant**; the agent logs show `captioning track … (lang=…)` and segment
   forwarding.
4. This confirms the media path (frames arrive at the agent) + transcription forwarding +
   frontend render — closing deferred task #9.

Start the agent **before** creating/joining the meeting so its worker is registered when the
room is dispatched.

## Contingency (documented, not built)

If media still times out under Docker Desktop even with the shared namespace, the fallback is
the **LAN-IP `node-ip`** approach: set LiveKit `--node-ip <host LAN IP>` (and reachable
published RTC ports) so both host browsers and the in-network agent route to the same host
address. This changes the browser-advertised IP, so it is the second choice; recorded here so
it need not be re-derived.

## Expected cases covered

- **Agent starts, no meeting yet** → worker registers, idle until a room is dispatched.
- **Meeting with speakers** → per-speaker mock captions, correctly attributed.
- **Default `docker compose up` (no profile)** → agent is not built or started.
- **LiveKit restarts** → because the agent shares LiveKit's namespace and `depends_on`
  livekit, restart the agent alongside it.
