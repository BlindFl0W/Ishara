import { useEffect, useRef, useState } from "react";
import type { LocalVideoTrack } from "livekit-client";

// Define a type for MediaPipe raw keypoints matching our superset extraction
export interface RawKeypoints {
  rightHand: Float32Array; // 21 * 2
  leftHand: Float32Array;  // 21 * 2
  pose25: Float32Array;    // 25 * 2
  lips19: Float32Array;    // 19 * 2
  face33: Float32Array;    // 33 * 2
  width: number;
  height: number;
}

// ── Feature flag: mirror the camera horizontally before MediaPipe extraction ──
// The offline reference demo (ai/demo/realtime_conformer/realtime_demo_space_trigger.py)
// applies cv2.flip(frame, 1) BEFORE extracting keypoints, so its recorded skeletons live
// in mirrored/selfie space. Production historically sent the raw (un-mirrored) frame, which
// reflects every x-coordinate relative to the model's training convention (the body-centric
// normalisation is translation+scale only, so a left/right flip is NOT undone downstream).
// When enabled we flip the *pixels* onto a canvas and feed that to MediaPipe — byte-for-byte
// parity with the demo, including whatever handedness labelling the flip induces.
// Default ON (matches the reference demo). Set VITE_SIGN_MIRROR_INPUT=false to A/B the old path.
const MIRROR_INPUT = import.meta.env.VITE_SIGN_MIRROR_INPUT !== "false";

