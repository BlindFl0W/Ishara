# Legacy Real-Time Meeting Architecture (Pre-LiveKit)

This document describes the legacy real-time meeting implementation used in Ishara before the migration to LiveKit SFU. It is preserved for historical context and to understand the original design decisions and limitations.

## Overview

The original architecture relied on a **Full WebRTC Mesh Topology** combined with a **Spring Boot WebSocket (STOMP) backend** for signaling, chat, and meeting events.

In this architecture, there was no central media server. Every participant's browser established a direct peer-to-peer (P2P) connection (`RTCPeerConnection`) with every other participant in the room. The Spring Boot backend acted merely as a message broker, routing control messages (SDP offers, answers, ICE candidates, and application state) but never touching the actual audio/video streams.

---

## 1. Backend Infrastructure: STOMP over WebSocket

The backend (`ishara-back`) utilized Spring WebSockets with an in-memory STOMP broker to facilitate real-time communication.

### 1.1 Connection & Authentication
- **Endpoint**: `/ws` (and `/ws-sockjs`, `/ws-raw`)
- **Authentication**: JWT tokens were extracted during the STOMP `CONNECT` frame via `WebSocketAuthInterceptor`.
- **Session Management**: Upon successful connection, the user's ID and email were cached in the STOMP session attributes.

### 1.2 Channel Layout
The STOMP broker used two main prefixes:
- `/topic/...` : Broadcast channels (one-to-many).
- `/user/queue/...` : Private channels (one-to-one).

Specific topics used for meetings:
- `/topic/meeting/{code}/events`: Used for `PARTICIPANT_JOINED`, `PARTICIPANT_LEFT`, media toggles, and hand raises.
- `/topic/meeting/{code}/chat`: Used for broadcasting text chat messages.
- `/user/queue/meeting/signal`: Used for private P2P WebRTC signaling (offers, answers, ICE candidates).

### 1.3 `MeetingSignalingController`
This was the central router for meeting messages:
- **`joinMeeting / leaveMeeting`**: Handled DB updates (creating/closing `MeetingParticipant` records) and broadcast presence events.
- **`relaySignal`**: The core of the WebRTC handshake. It received a `SignalMessage` from one user, stamped it with the sender's ID, and routed it to the specific target user's private queue.
- **`updateMediaState / toggleHandRaise`**: Handled DB updates for media/hand-raise state and broadcast the changes.
- **`sendChat`**: Persisted chat to the DB and broadcast it.

### 1.4 Auto-Disconnect Handling
`WebSocketEventListener` listened for `SessionDisconnectEvent`s (e.g., when a user closed their browser tab). It looked up the disconnected STOMP session ID, found the corresponding `MeetingParticipant` record, marked them as left (`leftAt = now()`), and broadcast a `PARTICIPANT_LEFT` event to remaining peers.

---

## 2. Frontend Infrastructure: React + StompJS + WebRTC

The frontend (`ishara-front`) managed complex state machines to orchestrate the STOMP connection and multiple WebRTC peer connections.

### 2.1 STOMP Client (`stomp.service.ts`)
A wrapper around `@stomp/stompjs` that managed the WebSocket lifecycle, subscribing to the necessary topics and providing methods to send payloads (e.g., `sendJoin`, `sendSignal`, `sendMediaState`).

### 2.2 Meeting Orchestrator (`useMeeting.ts`)
This hook managed the high-level meeting state:
1. **HTTP Hydration**: Fetched meeting details, chat history, and ICE servers via REST.
2. **WebSocket Handshake**: Connected to the STOMP broker and sent a `join` message.
3. **Event Handling**: Listened to STOMP events. When `PARTICIPANT_JOINED` was received, it triggered the WebRTC hook to initiate a connection with the newcomer.
4. **State Sync**: Watched local media state (mic/cam toggles) and sent `sendMediaState` messages to the backend when changes occurred.

