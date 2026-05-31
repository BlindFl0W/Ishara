# Pages & Component Hierarchy

This document maps out the user interface (UI) views, layout configurations, and component relationships in the Ishara React client application.

---

## Page Routing & Access Matrix

All views are mapped inside `App.tsx` and governed by the following access rules:

| Route | View | Layout Wrapper | Access Type |
|---|---|---|---|
| `/` | `Landing` | None (Direct) | Public |
| `/login` | `Login` | `AuthLayout` | Public |
| `/register` | `Register` | `AuthLayout` | Public |
| `/forgot-password` | `ForgotPassword` | `AuthLayout` | Public |
| `/home` | `Dashboard` | `HomeLayout` | Protected |
| `/home/upload` | `Upload` | `HomeLayout` | Protected |
| `/home/upload/history` | `History` | `HomeLayout` | Protected |
| `/home/profile` | `Profile` | `HomeLayout` | Protected |
| `/home/settings` | `Settings` | `HomeLayout` | Protected |
| `/join/:code` | `JoinMeeting` | `MeetingLayout` | Protected |
| `/meeting/:code` | `MeetingRoom` | `MeetingLayout` | Protected |

---

## View Breakdowns & Component Layouts

### 1. Landing Page (`/`)
An aesthetic onboarding portal with fluid CSS grids and hover micro-animations.
* **Layout Structure**:
  * `Header`: Navigation links, App logo, and login/register action buttons.
  * `HeroSection`: Visual translation pipeline mock and "Get Started" triggers.
  * `FeaturesSection`: Cards describing real-time sign language conversion and meeting translation features.
  * `Footer`: Licensing and development credits.

### 2. Authentication Pages (`/login`, `/register`, `/forgot-password`)
All authorization screens use the standard `AuthLayout` wrapper, which centers the forms on a modern glassmorphic background card.
* **Component Framework**:
  * Form inputs are managed with `react-hook-form` and validated using strict `zod` schemas prior to API dispatch.
  * Form schemas enforce parameters: non-empty fields, valid emails, and minimum password lengths (8 characters).
  * Uses `FormInput` for custom inline error labeling.

### 3. Main Dashboard Pages (`/home/**`)
Rendered within `HomeLayout`, which structures the dashboard grid using a persistent side-navigation rail (routing options) and a header showing user details.

#### A. Dashboard Index (`/home`)
* **`MeetingsList`**: Queries upcoming scheduled sessions or active video rooms.
* **`MeetingCard`**: Renders meeting code, title, schedule time, and a dynamic button ("Join" for active rooms, or "Start" if the user is the host of a scheduled meeting).
* **`CreateMeetingModal`**: Interactive dialog prompting the user for meeting parameters (Title, scheduled dates, and settings like `muteOnJoin` or `chatEnabled`).

#### B. Sign Language Video Upload (`/home/upload`)
* **`Dropzone`**: Integrates `react-dropzone`. Validates file constraints, filters file types, and binds drag events.
* **Form Inputs**: Let the user select the source Sign Language (e.g., "Arabic Sign Language") and the target Spoken Language (e.g., "Arabic").
* **Progress Panel**: Displays real-time file upload indicators. Once the upload commits, it redirects the user to the Translation History list.

#### C. Translation History (`/home/upload/history`)
* **Filters**: Lets users filter records by status (`PROCESSING`, `COMPLETED`, `FAILED`).
* **History List**: Renders summaries of translation requests.
  * **Completed Row**: Shows translated text, detected sign language glosses, and a download/play button.
  * **Failed Row**: Shows error messages and renders a "Retry" button.
  * **Processing Row**: Renders a spinning status loader.

---

## Meeting & Collaboration Views

The video meeting interface is structured inside the [MeetingLayout](file:///e:/Eng/Graduation%20Project/Ishara/frontend/ishara-front/src/layouts/MeetingLayout.tsx) to isolate camera media capture contexts.

### 1. Join Lobby Page (`/join/:code`)
An intermediary staging panel where participants adjust settings before entering the room.
* **`LobbyHeader`**: Displays room title, host name, and capacity checks.
* **`VideoPreview`**: Renders a local camera canvas using `localStream` to verify camera feeds.
* **`JoinSettings`**: Toggles local microphone and camera status prior to connecting. Contains the final "Join Meeting" action button.

```
       ┌────────────────────────────────────────────────────────┐
       │ LobbyHeader: "Meeting Room X - Hosted by HostName"     │
       ├──────────────────────────┬─────────────────────────────┤
       │                          │                             │
       │     [ VideoPreview ]     │       [ JoinSettings ]      │
       │   (Local Camera Canvas)  │  - Microphone Toggle [ON]   │
       │                          │  - Camera Toggle     [ON]   │
       │                          │                             │
       │                          │      [ Join Meeting ]       │
       └──────────────────────────┴─────────────────────────────┘
```

---

### 2. Meeting Room Page (`/meeting/:code`)
Renders the complete collaborative space, aligning active grids, sidebar chat logs, and actions.
* **`MeetingStage`**:
  * Arranges participant frames dynamically using a flexible grid layout based on participant count.
  * Renders an array of `<VideoTile />` components.
* **`VideoTile`**:
  * Accepts a `MediaStream` object containing dynamic streams (local or WebRTC remote).
  * Hooks the stream up to an HTML5 `<video>` tag with `autoPlay` and `playsInline`.
  * Displays participant name, overlay indicator badges (mic muted, camera off, screen sharing active, hand raised status).
* **`MeetingControlBar`**:
  * Located at the bottom of the interface.
  * Triggers media actions: `toggleMic`, `toggleCam`, and `toggleScreenShare` via `useMeetingMedia`.
  * Triggers meeting control signals: `toggleHandRaiseLocal()`, `leaveMeeting()`, or `endMeeting()` (available only to the host).
  * Provides a toggle button to slide the text chat sidebar in/out of view.
* **`MeetingSidebar`**:
  * Renders the chat panel and the participant user list.
  * Chat panel maps messages with timestamps and usernames, providing an input field calling `sendChatMessage()`.

---

## Core Shared Components

* **`ProtectedRoute`**: A higher-order component checking auth state via JWT verification prior to rendering nested child `<Outlet />` nodes.
* **`FormInput`**: Standard styling wrapper for input boxes, incorporating auto-focus, labels, and error classes.
* **`LoadingSpinner`**: A centered CSS-animated circle rendering during API transitions.
* **`TranslationToast`**: Customized global toast alert mapping file translation status events (pops up automatically upon translation completion).