export function useMediaPipeHolistic(cameraTrack: LocalVideoTrack | undefined) {
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rawKpRef = useRef<RawKeypoints | null>(null);
  const frameQueueRef = useRef<RawKeypoints[]>([]);
  const holisticRef = useRef<any>(null);
  const videoElementRef = useRef<HTMLVideoElement | null>(null);
  // Offscreen canvas used to horizontally mirror the frame before MediaPipe (see MIRROR_INPUT).
  const mirrorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationFrameIdRef = useRef<number | null>(null);

  // Eagerly load MediaPipe script on mount
  useEffect(() => {
    let active = true;
    const scriptId = "mediapipe-holistic-script";
    let script = document.getElementById(scriptId) as HTMLScriptElement | null;

    const initHolistic = async () => {
      try {
        if (!active) return;
        const mpWindow = window as any;
        if (!mpWindow.Holistic) {
          throw new Error("Holistic constructor not found on window");
        }

        const holistic = new mpWindow.Holistic({
          locateFile: (file: string) => `https://cdn.jsdelivr.net/npm/@mediapipe/holistic@0.5.1675471629/${file}`,
        });

        holistic.setOptions({
          modelComplexity: 2,
          smoothLandmarks: true, // Locked after Stage 0 parity test
          enableSegmentation: false,
          refineFaceLandmarks: true,
          minDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });

        holistic.onResults((results: any) => {
          if (!active) return;
          
          const video = videoElementRef.current;
          const w = video ? video.videoWidth : 640;
          const h = video ? video.videoHeight : 480;

          // Debug: confirm MediaPipe is returning results
          const hasPose = !!(results.poseLandmarks?.length);
          if (frameQueueRef.current.length % 30 === 0) {
            console.log(
              `[MediaPipe] onResults: pose=${hasPose} rh=${!!results.rightHandLandmarks} lh=${!!results.leftHandLandmarks} qLen=${frameQueueRef.current.length}`
            );
          }

          // Extract the superset of landmarks
          const rawKp = extractRawLandmarks(results, w, h);
          rawKpRef.current = rawKp;

          // Push to queue and cap size at 10 to prevent memory leak/latency buildup
          frameQueueRef.current.push(rawKp);
          if (frameQueueRef.current.length > 10) {
            frameQueueRef.current.shift();
          }
        });

        await holistic.initialize();
        if (active) {
          holisticRef.current = holistic;
          setIsReady(true);
          console.log("[MediaPipe] Holistic initialized successfully");
        }
      } catch (err: any) {
        if (active) {
          console.error("[MediaPipe] Initialization failed:", err);
          setError(err.message || "Failed to initialize MediaPipe Holistic");
        }
      }
    };

    if (script) {
      if ((window as any).Holistic) {
        initHolistic();
      } else {
        script.addEventListener("load", () => {
          if (active) initHolistic();
        });
      }
    } else {
      script = document.createElement("script");
      script.id = scriptId;
      script.src = "https://cdn.jsdelivr.net/npm/@mediapipe/holistic@0.5.1675471629/holistic.js";
      script.async = true;
      script.addEventListener("load", () => {
        if (active) initHolistic();
      });
      script.addEventListener("error", () => {
        if (active) setError("Failed to load MediaPipe Holistic script from CDN");
      });
      document.head.appendChild(script);
    }

    return () => {
      active = false;
    };
  }, []);

  // Frame pumping loop based on cameraTrack
  useEffect(() => {
    let active = true;
    const mediaStreamTrack = cameraTrack?.mediaStreamTrack;

    console.log("[MediaPipe] useEffect triggered. cameraTrack present:", !!cameraTrack, "isReady:", isReady, "holistic present:", !!holisticRef.current);

    // Reset/clear the frame queue whenever the track resets or initializes
    frameQueueRef.current = [];

    if (!mediaStreamTrack || !isReady || !holisticRef.current) {
      console.log("[MediaPipe] useEffect exiting early - missing:", 
        !mediaStreamTrack ? "mediaStreamTrack" : "", 
        !isReady ? "isReady" : "", 
        !holisticRef.current ? "holistic" : ""
      );
      // Clean up previous frame loop if track goes away (user muted)
      if (animationFrameIdRef.current) {
        cancelAnimationFrame(animationFrameIdRef.current);
        animationFrameIdRef.current = null;
      }
      if (videoElementRef.current) {
        videoElementRef.current.srcObject = null;
        videoElementRef.current = null;
      }
      return;
    }

    console.log("[MediaPipe] Creating hidden video element for track ID:", mediaStreamTrack.id);
    // Create a hidden video element
    const video = document.createElement("video");
    video.autoplay = true;
    video.playsInline = true;
    video.muted = true;
    video.width = 640;
    video.height = 480;
    video.style.display = "none";
    video.srcObject = new MediaStream([mediaStreamTrack]);
    videoElementRef.current = video;

    const playPromise = video.play();
    if (playPromise !== undefined) {
      playPromise.catch((err) => {
        console.warn("[MediaPipe] Error playing hidden video:", err);
      });
    }

    let isProcessing = false;
    let tickCount = 0;
    let lastSkipReason = "";

    const processFrame = async () => {
      if (!active || !videoElementRef.current || !holisticRef.current) return;

      // ── KEY FIX: LiveKit replaces the underlying MediaStreamTrack when the camera
      // is disabled then re-enabled, but keeps the same LocalVideoTrack JS object.
      // The useEffect never re-runs (dependency didn't change), so we check here each
      // frame and update video.srcObject when the underlying track was swapped.
      const currentMSTrack = cameraTrack?.mediaStreamTrack;
      if (currentMSTrack && videoElementRef.current) {
        const existingStream = videoElementRef.current.srcObject as MediaStream | null;
        const existingTrack = existingStream?.getVideoTracks()[0];
        if (existingTrack !== currentMSTrack) {
          console.log(
            `[MediaPipe] Underlying track replaced — old.id=${existingTrack?.id ?? 'none'} (readyState=${existingTrack?.readyState ?? 'none'}) → new.id=${currentMSTrack.id} (readyState=${currentMSTrack.readyState}). Swapping srcObject.`
          );
          videoElementRef.current.srcObject = new MediaStream([currentMSTrack]);
          void videoElementRef.current.play().catch((e) => {
            console.error("[MediaPipe] Play failed after track swap:", e);
          });
        }
      }

      // Check if we should process or skip
      const activeMSTrack = cameraTrack?.mediaStreamTrack;
      let shouldProcess = false;
      let skipReason = "";

      if (!activeMSTrack) {
        skipReason = "no-active-track";
      } else if (video.readyState < 2) {
        skipReason = `video-not-ready (readyState=${video.readyState})`;
      } else if (isProcessing) {
        skipReason = "processing-in-flight";
      } else if (activeMSTrack.muted) {
        skipReason = "track-muted";
      } else if (activeMSTrack.readyState !== "live") {
        skipReason = `track-not-live (readyState=${activeMSTrack.readyState})`;
      } else {
        shouldProcess = true;
      }

      // Print status log every ~90 frames or when skipReason changes
      if (tickCount % 90 === 0 || skipReason !== lastSkipReason) {
        console.log(
          `[MediaPipe] Status: ${shouldProcess ? "PROCESSING" : "SKIPPED (" + skipReason + ")"} | ` +
          `isMuted=${cameraTrack?.isMuted} | ` +
          `qLen=${frameQueueRef.current.length} | ` +
          `track.id=${activeMSTrack?.id}`
        );
        lastSkipReason = skipReason;
      }
      tickCount++;

      if (shouldProcess && activeMSTrack) {
        isProcessing = true;
        try {
          // Mirror the pixels onto an offscreen canvas to match the reference demo's
          // cv2.flip(frame, 1). Falls back to the raw <video> when disabled or before the
          // intrinsic dimensions are known.
          let inputImage: HTMLVideoElement | HTMLCanvasElement = video;
          if (MIRROR_INPUT) {
            const vw = video.videoWidth;
            const vh = video.videoHeight;
            if (vw > 0 && vh > 0) {
              let canvas = mirrorCanvasRef.current;
              if (!canvas) {
                canvas = document.createElement("canvas");
                mirrorCanvasRef.current = canvas;
              }
              if (canvas.width !== vw || canvas.height !== vh) {
                canvas.width = vw;
                canvas.height = vh;
              }
              const ctx = canvas.getContext("2d");
              if (ctx) {
                ctx.save();
                ctx.scale(-1, 1);
                ctx.drawImage(video, -vw, 0, vw, vh);
                ctx.restore();
                inputImage = canvas;
              }
            }
          }
          await holisticRef.current.send({ image: inputImage });
        } catch (err) {
          console.error("[MediaPipe] Error processing frame:", err);
        } finally {
          isProcessing = false;
        }
      }

      if (active) {
        animationFrameIdRef.current = requestAnimationFrame(processFrame);
      }
    };

    animationFrameIdRef.current = requestAnimationFrame(processFrame);

    return () => {
      console.log("[MediaPipe] useEffect cleanup running. Stopping loop.");
      active = false;
      if (animationFrameIdRef.current) {
        cancelAnimationFrame(animationFrameIdRef.current);
        animationFrameIdRef.current = null;
      }
      if (videoElementRef.current) {
        videoElementRef.current.srcObject = null;
        videoElementRef.current = null;
      }
    };
  }, [cameraTrack, isReady]);

  // Clean up Holistic on unmount
  useEffect(() => {
    return () => {
      if (holisticRef.current) {
        holisticRef.current.close();
      }
    };
  }, []);

  return { rawKpRef, frameQueueRef, isReady, error };
}

