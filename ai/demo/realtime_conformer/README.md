# Ishara Real-Time Conformer Sign Language Demo

This module contains a standalone, real-time webcam demonstration for the **Isharah-1000 Conformer** sign language translation system. It allows developers and researchers to test the Conformer model using live camera streams, featuring a hands-free, gesture-triggered control loop.

---

## Key Features

* **Hands-Free Gestures**: Start and stop recordings using simple, natural hand gestures:
  * ✊ **Closed Fist (hold)**: Triggers recording start.
  * ✋ **Open Palm (hold)**: Triggers recording stop and starts prediction.
* **Performance Optimization (Conditional Execution)**:
  * **Idle State**: Runs *only* the lightweight **MediaPipe Gesture Recognizer** (low CPU/GPU overhead) to detect a start trigger. The heavy **MediaPipe Holistic** model is bypassed.
  * **Recording State**: Runs both the **Gesture Recognizer** (to listen for the stop palm gesture) and **MediaPipe Holistic** (complexity level 2) to collect keypoint tracks for the Conformer translation model.
* **Cross-Platform Path Compatibility**: Loads the Gesture Recognizer via a memory buffer to bypass Windows path resolution bugs inside MediaPipe's C++ layer.
* **Arabic Overlay Display**: Real-time HUD layout with BiDi-reordered and reshaped Arabic text overlay.

---

## Hardware & System Requirements

* **Webcam**: Standard USB or built-in webcam.
* **GPU**: CUDA-compatible GPU is highly recommended for low-latency Conformer inference (runs on CPU with higher latency).
* **Python**: Python 3.9 through 3.11 is recommended.

---

## Setup & Installation

### 1. Navigate to the Demo Directory
```bash
cd "ai/demo/realtime_conformer"
```

### 2. Set Up Virtual Environment (Recommended)
```bash
# Create environment
python -m venv .venv

# Activate environment (Windows PowerShell)
.\.venv\Scripts\Activate.ps1

# Activate environment (Linux/macOS)
source .venv/bin/activate
```

### 3. Install Dependencies
```bash
pip install -r requirements.txt
```

---

## Download Required Models

To run the live demo, you need to download and place the required model checkpoints:

### 1. MediaPipe Gesture Recognizer Model (`gesture_recognizer.task`)
This model detects your fist and palm gestures.
* **Download URL**: [Google MediaPipe Gesture Recognizer](https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task)
* **Destination Path**: `ai/models/gesture_recognizer.task`
  
  *Make sure to create the `models` folder under `ai/` if it does not exist.*

### 2. Isharah-1000 Conformer Checkpoint (`epoch_0677.pt`) [Primary]
This model translates the keypoint tracks into text.
* **Destination Path**: `isharah-1000-conformer-pose-dataset-keypoints-pytorch-default-v1/checkpoints_pose_challenge/epoch_0677.pt`

### 3. Fallback Conformer Checkpoint (`signlanguageconformer.pt`) [Backup]
If the primary checkpoint directory/file is missing, the demo automatically falls back to search for a backup checkpoint at this location:
* **Destination Path**: `ai/demo/assets/signlanguageconformer.pt`

---

## Directory Structure

Ensure your file tree looks similar to this:
```text
Ishara/
├── isharah-1000-conformer-pose-dataset-keypoints-pytorch-default-v1/
│   └── checkpoints_pose_challenge/
│       └── epoch_0677.pt             <-- Primary checkpoint path
└── ai/
    ├── models/
    │   └── gesture_recognizer.task   <-- Download & place here
    └── demo/
        ├── assets/
        │   └── signlanguageconformer.pt <-- Fallback checkpoint path
        └── realtime_conformer/
            ├── README.md
            ├── realtime_demo.py      <-- Live webcam script
            ├── requirements.txt
            └── ...
```

---

## Running the Demo

Run the main demo script from your activated virtual environment:
```bash
python realtime_demo.py
```

### Key Bindings & Commands
* **✊ Hold Closed Fist**: Starts recording. Keep hands in frame while signing.
* **✋ Hold Open Palm**: Stops recording, filters start/end padding, and runs the Conformer inference.
* **`R`**: Resets the last prediction state and HUD details.
* **`Q` or `ESC`**: Gracefully releases the webcam and quits the application.

---

## How It Works (For Developers)

```mermaid
graph TD
    A[Start webcam loop] --> B{Is Recording?}
    B -- No (Idle) --> C[Run Gesture Recognizer only]
    C --> D{Closed Fist Detected?}
    D -- Yes --> E[Set state to Recording]
    D -- No --> A
    B -- Yes --> F[Run Gesture Recognizer AND Holistic model]
    F --> G[Extract Pose/Hand/Face Landmarks]
    G --> H[Store Frame Keypoints]
    F --> I{Open Palm Detected?}
    I -- Yes --> J[Stop Recording & Trigger Conformer model]
    I -- No --> A
    J --> K[Format & Normalise Sequence]
    K --> L[CTC Greedy Decode to Arabic Text]
    L --> M[Update HUD Display]
    M --> A
```

### Client-Side Integration Blueprint
The gesture-triggering state logic is self-contained in the `GestureTrigger` class. It evaluates classifications on a frame-by-frame basis:
* `Closed_Fist` outputs start recording parameters.
* `Open_Palm` outputs stop recording parameters.

Since this pipeline uses MediaPipe Tasks, the exact same architecture is designed to be easily ported client-side to the browser (using `@mediapipe/tasks-vision` via WebAssembly) or mobile devices (iOS/Android SDKs). This allows client-side triggering, only transmitting keypoint coordinate sequences to the server during active recordings, which saves substantial network bandwidth and server resources.
