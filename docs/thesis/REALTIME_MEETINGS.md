# Real-Time Meetings

> Ishara — AI-powered sign-language / speech translation platform
> Backend: Spring Boot 4 (Java 21) · Frontend: React 19 + TypeScript · Media SFU: LiveKit
> Caption agent: Python `livekit-agents` · Sign agent: Python · Control plane: STOMP / Redis

This chapter documents Ishara's real-time meeting subsystem in full: the meeting platform
itself (creation, join, waiting room, media, moderation, chat, hand raise, reactions), and the
two AI-powered capabilities that run inside every meeting — **live captions** (server-side
speech-to-text) and **real-time sign-language translation** (client-side MediaPipe + server-side
Conformer CTC inference). Together these three layers are what the user experiences as
"a live meeting where everyone can be understood."

The ML model internals — faster-whisper, NeMo EgypTalk, and the Conformer CTC network — are
treated as sealed black boxes in this chapter. Their architectures and training are documented
separately. This chapter stops at the model boundary: audio in → text out, keypoints in → glosses
out.

---

## Table of contents

1. [Overview of the real-time meeting surface](#1-overview-of-the-real-time-meeting-surface)
2. [Technologies and core concepts](#2-technologies-and-core-concepts)
3. [Architecture — legacy WebRTC mesh vs. current LiveKit SFU](#3-architecture--legacy-webrtc-mesh-vs-current-livekit-sfu)
4. [Meeting platform — flows and sequence diagrams](#4-meeting-platform--flows-and-sequence-diagrams)
5. [Legacy drawbacks and the current fixes](#5-legacy-drawbacks-and-the-current-fixes)
6. [Live captions — pipeline and flows](#6-live-captions--pipeline-and-flows)
7. [Real-time sign-language translation — pipeline and flows](#7-real-time-sign-language-translation--pipeline-and-flows)
8. [Summary](#8-summary)
9. [Reference — key source files](#9-reference--key-source-files)

---

## 1. Overview of the real-time meeting surface

Ishara's second product surface is a **live video meeting** where the platform removes
communication barriers in real time. A meeting is not a passive video call — it is a
structured session with a role hierarchy, controlled admission, and two AI layers that
continuously interpret what participants are saying or signing.

### 1.1 The three layers

| Layer | What it does | Who provides it |
|---|---|---|
| **Meeting platform** | Create/join/end meetings, media tracks, chat, moderation, hand raise, reactions | LiveKit SFU + Spring backend + React frontend |
| **Live captions** | Transcribe each speaker's voice and render attributed text in the captions panel | Python caption agent (ASR model = black box) |
| **Sign translation** | Capture the signer's body keypoints in the browser, infer gloss sequence on the server, render translated text alongside captions | MediaPipe in browser + Python sign agent (Conformer model = black box) |

The caption and sign layers are built *on top of* the meeting platform. They re-use the same
LiveKit data channel for delivery, the same captions panel in the UI, and the same Spring STOMP
control plane for demand signaling — they add capability without replacing anything below them.

### 1.2 Role model

Every meeting has exactly one **host** (the creator). Participants join as **PARTICIPANT** role;
a host can later promote someone to **CO-HOST**. The role is embedded in the LiveKit access token
as a `canPublishData` + room-admin grant and drives every moderation decision on both the SFU
and the backend.

### 1.3 Meeting status lifecycle

```
SCHEDULED ──► READY ──► ACTIVE ──► ENDED
                │                    ▲
                └──────── CANCELED   │
                                     └── room_finished (webhook)
```

- **SCHEDULED** — created with a future start time; not yet joinable.
- **READY** — startable; the host may knock and participants may knock (they wait in the lobby
  until the host connects).
- **ACTIVE** — the LiveKit room is live (`room_started` webhook fired); participants can join.
- **ENDED / CANCELED** — terminal; no new joins or tokens.

### 1.4 Meeting types

| Type | Behavior |
|---|---|
| **INSTANT** | Created and started immediately. The backend returns a LiveKit token for the host in the creation response so they bypass the lobby entirely. |
| **LATER** | Saved to the DB in READY state; the host starts it later from the dashboard. |
| **SCHEDULED** | Like LATER, but stores a planned start time; normalizes to READY on "Start Now." |

---

## 2. Technologies and core concepts

### 2.1 SFU vs. peer-to-peer mesh

The original architecture was a **WebRTC mesh**: every browser opened a direct
`RTCPeerConnection` to every other browser. In a 10-person meeting, each user encoded and
uploaded 9 separate video streams and downloaded 9 more — bandwidth and CPU scaled as O(N²).

A **Selective Forwarding Unit (SFU)** breaks this bottleneck. Each browser connects to *one*
central media server. The browser encodes its stream once and sends it to the SFU; the SFU
selectively forwards streams to receivers. Each receiver downloads only what it needs, at the
quality level the SFU decides is appropriate for its network. Bandwidth per participant is now
O(N) on upload and O(N) on the SFU side.

**LiveKit** is the open-source SFU Ishara uses. It is deployed as a container and manages all
audio/video routing, codec negotiation, simulcast, and adaptive streaming. The Spring backend
never touches a media packet.

### 2.2 LiveKit access tokens and grants

Before connecting to the SFU, every participant must present a **LiveKit access token** — a
short-lived JWT signed with the LiveKit API secret. Ishara's `LiveKitService` and
`ParticipantTokenFactory` build these tokens, embedding:

| Field | Content |
|---|---|
| `roomName` | The meeting code (e.g. `ABC-DEF-GHI`) |
| `identity` | The user's database ID (string) |
| `name` | The user's display name |
| `metadata` | JSON: `signLanguageCode`, `captionLanguageCode`, `spokenLanguageCode`, `handRaised`, `captionsOpen` |
| Grants | `roomJoin=true`, `canPublish`, `canSubscribe`, `canPublishData`; `roomAdmin=true` for the host |

The metadata travels with the token into the SFU and is broadcast to all other participants
via `RoomEvent.ParticipantMetadataChanged`. This is how the caption agent learns each speaker's
spoken language, and how every client learns who has a hand raised or the captions panel open —
without any extra HTTP round-trips.

### 2.3 Room metadata

A separate JSON blob lives on the **room** itself (not on any participant). It is set by the
host via `PUT /api/meetings/{code}/metadata`, which calls `LiveKitService.updateRoomMetadata`.
All clients receive `RoomEvent.RoomMetadataChanged` and parse it:

```typescript
interface RoomMetadata {
  captionsActive?: boolean;   // caption agent reads this to gate ASR
  spotlight?: string;         // identity of pinned participant
  forcedMuted?: string[];     // identities the host has silenced
  chatEnabled?: boolean;
  screenShareEnabled?: boolean;
  reactionsEnabled?: boolean;
  micEnabled?: boolean;
  cameraEnabled?: boolean;
  hostJoinFirst?: boolean;
}
```

### 2.4 LiveKit webhooks

LiveKit sends signed HTTP POST requests to `POST /api/livekit/webhook` when room or participant
state changes. `LiveKitWebhookController` validates the signature (`WebhookReceiver.receive`)
and processes four events:

| Event | Action |
|---|---|
| `room_started` | Save the LiveKit room SID; transition meeting to ACTIVE; broadcast `MEETING_STARTED` over STOMP so WAITING_FOR_HOST clients re-knock. |
| `participant_joined` | Create or reactivate the `MeetingParticipant` DB row; save the LiveKit participant SID for future webhook lookups. |
| `participant_left` | Stamp `leftAt`; record the disconnect reason. |
| `room_finished` | If the meeting is still ACTIVE, end it (without requiring host authorization). |

> This webhook bridge is what keeps the Spring PostgreSQL database in sync with the live SFU
> state without the backend touching any media plane.

### 2.5 STOMP control plane

The Spring backend runs an **in-memory STOMP broker** over WebSocket (`/ws`). After the
migration to LiveKit, STOMP carries **only**:

- **Chat** — messages sent to `/app/meeting/{code}/chat`, persisted, broadcast on
  `/topic/meeting/{code}/chat`.
- **Meeting lifecycle events** — `MEETING_STARTED`, `MEETING_ENDED`, `PARTICIPANT_WAITING`,
  `PARTICIPANT_ADMITTED`, `PARTICIPANT_DENIED`, `KNOCK_CANCELED` — published on
  `/topic/meeting/{code}/events` (room-wide) or `/user/queue/meeting-events` (targeted).
- **Caption demand signal** — `captions/subscribe` and `captions/unsubscribe` sent by each
  client when it opens/closes its captions panel (drives `CaptionDemandService`).

All WebRTC signaling (SDP offers/answers, ICE candidates) that once lived here has been removed.

### 2.6 LiveKit data channels

Beyond audio/video tracks, LiveKit lets any participant publish arbitrary **binary data
packets** on named topics to one or all participants in the room. Ishara uses four topics:

| Topic | Direction | Purpose |
|---|---|---|
| `captions` | Caption agent → all with captions open | Speech transcription segments (JSON) |
| `sign-text` | Sign agent → all | Sign translation result (JSON, with signer tag) |
| `sign-keypoints` | Browser → sign agent | Batched body keypoints (binary Float32) |
| `sign-segment` | Browser → sign agent | Segment boundary signals (JSON: start/end) |
| `reaction` | Browser → all | Floating emoji reactions (JSON) |
| `signing-ctrl` | Browser → all | Broadcast that a signer started/stopped (JSON) |

### 2.7 The waiting room and knock protocol

Ishara implements a **server-side waiting room** without any client-side polling. The knock
protocol works as follows:

1. A participant sends `POST /api/meetings/{code}/knock`. The backend returns a
   `KnockMeetingResponse` with one of these statuses:

   | Status | Meaning |
   |---|---|
   | `JOINED` | Admitted immediately; response includes the LiveKit token. |
   | `WAITING` | Placed in the waiting room; token will be pushed over the STOMP socket. |
   | `WAITING_FOR_HOST` | Meeting is READY but the host has not connected yet; the client re-knocks on `MEETING_STARTED`. |
   | `ENDED` | Meeting is over. |
   | `BLOCKED` | Denied too many times; response includes `retryAfterSeconds`. |

2. For a `WAITING` response, the host's browser receives a `PARTICIPANT_WAITING` STOMP event
   (with a chime). The host admits or denies via `POST /participants/{userId}/resolve-knock`.
3. On admit, the server calls `ParticipantTokenFactory.buildJoinedResponse`, mints a token, and
   pushes it to the waiting participant via `/user/queue/meeting-events` with type
   `PARTICIPANT_ADMITTED`. The participant's browser connects to the SFU immediately — no second
   HTTP request.

**Sticky admission:** once admitted, a user who leaves and rejoins (reload, dropped connection)
is re-admitted instantly without re-knocking, unless they were explicitly kicked
(`DisconnectReason.HOST_KICKED`).

**Deny cooldown:** after three consecutive denials, a user is blocked from knocking for five
minutes (`DENY_LIMIT = 3`, `DENY_COOLDOWN = 5 min`).

---

## 3. Architecture — legacy WebRTC mesh vs. current LiveKit SFU

### 3.1 Legacy architecture (the WebRTC mesh)

```mermaid
flowchart TB
    subgraph Clients["Browsers (up to 10)"]
        A["Participant A\nRTCPeerConnection × (N-1)"]
        B["Participant B\nRTCPeerConnection × (N-1)"]
        C["Participant C\nRTCPeerConnection × (N-1)"]
    end

    subgraph Spring["Spring Boot (STOMP)"]
        SC["MeetingSignalingController\njoinMeeting · leaveMeeting ·\nrelaySignal · updateMediaState ·\ntoggleHandRaise · sendChat"]
        DB[("PostgreSQL\nmeetings ·\nmeeting_participants ·\nmeeting_chat")]
    end

    A <-->|"direct P2P audio/video\n(no server involvement)"| B
    A <-->|"direct P2P audio/video"| C
    B <-->|"direct P2P audio/video"| C

    A <-->|"SDP offers/answers\nICE candidates\nSTOMP"| SC
    B <-->|"STOMP signaling"| SC
    C <-->|"STOMP signaling"| SC
    SC --> DB
```

In the legacy design, the browser established one `RTCPeerConnection` per remote peer.
Spring acted only as a **signal relay** — routing SDP offers, answers, and ICE candidates
through the STOMP broker to the right peer. Media bytes never touched the backend. When Alice
joined, every existing participant created an `RTCPeerConnection` for her, sent an SDP OFFER
over STOMP, and the two sides exchanged ICE candidates until a direct P2P path opened.

### 3.2 Current architecture (LiveKit SFU)

```mermaid
flowchart TB
    subgraph Clients["Browsers"]
        FE["React SPA\nMeetingRoom.tsx + hooks\n• useMeetingBackendState\n• useLiveCaptions\n• useSignKeypointPublisher\n• useSignSegmentControl\n• useMediaPipeHolistic"]
    end

    subgraph Backend["Spring Boot"]
        MC["MeetingController\nREST /api/meetings/**"]
        MSC["MeetingSignalingController\nSTOMP chat + caption demand"]
        WH["LiveKitWebhookController\nPOST /api/livekit/webhook"]
        LS["MeetingLifecycleService"]
        PS["MeetingParticipantService\n(knock + admit)"]
        HMS["HostModerationService\n(kick, mute, metadata)"]
        EP["MeetingEventPublisher\nSTOMP broadcasts"]
        CDS["CaptionDemandService\ncaptionsActive gate"]
        CC["CaptionCallbackController\nPOST /internal/meetings/**"]
        DB[("PostgreSQL")]
    end

    subgraph SFU["LiveKit SFU"]
        LK["LiveKit Server\naudio/video routing\ndata channels\nroom/participant metadata\nwebhooks"]
    end

    subgraph Agents["AI Agents (Python)"]
        CA["Caption Agent\n(livekit-agents worker)\nASR model = black box"]
        SA["Sign Agent\n(livekit-agents worker)\nConformer model = black box"]
    end

    FE <-->|"WebSocket\naudio/video tracks\ndata channels (keypoints,\ncaptions, sign-text,\nreactions, signing-ctrl)"| LK
    CA <-->|"subscribe audio tracks\npublish captions/sign-text\ndata channel"| LK
    SA <-->|"subscribe keypoints\npublish sign-text"| LK

    FE -->|"REST /api/meetings/**\n(create, knock, chat history,\nmoderate, metadata)"| MC
    FE <-->|"STOMP chat + events\ncaption subscribe/unsubscribe"| MSC
    LK -->|"signed webhooks\nroom_started · participant_joined\nparticipant_left · room_finished"| WH

    MC --> LS & PS & HMS
    MSC --> CDS
    WH --> LS & PS
    HMS -->|"removeParticipant\nmuteParticipant\nupdateRoomMetadata"| LK
    LS & PS --> EP --> MSC
    CDS -->|"setRoomCaptionsActive"| LK

    CA -->|"POST /internal/meetings/{code}/captions\n(X-Worker-Secret)"| CC --> DB
    LS & PS & HMS --> DB
```

### 3.3 Backend service decomposition

The legacy architecture contained a single `MeetingService` (~500 lines) that mixed all
concerns. The current design decomposes it into focused single-responsibility services:

| Service | Responsibility |
|---|---|
| `MeetingLifecycleService` | Creation (instant/later/scheduled), start, cancel, end, webhook-driven READY→ACTIVE |
| `MeetingParticipantService` | Knock, cancel-knock, join, admit, deny, resolve-all, sticky re-admission, deny cooldown, LiveKit SID linking |
| `HostModerationService` | Kick, server-mute, room-metadata update, access-type switch (OPEN auto-admits all waiting) |
| `MeetingQueryService` | Read-only: meeting detail, active participants, user's meeting list (no N+1) |
| `MeetingChatService` | Persist and retrieve chat messages |
| `CaptionDemandService` | Per-session subscriber set, grace-period clear, drives `captionsActive` in LiveKit room metadata |
| `MeetingAccess` | Cross-cutting: getCurrentUser, getMeetingByCode, requireHost, validateMeetingActive, getUserById |
| `MeetingEventPublisher` | All STOMP destinations and `MeetingEventMessage` construction, centralized |
| `ParticipantTokenFactory` | Single source of LiveKit token construction + `KnockMeetingResponse` building |
| `CaptionService` | Persist finalized utterances from the caption agent callback |

### 3.4 Data model

**`meetings`** (core fields)

| Column | Notes |
|---|---|
| `meeting_code` | Human-readable join code, e.g. `ABC-DEF-GHI` (9 chars + 2 dashes). `SecureRandom`-generated, collision-retried. |
| `host_id` | FK → users; the creator; never changes. |
| `type` | `INSTANT` / `LATER` / `SCHEDULED` |
| `status` | `SCHEDULED → READY → ACTIVE → ENDED / CANCELED` |
| `access_type` | `ADMIT_FIRST` (default, waiting room gate) or `OPEN` (anyone can join) |
| `livekit_room_sid` | Set by the `room_started` webhook; used for targeted LiveKit API calls. |
| `actual_start_time` | Stamped when the meeting transitions to ACTIVE. |
| `actual_end_time` | Stamped on end/webhook finish. |

**`meeting_participants`**

| Column | Notes |
|---|---|
| `role` | `HOST` or `PARTICIPANT` |
| `waiting_room_status` | `PENDING → ADMITTED / DENIED` |
| `livekit_participant_sid` | Set by `participant_joined` webhook; used to look up the row on `participant_left`. |
| `joined_at` / `left_at` | Duration tracking. |
| `disconnect_reason` | LiveKit-provided reason code or `HOST_KICKED`. |

A **partial unique index** (`uq_active_participant`) prevents duplicate active rows for the same
(meeting, user) pair. Concurrent double-clicks are handled gracefully: the losing insertion
catches `DataIntegrityViolationException` and returns the winning row instead of failing.

---

## 4. Meeting platform — flows and sequence diagrams

### 4.1 Meeting creation and host join

```mermaid
sequenceDiagram
    actor H as Host
    participant FE as React SPA
    participant MC as MeetingController
    participant LS as MeetingLifecycleService
    participant PTF as ParticipantTokenFactory
    participant LK as LiveKit SFU
    participant DB as PostgreSQL

    H->>FE: Click "New Meeting" (INSTANT)
    FE->>MC: POST /api/meetings/instant { title }
    MC->>LS: createInstantMeeting(request)
    LS->>DB: INSERT meeting (INSTANT, READY) + participant (HOST, ADMITTED)
    LS->>PTF: mintToken(code, host, isHost=true, prefs)
    PTF-->>LS: LiveKit JWT (roomAdmin=true)
    LS-->>FE: { meetingCode, livekitToken, livekitUrl, ... }
    FE->>FE: navigate("/meeting/code", state={token, isHost, langPrefs})
    FE->>LK: LiveKitRoom.connect(url, token)
    LK-->>FE: Connected

    Note over LK: room_started webhook fires
    LK->>MC: POST /api/livekit/webhook (room_started)
    MC->>LS: saveLivekitRoomSid(code, roomSid)
    LS->>DB: meeting.status = ACTIVE, livekitRoomSid = sid
    LS->>LS: broadcastMeetingStarted(code)
    LS-->>FE: STOMP MEETING_STARTED (unblocks WAITING_FOR_HOST clients)
```

For **LATER / SCHEDULED** meetings the flow differs: no token is returned at creation. The host
opens the dashboard, clicks "Start Now", and receives a token via
`POST /api/meetings/{code}/start`. The meeting status stays READY until the LiveKit
`room_started` webhook fires on connect, which transitions it to ACTIVE exactly once.

### 4.2 Participant join — the full knock handshake

```mermaid
sequenceDiagram
    actor P as Participant
    actor H as Host
    participant FE_P as Participant Browser
    participant FE_H as Host Browser
    participant MC as MeetingController
    participant PS as MeetingParticipantService
    participant PTF as ParticipantTokenFactory
    participant EP as MeetingEventPublisher
    participant LK as LiveKit SFU
    participant DB as PostgreSQL

    P->>FE_P: Enter meeting code → Join
    FE_P->>MC: POST /api/meetings/{code}/knock [JWT]
    MC->>PS: knock(code)

    alt Meeting READY, host not yet connected
        PS-->>FE_P: KnockMeetingResponse { status: WAITING_FOR_HOST }
        Note over FE_P: Listen for MEETING_STARTED on STOMP
        Note over LK: Host connects → room_started → ACTIVE broadcast
        FE_P->>MC: POST /api/meetings/{code}/knock (re-knock)
    end

    alt Access type ADMIT_FIRST, not previously admitted
        PS->>DB: INSERT participant (PENDING)
        PS->>EP: notifyHostOfWaitingParticipant
        EP-->>FE_H: STOMP PARTICIPANT_WAITING + chime
        PS-->>FE_P: KnockMeetingResponse { status: WAITING }

        H->>FE_H: Click "Admit" in waiting room
        FE_H->>MC: POST /participants/{userId}/resolve-knock { admit: true }
        MC->>PS: admitParticipant(code, userId)
        PS->>DB: participant.waitingRoomStatus = ADMITTED
        PS->>PTF: buildJoinedResponse(meeting, user, isHost=false)
        PTF-->>PS: LiveKit JWT
        PS->>EP: broadcastToUser(PARTICIPANT_ADMITTED, joinPayload)
        EP-->>FE_P: STOMP /user/queue/meeting-events { type: PARTICIPANT_ADMITTED, token }
    else Access type OPEN, or previously admitted
        PS->>DB: INSERT participant (ADMITTED)
        PS->>PTF: buildJoinedResponse(...)
        PTF-->>PS: LiveKit JWT
        PS-->>FE_P: KnockMeetingResponse { status: JOINED, token }
    end

    FE_P->>LK: LiveKitRoom.connect(url, token)
    LK-->>FE_P: Connected (publish mic/cam tracks)

    Note over LK: participant_joined webhook fires
    LK->>MC: POST /api/livekit/webhook (participant_joined)
    MC->>PS: joinMeeting(code, userId)
    PS->>DB: activate participant row + save livekitSid
```

### 4.3 Presence — participant join and leave rendering

The frontend never uses STOMP to learn about presence changes mid-meeting. LiveKit's own
participant events drive the UI:

```mermaid
sequenceDiagram
    participant LK as LiveKit SFU
    participant FE as React SPA (MeetingRoom)
    participant DB as PostgreSQL

    Note over LK,FE: A new participant connects
    LK-->>FE: RoomEvent.ParticipantConnected
    FE->>FE: humanParticipants = livekitParticipants.filter(!isAgent)
    FE->>FE: remoteParticipants updated → MeetingStage re-renders tiles
    FE-->>FE: playJoinSound()

    Note over LK,FE: The same participant publishes their camera
    LK-->>FE: ParticipantEvent.TrackPublished
    FE->>FE: VideoTile: setTrackVersion(n+1) → re-evaluate track bindings
    FE->>FE: track.attach(videoRef.current)

    Note over LK,FE: Participant disconnects (or is kicked)
    LK-->>FE: RoomEvent.ParticipantDisconnected
    FE->>FE: humanParticipants updated → tile removed from grid
    FE-->>FE: playLeaveSound()
    LK->>DB: participant_left webhook → leftAt stamped
```

The `trackVersion` counter in `VideoTile` is the key mechanism: because LiveKit's client SDK
mutates track objects in-place (React cannot detect mutations), every track event on a
participant increments a numeric counter that forces React to re-evaluate the effect that
binds the track to the `<video>` element.

### 4.4 Chat

```mermaid
sequenceDiagram
    actor U as User
    participant FE as React SPA
    participant MSC as MeetingSignalingController
    participant CS as MeetingChatService
    participant DB as PostgreSQL

    U->>FE: Type message, press Enter
    FE->>MSC: STOMP /app/meeting/{code}/chat { message }
    MSC->>CS: saveChatMessage(code, userId, message)
    CS->>DB: INSERT meeting_chat
    CS-->>MSC: saved message with timestamp
    MSC-->>FE: STOMP /topic/meeting/{code}/chat → all browsers
    FE->>FE: setChatMessages([...prev, newMessage])
```

Chat is disabled by the host (`chatEnabled` in room metadata). The `MeetingSignalingController`
validates the setting before persisting; the frontend also hides the input for non-hosts when
`chatEnabled = false`.

### 4.5 Hand raise

Hand raise uses **LiveKit participant metadata** instead of STOMP, so the state is owned by
the SFU and survives a STOMP disconnect without any reconciliation.

```mermaid
sequenceDiagram
    actor P as Participant
    participant FE_P as Participant Browser
    participant LK as LiveKit SFU
    participant FE_H as Host Browser (and all others)

    P->>FE_P: Click "Raise Hand"
    FE_P->>FE_P: parseParticipantMetadata(localParticipant.metadata)
    FE_P->>LK: localParticipant.setMetadata(JSON.stringify({ ...meta, handRaised: true }))
    LK-->>FE_H: RoomEvent.ParticipantMetadataChanged(prevMeta, participant)
    FE_H->>FE_H: raisedHands state updated → "✋ Name" banner shown
    FE_H->>FE_H: playHandRaiseSound() (if newly raised, remote)
```

`raisedHands` is kept in **raise order**: new hands are appended; lowered or disconnected
hands are removed. This gives the host a fair queue.

### 4.6 Host moderation

```mermaid
sequenceDiagram
    actor H as Host
    participant FE_H as Host Browser
    participant FE_P as Target Browser
    participant MC as MeetingController
    participant HMS as HostModerationService
    participant LK as LiveKit SFU
    participant DB as PostgreSQL

    Note over H,LK: Kick a participant
    H->>FE_H: Click "Remove" on participant
    FE_H->>MC: DELETE /participants/{userId}/kick [JWT]
    MC->>HMS: kickParticipant(code, userId)
    HMS->>DB: participant.leftAt = now, disconnectReason = HOST_KICKED
    HMS->>LK: removeParticipant(meetingCode, identity)
    LK-->>FE_P: Disconnected (DisconnectReason.PARTICIPANT_REMOVED)
    LK-->>FE_H: RoomEvent.ParticipantDisconnected

    Note over H,LK: Server-mute a participant's mic
    H->>FE_H: Click "Mute" on participant
    FE_H->>MC: POST /participants/{userId}/mute { trackSid, muted: true }
    MC->>HMS: muteParticipant(code, userId, trackSid, true)
    HMS->>LK: muteParticipant(identity, trackSid)
    FE_H->>FE_H: forcedMutedIdentities updated → PUT /metadata (captionsActive stays)
    LK-->>FE_P: TrackMuted event → mic icon grayed
```

When the host switches access type to `OPEN`:

```mermaid
sequenceDiagram
    actor H as Host
    participant FE_H as Host Browser
    participant MC as MeetingController
    participant HMS as HostModerationService
    participant PS as MeetingParticipantService
    participant EP as MeetingEventPublisher

    H->>FE_H: Toggle "Open Access"
    FE_H->>MC: PUT /api/meetings/{code}/access-type { accessType: OPEN }
    MC->>HMS: setAccessType(code, OPEN)
    HMS->>DB: meeting.accessType = OPEN
    HMS->>PS: admitAllPending(meeting)
    loop For each PENDING participant
        PS->>DB: waitingRoomStatus = ADMITTED
        PS->>EP: broadcastToUser(PARTICIPANT_ADMITTED, token)
        EP-->>FE_waiting: STOMP token push → connect to SFU
    end
```

### 4.7 Meeting end

```mermaid
sequenceDiagram
    actor H as Host
    participant FE_H as Host Browser
    participant FE_P as All Other Browsers
    participant MC as MeetingController
    participant LS as MeetingLifecycleService
    participant LK as LiveKit SFU
    participant EP as MeetingEventPublisher
    participant DB as PostgreSQL

    H->>FE_H: Click "End for All"
    FE_H->>MC: POST /api/meetings/{code}/end [JWT]
    MC->>LS: endMeeting(code)
    LS->>DB: meeting.status = ENDED, actualEndTime = now
    LS->>DB: close all active participant rows
    LS->>LK: endRoom(meetingCode)

    Note over LK: room_finished webhook fires (ignored — already ENDED)
    LK-->>FE_P: DisconnectReason != CLIENT_INITIATED
    FE_P->>FE_P: bootstrapState = "ended" → "Meeting Ended" countdown → /home

    Note over LS,EP: WAITING participants receive MEETING_ENDED
    LS->>EP: broadcastToUser(MEETING_ENDED) for any PENDING rows
```

---

## 5. Legacy drawbacks and the current fixes

### 5.1 Problems in the legacy WebRTC mesh design

| Area | Problem |
|---|---|
| **Bandwidth (the mesh problem)** | In a 10-person meeting, each user uploaded 9 video streams and downloaded 9. Upload bandwidth saturated at ≈4–5 participants on typical home connections; video froze and calls dropped. |
| **CPU scaling** | Each browser encoded N-1 separate streams. At 10 participants, the local CPU ran 9 encoders simultaneously, causing thermal throttling on laptops. |
| **Renegotiation fragility** | Adding or removing tracks (camera toggle, screen-share start) required full SDP renegotiation with every peer. `useWebRTC.ts` had to coordinate N-1 simultaneous renegotiations. Race conditions across browsers caused "blank screen" failures. |
| **State synchronization** | Media state (muted, camera off) was broadcast manually via STOMP `sendMediaState`. If a message dropped, the UI and the actual WebRTC track state diverged silently. |
| **Presence tracking** | Presence relied on `SessionDisconnectEvent` from STOMP. A brief network hiccup caused a full leave/rejoin cycle in the UI rather than a transparent reconnection. |
| **No server-side features** | A P2P mesh cannot support simulcast (multiple quality layers per stream), active speaker detection, adaptive bitrate, server-side recording, or waiting-room admission. |
| **God controller** | `MeetingSignalingController` handled join, leave, signal relay, media state, hand raise, and chat — a textbook SRP violation that made adding new features risky. |
| **Participant cap** | The original `default-max-participants: 10` was a soft ceiling imposed by the bandwidth math. The current SFU default is 50. |

### 5.2 How the current design fixes each one

| Theme | Fix |
|---|---|
| **Bandwidth** | **SFU routing.** Each browser uploads one stream to LiveKit; the SFU fans it out. Upload bandwidth per participant is O(1) not O(N). |
| **CPU** | **Simulcast + dynacast.** The browser sends two quality layers; LiveKit forwards only the layer each receiver can handle (`adaptiveStream: true`, `dynacast: true`). Off-screen tiles receive the low-quality layer. |
| **Renegotiation** | **SFU owns tracks.** Track publish/subscribe and quality switching are managed by the SFU. The browser calls `localParticipant.setCameraEnabled(bool)` once; LiveKit handles all downstream effects. |
| **State sync** | **Participant metadata.** Mute/unmute, hand raise, language preferences, and `captionsOpen` are stored as JSON on the LiveKit participant and broadcast atomically by the SFU to all peers. No STOMP state; no divergence. |
| **Presence** | **Native LiveKit events.** `RoomEvent.ParticipantConnected/Disconnected` are driven by the SFU heartbeat. Reconnection is transparent; the browser does not leave and rejoin. |
| **Server-side features** | **Host moderation via LiveKit server API.** `HostModerationService` calls `LiveKitService.removeParticipant`, `muteParticipant`, and `updateRoomMetadata` directly against the SFU. Spotlight, forced mute, and room-wide toggles are all server-enforced. |
| **SOLID decomposition** | The god controller is gone. Ten focused services under `service/meeting/`, each owning one concern. `MeetingSignalingController` now routes only chat and caption demand. |
| **Participant cap** | **50 participants** (LiveKit default; configurable via room options). |

### 5.3 The big picture of the change

```mermaid
flowchart LR
    subgraph Legacy
        L1["P2P mesh\n(O(N²) bandwidth)"]
        L2["STOMP SDP/ICE relay"]
        L3["Manual media state sync"]
        L4["SessionDisconnect presence"]
        L5["God controller\n~500 lines"]
        L6["10-participant cap"]
    end
    subgraph Current
        C1["SFU: one upload,\nN selective forwards"]
        C2["LiveKit owns\nall media state"]
        C3["Participant metadata\natomic sync"]
        C4["SFU heartbeat\nseamless reconnect"]
        C5["SOLID: 10 focused\nmeeting/* services"]
        C6["50-participant default"]
    end
    L1 --> C1
    L2 --> C2
    L3 --> C3
    L4 --> C4
    L5 --> C5
    L6 --> C6
```

---

## 6. Live captions — pipeline and flows

### 6.1 Overview

Live captions transcribe each speaker's microphone audio in near-real time and display
attributed text in a shared captions panel. The feature is **demand-gated**: ASR only runs
when at least one participant has the panel open, saving compute when nobody wants captions.

All transport (audio track subscription, caption delivery) goes through the LiveKit SFU.
The Spring backend is **not on the latency-critical path** for captions — it only handles the
demand gate (a metadata flag on the room) and best-effort persistence of finalized utterances.

### 6.2 Architecture

```mermaid
flowchart TB
    subgraph Browser["Browser (per participant)"]
        MIC["Microphone track\n(published to SFU)"]
        PANEL["CaptionsPanel.tsx\nuseLiveCaptions hook\nRoomEvent.DataReceived\ntopic = 'captions'"]
        STOMP_SUB["STOMP captions/subscribe\n(isCaptionsOpen → true)"]
    end

    subgraph Spring["Spring Backend"]
        CDS["CaptionDemandService\nper-meeting subscriber set\n3-second grace period"]
        LKS["LiveKitService\nsetRoomCaptionsActive()"]
        CC["CaptionCallbackController\nPOST /internal/meetings/{code}/captions\n(X-Worker-Secret)"]
        CS["CaptionService\n→ PostgreSQL (one row/utterance)"]
    end

    subgraph SFU["LiveKit SFU"]
        ROOM_META["room.metadata\ncaptionsActive: true/false"]
        AUDIO_TRACK["Speaker audio tracks"]
        DATA_CH["Data channel\ntopic = 'captions'"]
    end

    subgraph CaptionAgent["Caption Agent (Python, livekit-agents)"]
        JOIN["Join room (hidden worker)"]
        VAD["Energy VAD\nper speaker track\n~2–3s utterance boundary"]
        ASR["Transcriber.transcribe(chunk, lang)\nEN → faster-whisper base.en\nEGY → NeMo EgypTalk\n(model = black box)"]
        FWD["STTSegmentsForwarder\npublish to 'captions' topic\nattributed to speaker"]
        BATCH["callback.py\nbatch POST to Spring"]
    end

    STOMP_SUB -->|"subscribe"| CDS
    CDS -->|"0→1: true\n1→0 + 3s grace: false"| LKS
    LKS --> ROOM_META

    CaptionAgent --> JOIN
    JOIN -->|"poll captionsActive"| ROOM_META
    ROOM_META -- "captionsActive=true" --> VAD
    AUDIO_TRACK --> VAD
    VAD --> ASR
    ASR --> FWD
    FWD --> DATA_CH
    DATA_CH --> PANEL
    ASR --> BATCH
    BATCH -->|"X-Worker-Secret"| CC --> CS
```

### 6.3 The demand gate in detail

`CaptionDemandService` tracks a **per-meeting set of STOMP session IDs** representing
participants currently watching captions. It uses session IDs (not user IDs) so that multiple
tabs of the same user are counted independently and a closed tab cannot pin captions on.

```
0 subscribers  →  captionsActive = false  (agent subscribes but skips ASR)
1st subscriber →  captionsActive = true   (agent starts transcribing immediately)
last leaves    →  schedule clear after 3s grace (cancel if anyone re-subscribes)
tab hard-close →  SessionDisconnectEvent removes the session from all meeting sets
```

On a STOMP disconnect (tab close, network drop), `SessionDisconnectEvent` automatically calls
`CaptionDemandService.removeSession`, which schedules the same graced clear. This ensures
captions are never permanently stuck ON by a crashed client.

### 6.4 Model routing

The caption agent reads each speaker's `spokenLanguageCode` from their LiveKit participant
metadata (embedded in the join token by `ParticipantTokenFactory`). It routes to one of two
models:

| `spokenLanguageCode` | Model | Notes |
|---|---|---|
| `EN` | faster-whisper `base.en` | CPU-viable, ~2-3s cadence |
| `EGY` | NeMo EgypTalk (`EgypTalk-ASR-v2`) | CPU-viable per AI team |
| `ASR_BACKEND=mock` | `MockTranscriber` | Returns placeholder text; full pipeline still runs |

There is no auto-detection and no multilingual fallback. Since `spokenLanguageCode` is required
at registration, the agent always has a deterministic routing decision.

### 6.5 Display: the data channel path

The caption agent publishes each finalized utterance as a **JSON packet on the `captions` data
channel** (unreliable, targeted at participants with `captionsOpen=true` in their metadata):

```json
{
  "id": "<uuid>",
  "text": "Hello, how are you?",
  "speakerIdentity": "42",
  "final": true,
  "spokenLanguageCode": "EN"
}
```

`useLiveCaptions` listens to `RoomEvent.DataReceived` for the `"captions"` topic. It maintains
a `Map<id, segment>` so that interim updates (if added in future) replace the previous version
of the same utterance in place. The captions are then passed to `groupCaptionSegments`, which
coalesces rapid consecutive segments from the same speaker into rolling turns (Google-Meet style)
before they reach `CaptionsPanel`.

> **Why not `useTranscriptions()`?** The LiveKit JS component library exposes a
> `useTranscriptions()` hook that reads the `lk.transcription` text stream. On the self-hosted
> LiveKit server version used by Ishara (v1.12.0), `publish_transcription` from the agent is
> delivered as a `DataReceived` event and is **not bridged** to the text stream. Using
> `useTranscriptions()` renders nothing. `useLiveCaptions` listens directly to
> `RoomEvent.DataReceived`, which carries correct speaker attribution via `participant.identity`.

### 6.6 Persistence

Finalized utterances are batched and POSTed to `POST /internal/meetings/{code}/captions` with
an `X-Worker-Secret` header. `CaptionCallbackController` validates the secret and delegates to
`CaptionService`, which writes one row per utterance:
`{ id, meeting, speaker(User), spokenLanguage, text, spokenAt }`.

Persistence is **decoupled** from the live display path. If the callback is briefly unreachable,
captions still render — the live panel and the DB persistence are fully independent.

### 6.7 Live captions flow

```mermaid
sequenceDiagram
    actor P as Participant (opens captions)
    actor S as Speaker
    participant FE_P as Participant Browser
    participant STOMP as Spring STOMP
    participant CDS as CaptionDemandService
    participant LK as LiveKit SFU
    participant CA as Caption Agent
    participant DB as PostgreSQL

    P->>FE_P: Toggle captions panel ON
    FE_P->>STOMP: STOMP /app/meeting/{code}/captions/subscribe
    STOMP->>CDS: subscribe(code, sessionId)
    alt first subscriber (0→1)
        CDS->>LK: setRoomCaptionsActive(code, true)
        LK-->>CA: RoomEvent.RoomMetadataChanged → captionsActive=true
    end

    FE_P->>LK: localParticipant.setMetadata({..., captionsOpen: true})

    S->>LK: Speaks → microphone track
    CA->>CA: VAD detects utterance boundary (~2-3s)
    CA->>CA: Transcriber.transcribe(chunk, "EN") → "Hello"
    CA->>LK: publishData({ id, text, speakerIdentity }, topic="captions",\ntarget = participants with captionsOpen=true)
    LK-->>FE_P: RoomEvent.DataReceived (topic="captions")
    FE_P->>FE_P: useLiveCaptions → setSegments → CaptionsPanel renders "Speaker: Hello"

    CA->>STOMP: POST /internal/meetings/{code}/captions (X-Worker-Secret, batch)
    STOMP->>DB: CaptionService INSERT utterance row

    P->>FE_P: Toggle captions panel OFF
    FE_P->>STOMP: STOMP /app/meeting/{code}/captions/unsubscribe
    STOMP->>CDS: unsubscribe(code, sessionId)
    alt last subscriber (1→0)
        CDS->>CDS: schedule clearIfEmpty (3s grace)
        CDS->>LK: setRoomCaptionsActive(code, false)
        LK-->>CA: captionsActive=false → stop ASR
    end
```

---

## 7. Real-time sign-language translation — pipeline and flows

### 7.1 Overview

Real-time sign translation lets a Deaf or hard-of-hearing participant communicate in sign
language during a meeting. The browser captures the signer's body keypoints using
**MediaPipe Holistic**, streams them to a server-side **sign agent** over the LiveKit data
channel, and the agent returns translated text that appears in the captions panel alongside
speech captions.

The Conformer CTC model that converts a keypoint sequence into a gloss sequence is a black box.
This section documents the capture pipeline, the keypoint wire format, the segmentation
mechanism, and the delivery path — everything except the model internals.

### 7.2 Architecture

```mermaid
flowchart TB
    subgraph Browser["Browser (signer)"]
        CAM["Camera track\n(LocalVideoTrack)"]
        MP["useMediaPipeHolistic\nMediaPipe Holistic WASM\n@30fps from canvas"]
        FQ["frameQueueRef\nRawKeypoints[]"]
        SEG["useSignSegmentControl\nSPACE key → start/end\ntopic = 'sign-segment'"]
        PUB["useSignKeypointPublisher\ntopic = 'sign-keypoints'\nevery 100ms\n(manual: only while recording)"]
        ASSEMBLE["assembleIsharah()\n86 keypoints × (x,y) = 172 floats\nbody-centric normalization"]
    end

    subgraph SFU["LiveKit SFU"]
        DC_KP["Data channel\ntopic = 'sign-keypoints'"]
        DC_SEG["Data channel\ntopic = 'sign-segment'"]
        DC_ST["Data channel\ntopic = 'sign-text'"]
    end

    subgraph SignAgent["Sign Agent (Python, livekit-agents)"]
        BUF["KeypointBuffer\naccumulates frames per signer"]
        INFER["Conformer CTC model\n(black box)\nkeypoints → glosses"]
        CTRL["Segment control listener\ntopic = 'sign-segment'"]
        REPLY["publish sign-text\nJSON { id, text, speakerIdentity, signerTag }"]
    end

    subgraph Browser2["Browser (all participants)"]
        LC["useLiveCaptions\nRoomEvent.DataReceived\ntopic = 'sign-text'\n→ 'Name [ArSL]' badge"]
    end

    CAM --> MP --> FQ
    SEG --> DC_SEG --> CTRL --> BUF
    FQ --> ASSEMBLE --> PUB --> DC_KP --> BUF
    BUF --> INFER --> REPLY --> DC_ST --> LC
```

### 7.3 MediaPipe keypoint capture

`useMediaPipeHolistic` loads MediaPipe Holistic from CDN. It draws the local camera track onto
an off-screen canvas at ~30fps and feeds each frame to the MediaPipe Holistic model, which
returns:

| Landmark set | Count | Indices in wire format |
|---|---|---|
| Right hand | 21 landmarks × (x, y) | 0–41 |
| Left hand | 21 landmarks × (x, y) | 42–83 |
| Lips (19 key points) | 19 × (x, y) | 84–121 |
| Pose (25 key points) | 25 × (x, y) | 122–171 |

**Total: 86 landmarks × 2 = 172 floats** per frame.

`assembleIsharah()` applies **body-centric normalization**: coordinates are translated so the
chest midpoint (midpoint of left and right shoulder) becomes the origin, and then scaled by the
shoulder width. Missing landmarks (not detected) are kept as exactly `0.0` — the convention the
model uses for absent data. If pose detection itself fails (both shoulders are zero), the
function returns an all-zero vector rather than producing NaN.

### 7.4 Segmentation modes

The model must receive a **temporally bounded sequence** of keypoints representing a single
sign gesture ("utterance"). Two segmentation modes exist, controlled by the environment
variable `VITE_SIGN_SEGMENTATION`:

| Mode | Default | How boundaries are determined |
|---|---|---|
| **manual** (`VITE_SIGN_SEGMENTATION=manual`) | **Yes** | The signer presses SPACE to start an utterance and SPACE again to end it. |
| **continuous** | No | A sliding window fed at a fixed rate; the server uses a time-based window. |

**Manual mode** is the production default because it gives the signer explicit control, avoids
the continuous mode's frame-dropping artifacts (the MediaPipe capture rate varies; the server's
fixed-size window expected exactly N frames per batch), and ensures the model always receives a
complete gesture without padding.

`useSignSegmentControl` listens for `keydown` events with `code === "Space"`. It skips events
while the user is typing in a text input (`INPUT`, `TEXTAREA`, `contentEditable`). On each
toggle, it publishes a reliable JSON packet to the `sign-segment` topic:

```json
{ "action": "start" | "end", "signerIdentity": "42", "seq": 123 }
```

If the user toggles signing off mid-utterance, the hook's cleanup function automatically
publishes an `"end"` signal to prevent stranded open segments on the server.

### 7.5 Keypoint wire format

`useSignKeypointPublisher` emits a batch every 100ms while `isSigningActive` is true.

In **manual mode**, frames are only emitted while `segmentRecordingRef.current === true` (SPACE
held open). If the camera is muted mid-segment, the queue is discarded and nothing is sent —
the server should not receive zero-padded frames for a real gesture segment.

The wire format is a raw binary `Float32Array`:

```
[ seq (1 float) | frameCount (1 float) | frame0[172] | frame1[172] | ... ]
```

`frameCount` is variable — the server reads it to know how many frames follow, so N can differ
per batch. The server's `_decode_keypoint_batch` uses `frameCount` directly.

### 7.6 Design evolution: continuous → manual

The **continuous mode** was the first implementation. It sent a steady stream of 2 frames every
100ms, padding with the last known frame (or zeros on camera-off) to keep the server's sliding
window fed. Two problems emerged:

1. **Frame dropping:** MediaPipe's inference rate is ~5–10 fps at load; the 100ms batch interval
   drained the queue faster than new frames arrived, causing mostly-padding batches that diluted
   the real gesture content.
2. **Model alignment:** the Conformer CTC model was trained on complete, non-padded sequences.
   A sequence that was 60% last-frame padding looked nothing like training data.

**Manual SPACE-key segmentation** solves both: only real captured frames are sent, only while a
gesture is actively being signed. The model receives a clean sequence of exactly the frames the
signer produced.

### 7.7 Signing control broadcast

When a participant toggles signing on, they broadcast a `signing-ctrl` packet to all
participants so their captions panel opens automatically:

```json
{ "action": "start" | "stop", "signerIdentity": "42" }
```

Every other client listens to `RoomEvent.DataReceived` on the `"signing-ctrl"` topic. On
`"start"`, it calls `setIsCaptionsOpen(true)`. On `"stop"`, it leaves the panel open — the
observer can close it manually.

### 7.8 Real-time sign translation flow

```mermaid
sequenceDiagram
    actor Si as Signer
    participant FE_S as Signer Browser
    participant LK as LiveKit SFU
    participant FE_O as Observer Browser
    participant SA as Sign Agent

    Si->>FE_S: Click "Sign" button (toggleSigning)
    FE_S->>FE_S: isSigningActive = true\nuseMediaPipeHolistic mounts
    FE_S->>LK: publishData({action:"start",signerIdentity}, signing-ctrl)
    LK-->>FE_O: DataReceived (signing-ctrl) → setIsCaptionsOpen(true)

    Si->>FE_S: Press SPACE (start utterance)
    FE_S->>LK: publishData({action:"start",...}, sign-segment, reliable)
    LK-->>SA: DataReceived (sign-segment) → KeypointBuffer.open_segment(signerIdentity)

    loop Every 100ms while recording
        FE_S->>FE_S: assembleIsharah(rawKp) → normalised Float32[172]
        FE_S->>LK: publishData([seq,N,...frames], sign-keypoints, unreliable)
        LK-->>SA: DataReceived (sign-keypoints) → KeypointBuffer.add_frames(signerIdentity, frames)
    end

    Si->>FE_S: Press SPACE (end utterance)
    FE_S->>LK: publishData({action:"end",...}, sign-segment, reliable)
    LK-->>SA: DataReceived (sign-segment) → KeypointBuffer.close_segment(signerIdentity)
    SA->>SA: Conformer CTC inference → glosses → text (model = black box)
    SA->>LK: publishData({id, text, speakerIdentity, signerTag:"ArSL"}, sign-text)
    LK-->>FE_O: DataReceived (sign-text)
    FE_O->>FE_O: useLiveCaptions: segment { speakerName:"Ahmed [ArSL]" }
    FE_O->>FE_O: CaptionsPanel renders "Ahmed [ArSL]: Hello"
```

### 7.9 Caption panel: unified speech + sign

Both caption streams — speech (`"captions"` topic) and sign (`"sign-text"` topic) — are
consumed by the **same** `useLiveCaptions` hook and merged into the same `LiveCaptionSegment[]`
array. The only difference in rendering is the display name: sign segments append the
`signerTag` (e.g. `[ArSL]`) to distinguish them from speech.

```typescript
// Speech caption: segment.speakerName = "Alice"
// Sign translation: segment.speakerName = "Ahmed [ArSL]"
```

`groupCaptionSegments` coalesces rapid consecutive segments from the same speaker/signer into
one rolling line (like Google Meet), preventing the panel from flickering with many short
updates.

---

## 8. Summary

Ishara's real-time meeting subsystem is a **three-layer stack** that converts a standard video
call into an accessible, barrier-free communication platform:

### Meeting platform

The platform migrated from a WebRTC mesh (O(N²) bandwidth, fragile renegotiation,
STOMP-signaled SDP/ICE) to a **LiveKit SFU** (O(N) bandwidth, server-managed track routing,
no client-side renegotiation). The backend now only mints tokens, manages the join/waiting-room
handshake, and processes four signed webhooks that keep PostgreSQL in sync with the live SFU
state. All ten `service/meeting/*` classes have exactly one responsibility; the 500-line god
service is gone. The waiting room is serverless-polling-free: every state transition (admit,
deny, meeting-started) is pushed over the STOMP socket or the LiveKit event system.

### Live captions

The caption agent is a hidden LiveKit worker that subscribes to every speaker's clean unmixed
audio track and routes to the correct ASR model (`EN` → faster-whisper, `EGY` → NeMo EgypTalk)
based on the `spokenLanguageCode` the speaker embedded in their LiveKit participant metadata at
join time. A **demand gate** (`CaptionDemandService` + room metadata `captionsActive`) ensures
ASR only runs when at least one participant has the panel open. Captions are delivered over the
LiveKit data channel directly to the browser — Spring is not on the latency path. Finalized
utterances are persisted asynchronously via a secret-authenticated internal callback.

### Real-time sign translation

The signer's browser runs **MediaPipe Holistic** to extract 86 body landmarks per frame,
normalizes them in body-centric coordinates, and streams batches of `Float32` keypoints over
the LiveKit data channel to the sign agent. **Manual SPACE-key segmentation** gives the signer
explicit control over utterance boundaries, eliminates the padding artifacts of the earlier
continuous sliding-window approach, and delivers clean sequences to the Conformer CTC model.
Translation results flow back over a separate data channel and are merged into the same captions
panel as speech, with a language badge (`[ArSL]`) distinguishing sign output from voice.

The net result is an architecture where:
- **Media never touches the backend** (SFU routes everything).
- **AI inference runs in dedicated workers** (caption agent, sign agent), independently scaled.
- **All real-time state is pushed** (LiveKit events, STOMP, data channels) — no polling anywhere.
- **The meeting platform, captions, and sign translation are cleanly layered**, sharing the
  same transport and the same captions panel without duplicating any mechanism.

---

## 9. Reference — key source files

### Meeting platform — backend

| Concern | File |
|---|---|
| Creation (instant/later/scheduled), start, cancel, end, webhook ACTIVE transition | `service/meeting/MeetingLifecycleService.java` |
| Knock, admit, deny, sticky re-admission, deny cooldown, LiveKit SID linking | `service/meeting/MeetingParticipantService.java` |
| Kick, server-mute, room-metadata update, access-type switch | `service/meeting/HostModerationService.java` |
| Read-only queries (detail, participants, user's list) | `service/meeting/MeetingQueryService.java` |
| Chat persistence and retrieval | `service/meeting/MeetingChatService.java` |
| STOMP destination naming and `MeetingEventMessage` construction | `service/meeting/MeetingEventPublisher.java` |
| Caption demand gate (subscriber set, grace clear, `captionsActive`) | `service/meeting/CaptionDemandService.java` |
| Cross-cutting: getCurrentUser, getMeetingByCode, requireHost | `service/meeting/MeetingAccess.java` |
| LiveKit token construction + `KnockMeetingResponse` building | `service/meeting/ParticipantTokenFactory.java` |
| REST endpoints: create, knock, admit, kick, mute, metadata, chat history | `controller/MeetingController.java` |
| STOMP endpoints: chat, caption subscribe/unsubscribe | `controller/MeetingSignalingController.java` |
| Signed LiveKit webhook receiver | `controller/LiveKitWebhookController.java` |
| LiveKit server API wrapper (token generation, room operations, metadata) | `service/LiveKitService.java` |

### Meeting platform — frontend

| Concern | File |
|---|---|
| Root meeting component: LiveKitRoom wrapper, bootstrap state machine | `pages/MeetingRoom/MeetingRoom.tsx` |
| Backend state (detail, chat, participants, STOMP subscriptions) | `pages/MeetingRoom/MeetingRoom.tsx` → `useMeetingBackendState` |
| Video tile grid (focus/grid/carousel layout, screen-share) | `pages/MeetingRoom/components/MeetingStage/MeetingStage.tsx` |
| Per-participant track binding (`trackVersion` trick) | `pages/MeetingRoom/components/MeetingStage/VideoTile.tsx` |
| Captions panel render (per-speaker lines, sign badge) | `pages/MeetingRoom/components/MeetingStage/CaptionsPanel.tsx` |
| Media controls (mic, cam, screen-share, hand raise, captions toggle, signing) | `pages/MeetingRoom/components/MeetingControlBar/MeetingControlBar.tsx` |
| Host controls sidebar (moderation toggles, access type, waiting room) | `pages/MeetingRoom/components/HostControlsSidebar/HostControlsSidebar.tsx` |
| Room/participant metadata parsing | `utils/livekitMetadata.ts` |

### Live captions

| Concern | File |
|---|---|
| Caption demand gate (subscriber set, grace clear) | `service/meeting/CaptionDemandService.java` |
| Finalized utterance persistence | `service/meeting/CaptionService.java` |
| Caption callback endpoint (`/internal/meetings/{code}/captions`) | `controller/CaptionCallbackController.java` |
| Caption + sign segment consumer (merges both streams) | `pages/MeetingRoom/hooks/useLiveCaptions.ts` |
| Caption agent entry point (VAD, routing, forwarder, batch callback) | `ai/caption-agent/agent.py` |
| ASR model routing (`WhisperTranscriber`, `NemoTranscriber`, `MockTranscriber`) | `ai/caption-agent/transcriber.py` |
| Translation seam (passthrough in v1) | `ai/caption-agent/translator.py` |
| Spring callback batcher | `ai/caption-agent/callback.py` |

### Real-time sign translation

| Concern | File |
|---|---|
| MediaPipe Holistic capture + frame queue | `pages/MeetingRoom/hooks/useMediaPipeHolistic.ts` |
| Keypoint assembly, body-centric normalization, wire-format packing | `pages/MeetingRoom/hooks/useSignKeypointPublisher.ts` |
| SPACE-key segmentation control (start/end signals) | `pages/MeetingRoom/hooks/useSignSegmentControl.ts` |
| Sign agent entry point (keypoint buffer, inference, sign-text publish) | `ai/sign-agent/agent.py` |
| Keypoint buffer (frame accumulation, segment open/close) | `ai/sign-agent/keypoint_buffer.py` |
| Conformer CTC inference (model = black box) | `ai/sign-agent/translator.py` |
| Wire-format constants (topic names, FEATURE_DIM = 172) | `ai/sign-agent/constants.py` |
