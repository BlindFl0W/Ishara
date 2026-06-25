# Meeting Lifecycle and Media Flow (LiveKit SFU & STOMP)

This document details how the Ishara frontend manages meeting initialization, user presence, audio/video track updates, and out-of-band signaling.

---

## Architecture Overview

Ishara utilizes a Selective Forwarding Unit (SFU) architecture powered by **LiveKit** for media transport and real-time state sync. Out-of-band communication (like persistent chat messaging and immediate meeting termination signals) is handled via a **STOMP WebSocket** connection to the Spring Boot backend broker.

```mermaid
sequenceDiagram
    autonumber
    actor User as Participant
    participant Lobby as Join Lobby Page
    participant App as MeetingRoom.tsx
    participant useM as useMeeting Hook
    participant useLK as useLiveKitRoom Hook
    participant Backend as Backend Service
    participant LK_SFU as LiveKit SFU Server
    
    User->>Lobby: Select Mic & Cam options
    Lobby->>App: Navigate with mic/cam settings
    App->>useM: Initialize hook
    useM->>Backend: 1. Get meeting details & chat history
    useM->>Backend: 2. Get LiveKit Token & URL
    Backend-->>useM: Return token + ws:// url
    useM->>useLK: Trigger LiveKit Room setup with URL/Token
    useLK->>LK_SFU: Establish WebSocket Connection (Room.connect)
    LK_SFU-->>useLK: Connected to room
    useLK->>LK_SFU: Publish initial Mic/Cam tracks
    useM->>Backend: Connect STOMP WebSocket for Chat
```

---

## 1. How a Meeting Starts

### Lobby Preview (`JoinMeeting.tsx`)
Before entering the meeting, the user is presented with a pre-join lobby. Here, the hook `usePreviewMedia.ts` requests temporary user media permissions to render a local camera feed and test controls. When the user clicks **"Join"**, the local preview stream is closed to release device locks, and the toggle selections (e.g., `micOn` and `camOn`) are passed to the `/meeting/:code` route state.

### Initialization & Token Handshake (`useMeeting.ts`)
When [MeetingRoom.tsx](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/pages/MeetingRoom/MeetingRoom.tsx) loads, it invokes the [useMeeting.ts](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/hooks/useMeeting.ts) hook. The hook handles the setup sequentially:
1. **Fetch Configuration & Auth Credentials:**
   - Calls `meetingService.getMeetingDetail(meetingCode)` to load participants metadata and check user roles.
   - Calls `meetingService.getChatHistory(meetingCode)` to populate the chat sidebar history.
   - Queries `livekitService.getToken(meetingCode)` to retrieve a JWT connection token and the LiveKit SFU URL from the Spring Boot backend.
2. **Connect to STOMP Broker:**
   - Establishes a lightweight WebSocket connection for chat and administrative events (e.g., detecting if a host terminates a session).
3. **Trigger LiveKit connection:**
   - Updates state with the retrieved URL and Token, which dynamically starts the connection sequence inside `useLiveKitRoom.ts`.

### Room Connection (`useLiveKitRoom.ts`)
Within [useLiveKitRoom.ts](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/hooks/useLiveKitRoom.ts):
- A new `Room` instance is instantiated using adaptive streaming options (`adaptiveStream: true` automatically lowers quality for off-screen tiles, and `dynacast: true` reduces resolution when screen size shrinks).
- Listeners are registered to handle room events like participant join/leave, track publication, track mute, and disconnection.
- Connects to the SFU server using `newRoom.connect(url, token)`.
- If successful, it automatically publishes the local user's tracks if requested by the initial lobby setup:
  ```typescript
  if (initialMicOn) {
    await newRoom.localParticipant.setMicrophoneEnabled(true);
  }
  if (initialCamOn) {
    await newRoom.localParticipant.setCameraEnabled(true);
  }
  ```

---

## 2. Participant Presence (Joiners & Leavers)

Presence state is managed inside the LiveKit client room session, meaning clients do not need to send custom join/leave signaling messages over STOMP.

### When a Participant Joins
1. A new participant connects to the LiveKit server.
2. The LiveKit SFU automatically notifies other clients in the room.
3. The event `RoomEvent.ParticipantConnected` fires in [useLiveKitRoom.ts](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/hooks/useLiveKitRoom.ts).
4. The hook queries the current participant map via `room.remoteParticipants.values()` and updates the React state array `remoteParticipants`.
5. [MeetingStage.tsx](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/pages/MeetingRoom/components/MeetingStage/MeetingStage.tsx) re-evaluates the active layouts and assigns a `<VideoTile />` to the new user.

