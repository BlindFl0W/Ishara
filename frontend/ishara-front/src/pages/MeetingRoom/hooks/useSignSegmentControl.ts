import { useEffect, useRef, useState } from "react";
import { useRoomContext } from "@livekit/components-react";

// Wire-contract constant — must match SIGN_SEGMENT_TOPIC in ai/sign-agent/constants.py.
const SIGN_SEGMENT_TOPIC = "sign-segment";

// Log prefix shared across all messages from this hook so it's easy to filter
// in the browser console (e.g. type "[SignSegment]" in the devtools filter box).
const LOG = "[SignSegment]";

// Must match the server's SIGN_SEGMENTATION. Defaults to "manual"; the hook is
// inert only when explicitly set to "continuous".
const SEGMENTATION_MODE: "continuous" | "manual" =
  import.meta.env.VITE_SIGN_SEGMENTATION === "continuous" ? "continuous" : "manual";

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

  // One-time status log per (mode, active, room) combination, so it's always clear
  // in the console *why* SPACE is or isn't wired up — this is the main observability
  // hook for the "clicking space does nothing" class of problem.
  useEffect(() => {
    const reasons: string[] = [];
    if (SEGMENTATION_MODE !== "manual") reasons.push(`mode=${SEGMENTATION_MODE}`);
    if (!active) reasons.push("signing=off");
    if (!room) reasons.push("no-room");

    if (reasons.length === 0) {
      console.info(`${LOG} listener ATTACHED — SPACE will toggle utterance boundaries.`);
    } else {
      const why = reasons.join(", ");
      if (SEGMENTATION_MODE !== "manual") {
        // The most common cause: the env var wasn't set, so the whole feature is off.
        console.warn(
          `${LOG} listener INERT (${why}). To enable SPACE-key segmentation, set ` +
          `VITE_SIGN_SEGMENTATION=manual in frontend/ishara-front/.env (and restart Vite).`,
        );
      } else {
        // Manual mode but signing is off or the room isn't ready yet — expected during
        // the toggle transitions; log at info so it doesn't read like an error.
        console.info(`${LOG} listener not attached (${why}); will attach once active.`);
      }
    }
  }, [active, room]);

  useEffect(() => {
    if (SEGMENTATION_MODE !== "manual" || !active || !room) return;

    const setRecording = (v: boolean) => {
      recordingRef.current = v;
      setIsSegmentRecording(v);
    };

    const publish = (action: "start" | "end") => {
      const lp = room.localParticipant;
      if (!lp) {
        console.warn(`${LOG} cannot publish "${action}" — room.localParticipant is null.`);
        return;
      }
      seqRef.current = (seqRef.current + 1) & 0xffffff;
      const seq = seqRef.current;
      const payload = JSON.stringify({
        action,
        signerIdentity: lp.identity,
        seq,
      });
      console.log(`${LOG} published`, { action, seq, topic: SIGN_SEGMENT_TOPIC, signerIdentity: lp.identity });
      // publishData is async; surface a failure loud — a dropped "end" would strand an
      // open segment on the server, so we want to know if it ever rejects.
      room.localParticipant
        .publishData(new TextEncoder().encode(payload), {
          reliable: true,
          topic: SIGN_SEGMENT_TOPIC,
        })
        .catch((err) => {
          console.error(`${LOG} publishData failed for "${action}" (seq=${seq}):`, err);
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
      const typing = isTypingTarget();
      const next = !recordingRef.current;
      // Log every SPACE we care about (before the early returns below) so you can see
      // the raw keypress even when it gets ignored — confirms the listener is bound.
      console.info(
        `${LOG} SPACE ↓ repeat=${e.repeat} typing=${typing} → ${next ? "start" : "end"}`,
      );
      if (e.repeat) return;          // ignore auto-repeat while held
      if (typing) {
        console.info(`${LOG} SPACE ignored (typing in input) — not toggling.`);
        return;
      }
      e.preventDefault();            // stop page scroll
      setRecording(next);
      publish(next ? "start" : "end");
    };

    window.addEventListener("keydown", onKeyDown);
    console.info(`${LOG} keydown listener bound on window.`);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      console.info(`${LOG} keydown listener removed.`);
      // Closing down (signing toggled off / unmount) mid-utterance: end the segment
      // so the server never strands an open one.
      if (recordingRef.current) {
        console.info(`${LOG} closing open segment on teardown (publishing "end").`);
        publish("end");
        setRecording(false);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, room]);

  return { isSegmentRecording, recordingRef };
}
