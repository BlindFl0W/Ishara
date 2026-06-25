import { useEffect, useRef, type RefObject } from "react";
import { useRoomContext } from "@livekit/components-react";
import type { LocalVideoTrack } from "livekit-client";
import type { RawKeypoints } from "./useMediaPipeHolistic";

// ── Wire-contract constants (must match ai/sign-agent/constants.py) ───────────
const KEYPOINT_TOPIC = "sign-keypoints";
const FEATURE_DIM = 172;         // 86 keypoints × (x, y) — body-centric normalised
const BATCH_INTERVAL_MS = 100;   // emit every ~100ms

// Segmentation mode — must match the server's SIGN_SEGMENTATION.
//   "manual"  → SPACE-key push-to-segment: stream REAL frames only, while recording.
//   otherwise → continuous sliding-window stream (the default; pads to keep the
//               server window fed).
const SEGMENTATION_MODE: "continuous" | "manual" =
  import.meta.env.VITE_SIGN_SEGMENTATION === "manual" ? "manual" : "continuous";

function computeCropParams(w: number, h: number) {
  const crop = Math.min(w, h);
  return {
    sx: w / crop,
    sy: h / crop,
    ox: (w - crop) / (2.0 * crop),
    oy: (h - crop) / (2.0 * crop),
  };
}

export function assembleIsharah(rawKp: RawKeypoints): Float32Array {
  const { sx, sy, ox, oy } = computeCropParams(rawKp.width, rawKp.height);
  const kp = new Float32Array(FEATURE_DIM); // initialized to 0.0

  // 1. Right Hand (0 to 20)
  const hasRightHand = rawKp.rightHand.some(v => v !== 0);
  if (hasRightHand) {
    for (let i = 0; i < 21; i++) {
      kp[i * 2] = rawKp.rightHand[i * 2] * sx - ox;
      kp[i * 2 + 1] = rawKp.rightHand[i * 2 + 1] * sy - oy;
    }
  }

  // 2. Left Hand (21 to 41)
  const hasLeftHand = rawKp.leftHand.some(v => v !== 0);
  if (hasLeftHand) {
    for (let i = 0; i < 21; i++) {
      kp[(21 + i) * 2] = rawKp.leftHand[i * 2] * sx - ox;
      kp[(21 + i) * 2 + 1] = rawKp.leftHand[i * 2 + 1] * sy - oy;
    }
  }

  // 3. Lips (42 to 60)
  const hasLips = rawKp.lips19.some(v => v !== 0);
  if (hasLips) {
    for (let i = 0; i < 19; i++) {
      kp[(42 + i) * 2] = rawKp.lips19[i * 2] * sx - ox;
      kp[(42 + i) * 2 + 1] = rawKp.lips19[i * 2 + 1] * sy - oy;
    }
  }

  // 4. Pose (61 to 85)
  const hasPose = rawKp.pose25.some(v => v !== 0);
  if (hasPose) {
    for (let i = 0; i < 25; i++) {
      kp[(61 + i) * 2] = rawKp.pose25[i * 2] * sx - ox;
      kp[(61 + i) * 2 + 1] = rawKp.pose25[i * 2 + 1] * sy - oy;
    }
  }

  // Body-centric normalization
  // Shoulder landmarks are pose[11] = row 72 (left) and pose[12] = row 73 (right)
  const l_sh_x = kp[72 * 2];
  const l_sh_y = kp[72 * 2 + 1];
  const r_sh_x = kp[73 * 2];
  const r_sh_y = kp[73 * 2 + 1];

  // If pose is not detected both shoulders will be 0.0.
  // Python's normalise_sequence would produce NaN (0-0)/(0) then sanitize to 0.
  // We match that: if shoulders are undetected, return all-zeros.
  const poseDetected = hasPose && (l_sh_x !== 0 || l_sh_y !== 0 || r_sh_x !== 0 || r_sh_y !== 0);
  if (!poseDetected) {
    return new Float32Array(FEATURE_DIM); // all zeros — matches Python NaN→0 sanitization
  }

  const chest_x = (l_sh_x + r_sh_x) / 2.0;
  const chest_y = (l_sh_y + r_sh_y) / 2.0;

  const sh_w = Math.sqrt((l_sh_x - r_sh_x) ** 2 + (l_sh_y - r_sh_y) ** 2);
  const sh_w_clipped = Math.max(sh_w, 1e-6);

  const normed = new Float32Array(FEATURE_DIM);
  for (let i = 0; i < 86; i++) {
    const kx = kp[i * 2];
    const ky = kp[i * 2 + 1];

    // If the landmark is missing (not detected), keep it as 0.0 exactly.
    // The model expects 0.0 to represent missing data.
    if (kx === 0 && ky === 0) {
      normed[i * 2] = 0.0;
      normed[i * 2 + 1] = 0.0;
      continue;
    }

    let nx = (kx - chest_x) / sh_w_clipped;
    let ny = (ky - chest_y) / sh_w_clipped;

    if (isNaN(nx) || !isFinite(nx)) nx = 0.0;
    if (isNaN(ny) || !isFinite(ny)) ny = 0.0;

    normed[i * 2] = nx;
    normed[i * 2 + 1] = ny;
  }

  return normed;
}

