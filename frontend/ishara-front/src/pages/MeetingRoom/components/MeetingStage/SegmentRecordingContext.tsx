import { createContext, useContext } from "react";

/**
 * Identity of the participant whose SPACE-key utterance is currently buffering
 * (manual segmentation), or `null` when no segment is recording.
 *
 * Consumed by `VideoTile` to light up the local signer's tile with a recording
 * highlight. Uses the same context-through-cloning pattern as `TileInfoContext`:
 * the grid/carousel layouts clone the tile template via `TrackRefContext`, so
 * per-instance props aren't possible and the tile reads this context instead.
 *
 * Only the local participant can be recording (SPACE is a local input), so at
 * most one tile matches this identity at any time.
 */
export const SegmentRecordingContext = createContext<string | null>(null);

/** True iff this participant's identity is the one currently recording. */
export function useIsSegmentRecording(identity: string): boolean {
  const recordingIdentity = useContext(SegmentRecordingContext);
  return !!recordingIdentity && recordingIdentity === identity;
}
