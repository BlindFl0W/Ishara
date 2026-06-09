import React, { useMemo } from "react";
import { isTrackReference } from "@livekit/components-core";
import {
  CarouselLayout,
  FocusLayout,
  FocusLayoutContainer,
  GridLayout,
  useTracks,
} from "@livekit/components-react";
import { Track } from "livekit-client";
import styles from "./MeetingStage.module.css";
import VideoTile from "./VideoTile";
import { Raise_Hand_SVG } from "../MeetingIcons";
import { parseParticipantMetadata } from "../../../../utils/livekitMetadata";

interface MeetingStageProps {
  isDimmed: boolean;
  displayName: string;
  isCaptionsOpen: boolean;
  captionsPanelRef: React.RefObject<HTMLDivElement | null>;
  spotlightIdentity?: string;
}

export default function MeetingStage({
  isDimmed,
  displayName,
  isCaptionsOpen,
  captionsPanelRef,
  spotlightIdentity,
}: MeetingStageProps) {
  const cameraTracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: true }],
    { onlySubscribed: false },
  );
  const screenShareTracks = useTracks([Track.Source.ScreenShare], { onlySubscribed: false });

  const focusedTrack = useMemo(() => {
    const screenShare = screenShareTracks.find((track) => (
      isTrackReference(track) && !track.publication.isMuted
    ));
    if (screenShare) return screenShare;
    if (spotlightIdentity && cameraTracks.length > 1) {
      return cameraTracks.find((track) => track.participant.identity === spotlightIdentity);
    }
    return undefined;
  }, [cameraTracks, screenShareTracks, spotlightIdentity]);

  const gridTracks = focusedTrack
    ? cameraTracks.filter((track) => track.participant.identity !== focusedTrack.participant.identity)
    : cameraTracks;

  const focusedHandRaised = parseParticipantMetadata(focusedTrack?.participant.metadata).handRaised ?? false;

  return (
    <div className={`${styles["video-stage"]} ${isDimmed ? styles.dimmed : ""}`}>
      {focusedTrack ? (
        <FocusLayoutContainer className={styles["focus-layout"]}>
          <CarouselLayout
            tracks={gridTracks}
            orientation="vertical"
            className={styles["carousel-layout"]}
          >
            <VideoTile />
          </CarouselLayout>
          <div className={styles["focus-shell"]}>
            <FocusLayout
              trackRef={focusedTrack}
              className={styles["focus-tile"]}
            />
            <div className={`${styles["badge-hand-raised"]} ${focusedHandRaised ? styles.visible : ""}`}>
              {Raise_Hand_SVG}
            </div>
          </div>
        </FocusLayoutContainer>
      ) : (
        <GridLayout tracks={cameraTracks} className={styles["grid-layout"]}>
          <VideoTile />
        </GridLayout>
      )}

      <div
        className={`${styles["captions-section"]} ${isCaptionsOpen && styles.active}`}
        id="captionsPanel"
        ref={captionsPanelRef}
      >
        <div className={`${styles["message-row"]} ${styles.local}`}>
          <div className={`${styles.avatar} ${styles["local-avatar"]}`}>
            {displayName.charAt(0).toUpperCase()}
          </div>
          <div className={styles["message-content"]}>
            <span className={styles["sender-name"]}>System</span>
            <div className={styles["message-text"]}>
              Live captions will appear here when participants speak.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
