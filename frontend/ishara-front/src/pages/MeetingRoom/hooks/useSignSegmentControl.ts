import { useEffect, useRef, useState } from "react";
import { useRoomContext } from "@livekit/components-react";

// Wire-contract constant — must match SIGN_SEGMENT_TOPIC in ai/sign-agent/constants.py.
const SIGN_SEGMENT_TOPIC = "sign-segment";

// Must match the server's SIGN_SEGMENTATION. The hook is inert unless "manual".
const SEGMENTATION_MODE: "continuous" | "manual" =
  import.meta.env.VITE_SIGN_SEGMENTATION === "manual" ? "manual" : "continuous";

/**
 * Manual SPACE-key segmentation control.
 *
 * Active only while `active` (isSigningActive) AND `VITE_SIGN_SEGMENTATION === "manual"`.
 * Press SPACE to start an utterance, press again to end it; each boundary is published
 * as reliable JSON `{action, signerIdentity, seq}` on the `sign-segment` topic, which
 * the sign-agent uses to open/close the signer's KeypointBuffer segment.
 *
 * Returns:
 *  - `recordingRef`        — read by useSignKeypointPublisher to gate emission (manual).
 *  - `isSegmentRecording`  — render state for optional UI feedback.
 */
export function useSignSegmentControl(active: boolean) {
  const room = useRoomContext();
  const [isSegmentRecording, setIsSegmentRecording] = useState(false);
  const recordingRef = useRef(false);
  const seqRef = useRef(0);

  useEffect(() => {
    if (SEGMENTATION_MODE !== "manual" || !active || !room) return;

    const setRecording = (v: boolean) => {
      recordingRef.current = v;
      setIsSegmentRecording(v);
    };

    const publish = (action: "start" | "end") => {
      const lp = room.localParticipant;
      if (!lp) return;
      seqRef.current = (seqRef.current + 1) & 0xffffff;
      const payload = JSON.stringify({
        action,
        signerIdentity: lp.identity,
        seq: seqRef.current,
      });
      void lp.publishData(new TextEncoder().encode(payload), {
        reliable: true,
        topic: SIGN_SEGMENT_TOPIC,
      });
    };

    // Don't hijack SPACE while the user is typing (e.g. the chat input).
    const isTypingTarget = () => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" && e.key !== " ") return;
      if (e.repeat) return;          // ignore auto-repeat while held
      if (isTypingTarget()) return;
      e.preventDefault();            // stop page scroll
      const next = !recordingRef.current;
      setRecording(next);
      publish(next ? "start" : "end");
    };

    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      // Closing down (signing toggled off / unmount) mid-utterance: end the segment
      // so the server never strands an open one.
      if (recordingRef.current) {
        publish("end");
        setRecording(false);
      }
    };
  }, [active, room]);

  return { isSegmentRecording, recordingRef };
}
