import type { TrackReferenceOrPlaceholder } from "@livekit/components-core";
import { ParticipantTile, useMaybeTrackRefContext } from "@livekit/components-react";
import styles from "./MeetingStage.module.css";
import { Raise_Hand_SVG } from "../MeetingIcons";
import { parseParticipantMetadata } from "../../../../utils/livekitMetadata";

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
  const handRaised = parseParticipantMetadata(tileTrackRef?.participant.metadata).handRaised ?? false;

  return (
    <div className={styles["tile-container"]}>
      <div className={`${styles["tile-shell"]} ${isScreenSharePlayer ? styles["screen-share-tile"] : ""}`}>
        <ParticipantTile trackRef={tileTrackRef} />
        <div className={`${styles["badge-hand-raised"]} ${handRaised ? styles.visible : ""}`}>
          {Raise_Hand_SVG}
        </div>
      </div>
    </div>
  );
}
