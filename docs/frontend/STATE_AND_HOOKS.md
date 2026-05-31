# Frontend State & Hooks

This document details the React state management architecture, custom hooks, WebRTC orchestration, and real-time STOMP messaging flow on the client side of the Ishara application.

---

## Context Architecture & Flow

To optimize resources and ensure that browser device capture (camera/microphone) is active only during meetings, the context providers are separated into two distinct levels:

```
[BrowserRouter]
  └── [AppProvider] (Global)
        ├── [LanguageProvider]  ← Fetches/stores language lists (sign & spoken)
        └── [TranslationProvider] ← Holds current video file translation upload state
```
*Separate Meeting context wrapper:*
```
[ProtectedRoute]
  └── [MeetingLayout]
        └── [MeetingMediaProvider] (Scoped) ← Active only for /join/:code and /meeting/:code
              └── [Outlet (JoinMeeting / MeetingRoom)]
```

---

## React Contexts

### 1. `LanguageContext`
Provides access to supported sign and spoken languages fetched from the backend.
* **State**: `signLanguages` (array), `spokenLanguages` (array), `isLoading`, and `error`.
* **Flow**: Fetches languages on component mount using `languageService.getLanguages()`.
* **Export**: Hook `useLanguages()` exposes lists and loading states.

### 2. `TranslationContext`
Manages file selection, upload parameters, and processing results for the video translation page.
* **State**: `file` (selected file), `sourceLang` / `targetLang` codes, `uploadProgress`, `isLoading`, `result` (`TranslationResponse`), and `error`.
* **Methods**: `setFile`, `uploadAndTranslate()`, `resetTranslationState()`.

### 3. `MeetingMediaProvider`
Lazy-loaded within `MeetingLayout`. Encapsulates raw device streams and prevents device-on state leaks.
* **State**: 
  * `localStream` (`MediaStream` containing mic and camera tracks)
  * `screenStream` (`MediaStream` containing screen share video track)
  * `isMicOn`, `isCamOn`, `isScreenSharing` (booleans)
  * Device errors (`micError`, `camError`, `screenError`)
* **Core Logic**:
  * Captures mic track using `navigator.mediaDevices.getUserMedia({ audio: true })`.
  * Captures camera track using `navigator.mediaDevices.getUserMedia({ video: true })`.
  * Captures screen share track using `navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })`.
  * Generates a new unified `MediaStream` containing active tracks via `updateStreamTrack()` to supply to WebRTC connections.
  * Listens to the screen share track's `onended` event to detect when the user stops sharing via browser UI controls.

---

## Custom Hooks

### 1. `useMeeting`
Orchestrates the lifecycle of a meeting, acting as the coordination hub between the UI layout, STOMP subscriptions, and the peer-to-peer WebRTC connection.

* **Initialization Phase**:
  1. Fetches current authenticated user info.
  2. Queries initial meeting data, ICE servers, and chat logs in parallel.
  3. Transitions status `initializing` → `connecting`.
  4. Calls `stompService.connect()`, passing the client's JWT access token in authorization headers.
  5. Upon connection, transitions to `connected` and broadcasts a `JOIN` message to the broker.

* **STOMP Broker Channel Subscriptions**:
  * **Meeting Events (`/topic/meeting/{code}`)**: Handles dynamic mesh joining/leaving.
    * `PARTICIPANT_JOINED`: Registers the new participant in local state and initiates a WebRTC connection by calling `sendOffer()`.
    * `PARTICIPANT_LEFT`: Removes the participant from state and terminates their corresponding `RTCPeerConnection`.
    * `MEDIA_STATE_CHANGED` / `HAND_RAISED` / `SCREEN_SHARE`: Updates the states of corresponding participant grids.
    * `MEETING_ENDED`: Forces client state transition to `ended`, kills local media streams, and clears connections.
  * **Text Chat (`/topic/meeting/{code}/chat`)**: Appends incoming `ChatMessageResponse` logs to local history state.
  * **Signaling Channel (`/user/queue/meeting/signal`)**: Feeds incoming signaling payloads directly into the WebRTC state engine.

---

### 2. `useWebRTC`
Orchestrates the peer-to-peer mesh topology. Every client acts as a peer and establishes a direct connection with every other participant in the room.

```
                  ┌──────────────────────┐
                  │                      │
                  │   STOMP Broker       │
                  │   (Signaling Relay)  │
                  │                      │
                  └─▲───▲─────────▲────▲─┘
                    │   │         │    │
       SDP / ICE    │   │         │    │  SDP / ICE
      Candidates    │   │         │    │ Candidates
     ┌──────────────┘   │         │    └─────────────┐
     │                  │         │                  │
┌────▼───────┐          │         │           ┌──────▼─────┐
│            ├──────────┼─────────┼───────────►            │
│  Client A  │          │         │           │  Client B  │
│            ◄──────────┼─────────┼───────────┤            │
└────▲───────┘          │         │           └──────▲─────┘
     │                  │         │                  │
     │      P2P Media   │         │   P2P Media      │
     │      (WebRTC)    │         │   (WebRTC)       │
     └──────────────────┼─────────┼──────────────────┘
                        │         │
                        │         │  P2P Media
                    ┌───▼───┐ ┌───▼───┐
                    │Peer C │ │Peer D │
                    └───────┘ └───────┘
```

#### Key Capabilities:
* **RTCPeerConnection Registry**: Maintains an active map of `userId -> RTCPeerConnection` inside an ES6 `Map` reference (`peerConnectionsRef`).
* **Connection Initiation (`sendOffer`)**:
  * Triggered by `useMeeting` when a new user joins.
  * Instantiates a fresh `RTCPeerConnection` configured with dynamic ICE STUN/TURN server URLs.
  * Appends active mic, camera, and screen share tracks.
  * Calls `createOffer()`, updates the local description, and transmits the SDP payload via STOMP.
* **Signaling Engine (`handleSignalingMessage`)**:
  * **`OFFER`**: Processes incoming WebRTC offers from joining peers. Configures remote SDP descriptions, creates replies (`createAnswer`), updates local descriptions, and sends answers back to the initiator.
  * **`ANSWER`**: Matches answer parameters with original offers, establishing the active P2P pipeline.
  * **`ICE_CANDIDATE`**: Appends candidate packets from the signaling server using `pc.addIceCandidate()` to resolve optimal routing paths.
* **Renegotiation (`onnegotiationneeded`)**:
  * Triggers automatically when tracks are dynamically modified (e.g. screen sharing is toggled). Only the initiator generates fresh offers to renegotiate connection parameters.
* **Track Synchronization (React Effects)**:
  * When `localStream` changes (camera/mic toggling), the hook loops through active peer senders and calls `replaceTrack()`.
    > [!TIP]
    > `replaceTrack()` swaps stream tracks without triggering a full WebRTC renegotiation offer/answer cycle, preventing lag or temporary frame dropouts.
  * If a media track is disabled, `replaceTrack(null)` is sent, causing the remote grid to render a muted placeholder.

---

### 3. `useTranslationPolling`
Provides a fallback mechanism to query video translations if WebSockets fail.
* **Behavior**: Periodically queries `/api/translations/{id}` using a exponential-backoff polling loop. It clears its interval immediately once translation status changes to `COMPLETED` or `FAILED`.

### 4. `useTranslationNotifications`
Establishes a global WebSocket channel listener (`/user/queue/translation/status`).
* **Behavior**: Subscribes on application boot. When the backend completes processing a translation job, a toast notification with the video title, translation summary, and direct links to translation history is popped up.
