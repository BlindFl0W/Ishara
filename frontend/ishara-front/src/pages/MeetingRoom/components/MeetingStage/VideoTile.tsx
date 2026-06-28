import type { TrackReferenceOrPlaceholder } from "@livekit/components-core";
import { isTrackReference } from "@livekit/components-core";
import {
  VideoTrack,
  useIsSpeaking,
  useMaybeTrackRefContext,
  useTrackMutedIndicator,
} from "@livekit/components-react";
import { Track } from "livekit-client";
import styles from "./MeetingStage.module.css";
import { parseParticipantMetadata } from "../../../../utils/livekitMetadata";
import { getAvatarColor } from "../../../../utils/avatarColor";
import { useTileInfo } from "./TileInfoContext";
import { useIsSegmentRecording } from "./SegmentRecordingContext";

interface VideoTileProps {
  trackRef?: TrackReferenceOrPlaceholder;
  isScreenSharePlayer?: boolean;
}

export default function VideoTile({
  trackRef,
  isScreenSharePlayer,
}: VideoTileProps) {
  const contextTrackRef = useMaybeTrackRefContext();
  const tileTrackRef = trackRef ?? contextTrackRef;
  const participant = tileTrackRef?.participant;

  const tileInfo = useTileInfo(participant?.identity ?? "");
  // True when this tile is the local participant's and a SPACE-key utterance is
  // buffering (manual segmentation). Drives the red recording ring + REC badge.
  const isRecording = useIsSegmentRecording(participant?.identity ?? "");
  // Watch the participant's microphone (a placeholder ref reads `isMuted` as
  // true when no mic is published, and stays reactive to mute/publish events).
  const micRef = participant
    ? ({ participant, source: Track.Source.Microphone } as TrackReferenceOrPlaceholder)
    : undefined;
  const { isMuted: micMuted } = useTrackMutedIndicator(micRef);
  const isSpeaking = useIsSpeaking(participant);

  // Prefer the LiveKit name (set from the token, available on connect) over the backend
  // lookup, which lags a render or two behind a join. Only fall back to "Participant" for
  // the name tag; the avatar shows no letter until a real name is known (no "P" flash).
  const resolvedName = participant?.name || tileInfo.name || "";
  const name = resolvedName || "Participant";
  const initial = resolvedName ? resolvedName.charAt(0).toUpperCase() : "";
  const avatarUrl = tileInfo.avatarUrl;
  const handRaised = parseParticipantMetadata(participant?.metadata).handRaised ?? false;
  const hasVideo = isTrackReference(tileTrackRef) && !tileTrackRef.publication.isMuted;
  const color = getAvatarColor(participant?.identity ?? name);

  const shellClassName = [
    styles["tile-shell"],
    isScreenSharePlayer ? styles["screen-share-tile"] : "",
    !isScreenSharePlayer && isSpeaking && !micMuted ? styles.speaking : "",
    !isScreenSharePlayer && isRecording ? styles.recording : "",
  ]
    .filter(Boolean)
    .join(" ");

  const isLocalCamera = isTrackReference(tileTrackRef)
    && participant?.isLocal
    && tileTrackRef.source === Track.Source.Camera;

  return (
    <div className={styles["tile-container"]}>
      <div className={shellClassName}>
        {hasVideo ? (
          <VideoTrack
            trackRef={tileTrackRef}
            className={`${styles["tile-video"]} ${isLocalCamera ? styles["mirror"] : ""}`}
          />
        ) : (
          <div className={styles["tile-bg"]} style={{ background: color.bg }}>
            {avatarUrl ? (
              <img src={avatarUrl} alt={name} className={styles["tile-avatar"]} />
            ) : (
              <div className={styles["tile-initial"]} style={{ background: color.base }}>
                {initial}
              </div>
            )}
          </div>
        )}

        {!isScreenSharePlayer && (
          <>
            {micMuted && (
              <i
                className={`fa-solid fa-microphone-slash ${styles["mic-indicator"]}`}
                aria-hidden="true"
              />
            )}

            {/* Recording indicator (manual segmentation) — top-right pulsing badge.
                Stacks above the mic indicator via its own z-index. */}
            {isRecording && (
              <div className={styles["rec-badge"]} aria-label="Sign segment recording">
                <span className={styles["rec-badge-dot"]} />
                <span className={styles["rec-badge-label"]}>REC</span>
              </div>
            )}

            <div className={`${styles["name-tag"]} ${handRaised ? styles.raised : ""}`}>
              <i className={`fa-solid fa-hand ${styles["name-tag-hand"]}`} aria-hidden="true" />
              <span className={styles["name-tag-label"]}>{name}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