### When a Participant Leaves
- **Regular Departure:** When a user clicks **"Leave"**, the client executes `disconnectLiveKit()` (which calls `room.disconnect()`) and disconnects STOMP. On other clients, `RoomEvent.ParticipantDisconnected` fires. The remote participants state is sync-updated, removing the corresponding video frame.
- **Abnormal Disconnections:** If a user loses connection, the LiveKit server detects the heartbeat failure, drops the participant from the room, and broadcasts the event so that remaining clients instantly clean up their layout.
- **Meeting Ended by Host:** If the meeting is ended:
  1. The host invokes `meetingService.endMeeting(meetingCode)`.
  2. The backend invalidates the LiveKit room session and publishes a `MEETING_ENDED` event on the STOMP channel `/topic/meeting/{code}/events`.
  3. All clients receive the STOMP event, close their local connections, transition state to `ended`, and trigger a redirect countdown back to the dashboard.

---

## 3. Tracking and Rendering Audio & Video Tracks

WebRTC track changes are dynamic and occur entirely inside mutable objects owned by the LiveKit Client SDK. Because React does not detect mutations on existing object references, Ishara uses a tracking loop to update the interface.

### The React Render Trick: `trackVersion`
In [VideoTile.tsx](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/pages/MeetingRoom/components/MeetingStage/VideoTile.tsx), a numeric state `trackVersion` is defined:
```typescript
const [trackVersion, setTrackVersion] = useState(0);
```
An effect subscribes to all track modifications on the participant object. Whenever a track is published, unpublished, muted, unmuted, subscribed, or unsubscribed, the version is incremented:
```typescript
const onTrackChange = () => setTrackVersion(n => n + 1);

lkParticipant.on(ParticipantEvent.TrackSubscribed, onTrackChange);
lkParticipant.on(ParticipantEvent.TrackUnsubscribed, onTrackChange);
lkParticipant.on(ParticipantEvent.TrackMuted, onTrackChange);
lkParticipant.on(ParticipantEvent.TrackUnmuted, onTrackChange);
lkParticipant.on(ParticipantEvent.LocalTrackPublished, onTrackChange);
lkParticipant.on(ParticipantEvent.LocalTrackUnpublished, onTrackChange);
```
This forces React to evaluate the effects that bind video feeds to the actual HTML elements on every track mutation.

### Binding Media to DOM Elements
Inside `VideoTile.tsx`, the hook interacts with the DOM elements via React refs:

```typescript
const videoRef = useRef<HTMLVideoElement>(null);
const audioRef = useRef<HTMLAudioElement>(null);
```

#### 1. Rendering Video (Camera or Screenshare)
An effect checks the active track version, fetches the correct source track publication (`Track.Source.Camera` or `Track.Source.ScreenShare`), and attaches it:
```typescript
useEffect(() => {
  const el = videoRef.current;
  if (!lkParticipant || !el) return;

  const trackSource = isScreenSharePlayer 
    ? Track.Source.ScreenShare 
    : Track.Source.Camera;

  const publication = lkParticipant.getTrackPublication(trackSource);
  const track = publication?.track;

  if (track) {
    track.attach(el); // Standard LiveKit attachment: binds the track to the <video> DOM node
  } else {
    el.srcObject = null;
  }

  return () => {
    if (track) {
      track.detach(el); // Safely detach tracks to prevent memory leaks on tile unmount
    }
  };
}, [lkParticipant, isScreenSharePlayer, trackVersion]);
```

#### 2. Playing Audio (Microphone)
For remote participants, audio must be attached to an invisible `<audio>` element so it plays on the system output. Local audio is never attached to prevent local feedback/echo.
```typescript
useEffect(() => {
  const el = audioRef.current;
  if (!lkParticipant || isLocal || !el) return;

  const publication = lkParticipant.getTrackPublication(Track.Source.Microphone);
  const track = publication?.track;

  if (track) {
    track.attach(el); // Binds microphone stream to <audio> DOM node
  }

  return () => {
    if (track) {
      track.detach(el);
    }
  };
}, [lkParticipant, isLocal, trackVersion]);
```

---

## 4. Toggling Media & Signaling Actions

All media state changes requested by controls at the bottom of the room are processed using the LiveKit Client API and synchronized instantly to other clients via the SFU.

- **Mute / Unmute Microphone:** 
  Toggled by running `room.localParticipant.setMicrophoneEnabled(!isMicEnabled)`.
- **Toggle Camera:** 
  Toggled by running `room.localParticipant.setCameraEnabled(!isCamEnabled)`.
- **Toggle Screen Share:** 
  Toggled by running `room.localParticipant.setScreenShareEnabled(!isScreenShareEnabled)`. When active, it behaves as a separate video source, and the grid updates to presentation layout.
- **Hand Raise:**
  Uses LiveKit's dynamic participant metadata system. When toggled, the client updates its metadata:
  ```typescript
  const currentMeta = parseMetadata(room.localParticipant.metadata);
  const newMeta = { ...currentMeta, handRaised: !currentMeta.handRaised };
  room.localParticipant.setMetadata(JSON.stringify(newMeta));
  ```
  On all clients, `RoomEvent.ParticipantMetadataChanged` fires. The event callback updates the participant grid state, revealing or hiding the hand-raised badge overlaid on the user's video tile.
