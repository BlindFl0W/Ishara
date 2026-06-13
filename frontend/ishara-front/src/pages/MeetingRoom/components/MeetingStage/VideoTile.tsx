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
  // Watch the participant's microphone (a placeholder ref reads `isMuted` as
  // true when no mic is published, and stays reactive to mute/publish events).
  const micRef = participant
    ? ({ participant, source: Track.Source.Microphone } as TrackReferenceOrPlaceholder)
    : undefined;
  const { isMuted: micMuted } = useTrackMutedIndicator(micRef);
  const isSpeaking = useIsSpeaking(participant);

  const name = tileInfo.name || participant?.name || "Participant";
  const avatarUrl = tileInfo.avatarUrl;
  const handRaised = parseParticipantMetadata(participant?.metadata).handRaised ?? false;
  const hasVideo = isTrackReference(tileTrackRef) && !tileTrackRef.publication.isMuted;
  const color = getAvatarColor(participant?.identity ?? name);

  const shellClassName = [
    styles["tile-shell"],
    isScreenSharePlayer ? styles["screen-share-tile"] : "",
    !isScreenSharePlayer && isSpeaking && !micMuted ? styles.speaking : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={styles["tile-container"]}>
      <div className={shellClassName}>
        {hasVideo ? (
          <VideoTrack trackRef={tileTrackRef} className={styles["tile-video"]} />
        ) : (
          <div className={styles["tile-bg"]} style={{ background: color.bg }}>
            {avatarUrl ? (
              <img src={avatarUrl} alt={name} className={styles["tile-avatar"]} />
            ) : (
              <div className={styles["tile-initial"]} style={{ background: color.base }}>
                {name.charAt(0).toUpperCase()}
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
