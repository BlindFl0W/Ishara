import { useEffect, useRef } from "react";
import { useRoomContext } from "@livekit/components-react";

// ── Wire-contract constants (must match ai/sign-agent/constants.py) ───────────
const KEYPOINT_TOPIC = "sign-keypoints";
const FEATURE_DIM = 172;         // 86 keypoints × (x, y) — body-centric normalised
const BATCH_INTERVAL_MS = 100;   // emit every ~100ms → ~2–3 frames per batch at 24 fps
const FRAMES_PER_BATCH = 2;      // simulate ~24 fps: 2 frames per 100ms batch
const NORM_LO = -2.0;            // body-centric normalised range
const NORM_HI = 2.0;

// 86-keypoint layout (row indices in the 86×2 array, matching the training pipeline):
//   rows  0-20   right hand  (21 landmarks × 2)
//   rows 21-41   left hand   (21 landmarks × 2)
//   rows 42-60   lips        (19 landmarks × 2)
//   rows 61-85   body pose   (25 landmarks × 2)
// Zero-pad hand blocks ~30% of the time to simulate undetected hands.
const RIGHT_HAND_FLOATS = 21 * 2;   // 42
const LEFT_HAND_FLOATS  = 21 * 2;   // 42
const LIPS_FLOATS        = 19 * 2;   // 38
const POSE_FLOATS        = 25 * 2;   // 50

function _buildMockFrame(rng: () => number): Float32Array {
  const frame = new Float32Array(FEATURE_DIM);
  let offset = 0;

  // Right hand — present ~70% of frames
  if (rng() > 0.3) {
    for (let i = 0; i < RIGHT_HAND_FLOATS; i++) {
      frame[offset + i] = NORM_LO + rng() * (NORM_HI - NORM_LO);
    }
  }
  offset += RIGHT_HAND_FLOATS;

  // Left hand — present ~70% of frames
  if (rng() > 0.3) {
    for (let i = 0; i < LEFT_HAND_FLOATS; i++) {
      frame[offset + i] = NORM_LO + rng() * (NORM_HI - NORM_LO);
    }
  }
  offset += LEFT_HAND_FLOATS;

  // Lips — always present
  for (let i = 0; i < LIPS_FLOATS; i++) {
    frame[offset + i] = NORM_LO + rng() * (NORM_HI - NORM_LO);
  }
  offset += LIPS_FLOATS;

  // Body pose — always present
  for (let i = 0; i < POSE_FLOATS; i++) {
    frame[offset + i] = NORM_LO + rng() * (NORM_HI - NORM_LO);
  }

  return frame;
}

/**
 * MOCK sign-keypoint publisher.
 *
 * When `active` is true, emits a Float32Array batch every ~100ms on the
 * "sign-keypoints" LiveKit data topic. Each batch contains:
 *   [0]       = seq  (monotonic batch counter)
 *   [1]       = frameCount (FRAMES_PER_BATCH = 2)
 *   [2..2+N*172) = N frames × 172 body-centric-normalised floats
 *
 * Value distribution matches the real MediaPipe Holistic → normalise_sequence()
 * pipeline from ai/demo/realtime_conformer/test_video_inference.py:
 *   - Coordinates in [-2, 2] after body-centric normalisation
 *   - Hand blocks randomly zero-padded (~30% of frames) to simulate non-detection
 *
 * SWAP POINT: replace _buildMockFrame() with real MediaPipe Holistic output
 * (at 24 FPS, crop-space + body-centric normalised) for the real model slice.
 */
export function useSignKeypointPublisher(active: boolean): void {
  const room = useRoomContext();
  const seqRef = useRef(0);

  useEffect(() => {
    if (!active || !room) return;

    const BATCH_FLOATS = 2 + FRAMES_PER_BATCH * FEATURE_DIM;
    let seq = seqRef.current;

    const id = window.setInterval(() => {
      if (!room.localParticipant) return;

      seq = (seq + 1) & 0xffffff; // wrap at 24-bit to stay in float32 precision
      seqRef.current = seq;

      const buf = new Float32Array(BATCH_FLOATS);
      buf[0] = seq;
      buf[1] = FRAMES_PER_BATCH;
      for (let f = 0; f < FRAMES_PER_BATCH; f++) {
        const frame = _buildMockFrame(Math.random);
        buf.set(frame, 2 + f * FEATURE_DIM);
      }

      room.localParticipant.publishData(
        new Uint8Array(buf.buffer),
        { reliable: false, topic: KEYPOINT_TOPIC },
      );
    }, BATCH_INTERVAL_MS);

    return () => window.clearInterval(id);
  }, [active, room]);
}