/** Pack a variable-length batch of normalised frames into the wire format:
 *  [seq, frameCount, ...frame0(172), ...frame1(172), ...].  The server's
 *  _decode_keypoint_batch reads frameCount, so N may vary per batch. */
function packBatch(seq: number, frames: Float32Array[]): Uint8Array {
  const n = frames.length;
  const buf = new Float32Array(2 + n * FEATURE_DIM);
  buf[0] = seq;
  buf[1] = n;
  for (let i = 0; i < n; i++) {
    buf.set(frames[i], 2 + i * FEATURE_DIM);
  }
  return new Uint8Array(buf.buffer);
}

export function useSignKeypointPublisher(
  active: boolean,
  cameraTrack: LocalVideoTrack | undefined,
  _rawKpRef: RefObject<RawKeypoints | null>,
  frameQueueRef: RefObject<RawKeypoints[]>,
  // Manual mode only: true while a SPACE-key utterance is being recorded.
  segmentRecordingRef?: RefObject<boolean>,
): void {
  const room = useRoomContext();
  const seqRef = useRef(0);
  const lastFrameRef = useRef<Float32Array | null>(null);

  useEffect(() => {
    if (!active || !room) return;

    let seq = seqRef.current;

    // Reset last frame ref when publisher starts/stops
    lastFrameRef.current = null;

    // ── Manual (SPACE-key) segmentation: send only REAL captured frames, and only
    // while an utterance is being recorded. No zeros, no LAST_FRAME padding, no
    // fixed 2-per-batch — the server accumulates exactly what was signed (SD-8).
    const emitManual = (s: number) => {
      const queue = frameQueueRef.current;
      const recording = !!segmentRecordingRef?.current;
      if (!recording) {
        if (queue) queue.length = 0; // drop pre-roll so the next segment starts clean
        return;
      }
      if (!queue || queue.length === 0) return; // nothing captured this tick

      const isCameraActive = !!cameraTrack && !cameraTrack.isMuted;
      if (!isCameraActive) {
        queue.length = 0; // camera dropped mid-segment: don't pad with zeros
        return;
      }

      const frames: Float32Array[] = [];
      while (queue.length > 0) {
        frames.push(assembleIsharah(queue.shift()!));
      }
      if (s % 50 === 0) {
        console.log(`[Publisher/manual] seq=${s} | sent ${frames.length} real frame(s)`);
      }
      room.localParticipant.publishData(packBatch(s, frames), {
        reliable: false,
        topic: KEYPOINT_TOPIC,
      });
    };

    // ── Continuous sliding-window stream (default): pad to a steady 2 frames/batch
    // so the server's window stays fed (zeros on cam-off flush a stale translation).
    const emitContinuous = (s: number) => {
      const queue = frameQueueRef.current;
      const isCameraActive = !!cameraTrack && !cameraTrack.isMuted;

      // Prevent latency buildup: if there are more than 4 frames, drop the oldest to keep only the last 2
      if (queue && queue.length > 4) {
        queue.splice(0, queue.length - 2);
      }

      let f1: Float32Array;
      let f2: Float32Array;
      let source: string;

      if (!isCameraActive) {
        // If camera is muted/off, discard any cached frames and send all zeros
        lastFrameRef.current = null;
        if (queue) {
          queue.length = 0; // Clear the queue completely
        }
        const zeros = new Float32Array(FEATURE_DIM);
        f1 = zeros;
        f2 = zeros;
        source = 'ZEROS(cam-off)';
      } else if (queue && queue.length >= 2) {
        const rawF1 = queue.shift()!;
        const rawF2 = queue.shift()!;
        f1 = assembleIsharah(rawF1);
        f2 = assembleIsharah(rawF2);
        lastFrameRef.current = f2;
        source = 'QUEUE(2)';
      } else if (queue && queue.length === 1) {
        const rawF1 = queue.shift()!;
        f1 = assembleIsharah(rawF1);
        f2 = f1;
        lastFrameRef.current = f1;
        source = 'QUEUE(1)';
      } else {
        // Empty queue: use last frame if available, otherwise fallback to zeros
        const fallback = lastFrameRef.current || new Float32Array(FEATURE_DIM);
        f1 = fallback;
        f2 = fallback;
        source = lastFrameRef.current ? 'LAST_FRAME' : 'ZEROS(empty-queue)';
      }

      // Debug log every 50 batches (~5 seconds)
      if (s % 50 === 0) {
        const sample = Array.from(f1.slice(0, 6)).map(v => v.toFixed(3));
        console.log(
          `[Publisher] seq=${s} | camActive=${isCameraActive} | ` +
          `qLen=${queue?.length ?? 0} | source=${source} | ` +
          `track.muted=${cameraTrack?.isMuted} | sample=[${sample.join(', ')}]`
        );
      }

      room.localParticipant.publishData(packBatch(s, [f1, f2]), {
        reliable: false,
        topic: KEYPOINT_TOPIC,
      });
    };

    const id = window.setInterval(() => {
      if (!room.localParticipant) return;

      seq = (seq + 1) & 0xffffff; // wrap at 24-bit to stay in float32 precision
      seqRef.current = seq;

      if (SEGMENTATION_MODE === 'manual') {
        emitManual(seq);
      } else {
        emitContinuous(seq);
      }
    }, BATCH_INTERVAL_MS);

    return () => window.clearInterval(id);
  }, [active, room, cameraTrack, frameQueueRef, segmentRecordingRef]);
}