// ── Landmark extraction helpers ──────────────────────────────────────────────
// Face Mesh indices matching the WLASL / SignBart subset (33 points).
// MUST match FACE_INDICES in ai/production/signbart_model.py exactly — model was trained on these.
const WLASL_FACE_INDICES = [
  0, 13, 14, 17, 37, 39, 40, 61, 78, 80, 81, 82, 84, 87, 88, 91, 95,
  146, 178, 181, 185, 191, 267, 269, 270, 291, 308, 310, 311, 312, 314, 317, 318,
];

// Face Mesh indices matching the Isharah Lips subset (19 points)
const ISHARAH_LIP_INDICES = [
  61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 308, 324, 318, 402, 317, 14, 87, 178
];

function extractRawLandmarks(results: any, w: number, h: number): RawKeypoints {
  const rightHand = new Float32Array(21 * 2);
  const leftHand = new Float32Array(21 * 2);
  const pose25 = new Float32Array(25 * 2);
  const lips19 = new Float32Array(19 * 2);
  const face33 = new Float32Array(33 * 2);

  // Extract Right Hand (21 landmarks)
  if (results.rightHandLandmarks) {
    results.rightHandLandmarks.forEach((lm: any, idx: number) => {
      rightHand[idx * 2] = lm.x;
      rightHand[idx * 2 + 1] = lm.y;
    });
  }

  // Extract Left Hand (21 landmarks)
  if (results.leftHandLandmarks) {
    results.leftHandLandmarks.forEach((lm: any, idx: number) => {
      leftHand[idx * 2] = lm.x;
      leftHand[idx * 2 + 1] = lm.y;
    });
  }

  // Extract Pose 25 landmarks (0 to 24)
  if (results.poseLandmarks) {
    const lim = Math.min(results.poseLandmarks.length, 25);
    for (let idx = 0; idx < lim; idx++) {
      const lm = results.poseLandmarks[idx];
      pose25[idx * 2] = lm.x;
      pose25[idx * 2 + 1] = lm.y;
    }
  }

  // Extract Isharah Lips (19 landmarks)
  if (results.faceLandmarks) {
    ISHARAH_LIP_INDICES.forEach((fi: number, slot: number) => {
      const lm = results.faceLandmarks[fi];
      if (lm) {
        lips19[slot * 2] = lm.x;
        lips19[slot * 2 + 1] = lm.y;
      }
    });
  }

  // Extract WLASL Face (33 landmarks)
  if (results.faceLandmarks) {
    WLASL_FACE_INDICES.forEach((fi: number, slot: number) => {
      const lm = results.faceLandmarks[fi];
      if (lm) {
        face33[slot * 2] = lm.x;
        face33[slot * 2 + 1] = lm.y;
      }
    });
  }

  return { rightHand, leftHand, pose25, lips19, face33, width: w, height: h };
}