### 2.3 WebRTC Mesh Manager (`useWebRTC.ts`)
This hook was responsible for the heavy lifting of P2P media transmission:
- **Peer Connection Map**: Maintained a `Map<number, RTCPeerConnection>` mapping user IDs to their respective connection objects.
- **Remote Streams Map**: Maintained a `Map<number, MediaStream>` for rendering remote video tiles.
- **Signaling Flow**:
  - **Initiator**: When a new participant joined, existing participants acted as initiators. They created an `RTCPeerConnection`, added local tracks, generated an SDP `OFFER`, and sent it via STOMP `sendSignal`.
  - **Receiver**: The newcomer received the `OFFER`, created their `RTCPeerConnection`, applied the remote description, generated an `ANSWER`, and sent it back.
  - **ICE Candidates**: Both sides generated ICE candidates (network routing info) and trickled them to each other via STOMP.
- **Track Renegotiation**: When a user toggled their camera/mic or started screen sharing, the hook had to dynamically add/remove tracks from all existing `RTCPeerConnection`s and trigger an `onnegotiationneeded` event to send new SDP offers.

### 2.4 Media Management (`MeetingMediaProvider.tsx`)
A React Context that manually wrapped the Browser APIs (`navigator.mediaDevices.getUserMedia` and `getDisplayMedia`) to acquire local audio/video tracks. These tracks were then fed into `useWebRTC.ts` to be attached to peer connections.

---

## 3. The Signaling Flow (Example)

1. **Alice** is in the room.
2. **Bob** joins. Bob's frontend sends a STOMP `/app/meeting/{code}/join`.
3. Backend saves Bob to the DB and broadcasts `PARTICIPANT_JOINED` to the `/topic`.
4. Alice receives `PARTICIPANT_JOINED`.
5. Alice's `useWebRTC` creates a new `RTCPeerConnection` for Bob, adds her camera track, creates an `OFFER`, and sends it to `/app/meeting/{code}/signal` targeting Bob.
6. Backend routes the `OFFER` to Bob's private `/user/queue`.
7. Bob receives the `OFFER`, sets up his `RTCPeerConnection`, and replies with an `ANSWER` targeting Alice.
8. Both sides exchange `ICE_CANDIDATE` messages until a direct P2P path is found.
9. Video/Audio begins flowing directly between Alice and Bob's browsers.

---

## 4. Limitations That Necessitated Migration

While this mesh architecture works well for 1-to-1 or small group calls (3-4 people), it has severe limitations that drove the migration to LiveKit (SFU):

1. **Bandwidth and CPU Limitations (The Mesh Problem)**:
   In a mesh network, every participant must encode and upload their video stream separately to *every other participant*. In a 10-person meeting, each user is uploading 9 video streams and downloading 9 streams. This rapidly saturates consumer upload bandwidth and CPU, leading to frozen video and dropped calls.
2. **State Synchronization Complexity**:
   Managing media state (who is muted, whose camera is off) required manual STOMP broadcasts (`sendMediaState`). This frequently fell out of sync with the actual WebRTC track state (e.g., if a STOMP message was dropped, a user might appear unmuted in the UI but have no audio track).
3. **Renegotiation Fragility**:
   Adding or removing tracks mid-call (e.g., toggling a camera or starting a screen share) required triggering WebRTC renegotiations (new Offers/Answers). This logic in `useWebRTC.ts` was complex and prone to race conditions across different browsers.
4. **Lack of Advanced Features**:
   A P2P mesh cannot support features like Simulcast (sending multiple quality layers), server-side recording, active speaker detection, or adaptive bitrate (adjusting quality based on receiver's bandwidth). An SFU (Selective Forwarding Unit) like LiveKit is required for these capabilities.
5. **Connection Reliability**:
   Relying on STOMP `SessionDisconnectEvent`s for presence tracking meant that brief network hiccups caused users to fully "leave" and "rejoin" the meeting visually, rather than seamlessly reconnecting the media streams.
