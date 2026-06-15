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

> **Revised 2026-06-15 after live testing.** The original plan was to share LiveKit's
> network namespace (`network_mode: "service:livekit"`) so the advertised `127.0.0.1` would
> reach LiveKit's media without changing `node-ip`. **This was tested and failed** with
> `wait_pc_connection timed out`. Root cause: LiveKit (ICE-lite) advertises only a loopback
> host candidate, and a native libwebrtc client inside a Linux container does not gather a
> loopback local candidate and cannot route `eth0 → 127.0.0.1`, so no ICE pair validates.
> Sharing the namespace does not help — the problem is the *advertised loopback candidate*,
> not raw reachability. The browser works only because the host OS treats loopback
> differently.

The agent container joins **`backend-network`** normally and connects to LiveKit signaling at
`ws://livekit:7880`. The media fix is to make LiveKit advertise a **non-loopback IP reachable
by both the host browser and the agent container** — the **host LAN IP** — via a configurable
`LIVEKIT_NODE_IP` (default `127.0.0.1`, set to the LAN IP when running captions):

- `livekit` service command: `--node-ip ${LIVEKIT_NODE_IP:-127.0.0.1}`.
- Host browser reaches `LAN_IP:7882`/`:7881` (its own published ports); the agent container
  reaches the same address via Docker Desktop's NAT to the host. Verified: a container on
  `backend-network` connects TCP to `LAN_IP:7880/7881`, and a headless WebRTC client +
  the agent both establish media and caption successfully.
- TCP (7881) stays published as a fallback if UDP (7882) hairpin is unreliable.
- On a Linux/cloud deployment, `LIVEKIT_NODE_IP` is just the server's real IP (no NAT
  hairpin), so this approach carries forward.

## Decision — agent visibility

The agent joins **hidden** via `WorkerOptions(permissions=WorkerPermissions(hidden=True, ...))`
so LiveKit does not deliver it to other participants — no video tile, not counted. It still
subscribes to audio and publishes transcription segments. (Without this it joined with
`Hidden: false` and appeared as a tile.)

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
  livekit:
    # ...
    command: --config /etc/livekit.yaml --node-ip ${LIVEKIT_NODE_IP:-127.0.0.1}

  caption-agent:
    build:
      context: ./ai/caption-agent
      dockerfile: Dockerfile
    container_name: caption-agent
    environment:
      LIVEKIT_URL: ws://livekit:7880
      LIVEKIT_API_KEY: ${LIVEKIT_API_KEY:-devkey}
      LIVEKIT_API_SECRET: ${LIVEKIT_API_SECRET:-secret}
      ASR_BACKEND: mock
      CAPTION_CHUNK_SECONDS: "2.5"
      CAPTION_VAD_THRESHOLD: "0.01"
    depends_on:
      - livekit
    networks:
      - backend-network
    profiles: ["captions"]
```

### Code change — hidden agent
`agent.py` adds `permissions=WorkerPermissions(hidden=True, can_publish=True,
can_subscribe=True, can_publish_data=True, can_update_metadata=False)` to `WorkerOptions`.
Otherwise the pure logic is unchanged and still env-driven (`Config.from_env`): when no
repo-root `.env` is mounted, `config.py` falls back to `os.environ`, which compose populates.

### Docs
- `ai/caption-agent/README.md` — "Run in Docker" section: `LIVEKIT_NODE_IP=<host LAN IP>`
  recipe + the loopback-candidate rationale + the hidden-agent note.
- `.env.example` — document `LIVEKIT_NODE_IP` (default `127.0.0.1`).
- `docs/LIVE_CAPTIONS.md` — note the agent runs on `backend-network` via the `captions`
  profile with `LIVEKIT_NODE_IP` set to the host LAN IP.

## Verification (end-to-end)

1. `LIVEKIT_NODE_IP=<host LAN IP> docker compose --profile captions up --build` → LiveKit
   advertises the LAN IP; the `caption-agent` container registers (logs: worker registered).
2. **Headless (done, automated):** a throwaway client on `backend-network` joins a room and
   publishes a tone → it connects media (`CONNECTED`), cannot see the agent
   (`REMOTE_PARTICIPANTS=[]`, confirms hidden), and the agent logs `captioning track …` +
   repeated `mock transcribe` (confirms the agent's media PC connected and the pipeline runs).
3. **Browser (final user step):** two browsers join the same meeting and enable captions; mock
   caption lines appear in the panel **attributed to the speaker**, and the agent is not shown
   as a tile / not counted. Closes deferred task #9.

Start the stack **before** joining a meeting so the worker is registered when the room is
dispatched.

## Notes
- TCP (7881) stays published as an ICE fallback if the UDP (7882) host-hairpin is unreliable.
- The shared-namespace approach was tried first and disproven (see the networking decision
  above) — kept in the record so it is not re-attempted.

## Expected cases covered

- **Agent starts, no meeting yet** → worker registers, idle until a room is dispatched.
- **Meeting with speakers** → per-speaker mock captions, correctly attributed.
- **Default `docker compose up` (no profile)** → agent is not built or started.
- **LiveKit restarts** → because the agent shares LiveKit's namespace and `depends_on`
  livekit, restart the agent alongside it.
