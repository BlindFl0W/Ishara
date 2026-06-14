import React, { useMemo } from "react";
import { isTrackReference } from "@livekit/components-core";
import {
  CarouselLayout,
  FocusLayoutContainer,
  GridLayout,
  useTracks,
  useTranscriptions,
} from "@livekit/components-react";
import { Track } from "livekit-client";
import styles from "./MeetingStage.module.css";
import VideoTile from "./VideoTile";
import { TileInfoContext, type GetTileInfo } from "./TileInfoContext";
import type { MeetingParticipantResponse } from "../../../../types/meeting.types";
import { mapTranscriptions } from "../../../../utils/captionSegments";

interface MeetingStageProps {
  isDimmed: boolean;
  displayName: string;
  isCaptionsOpen: boolean;
  captionsPanelRef: React.RefObject<HTMLDivElement | null>;
  spotlightIdentity?: string;
  participants: MeetingParticipantResponse[];
}

export default function MeetingStage({
  isDimmed,
  displayName,
  isCaptionsOpen,
  captionsPanelRef,
  spotlightIdentity,
  participants,
}: MeetingStageProps) {
  const cameraTracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: true }],
    { onlySubscribed: false },
  );
  const screenShareTracks = useTracks([Track.Source.ScreenShare], { onlySubscribed: false });

  const getTileInfo = useMemo<GetTileInfo>(() => (identity: string) => {
    const dbParticipant = participants.find((p) =>
      p.user.id === Number(identity)
    );
    return {
      name: dbParticipant?.user.name ?? "",
      avatarUrl: dbParticipant?.user.avatarUrl ?? null,
    };
  }, [participants]);

  const transcriptions = useTranscriptions();
  const captionSegments = mapTranscriptions(
    transcriptions,
    (identity) => getTileInfo(identity).name,
  );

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

  const focusedIsScreenShare = focusedTrack?.source === Track.Source.ScreenShare;

  return (
    <TileInfoContext.Provider value={getTileInfo}>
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
              <VideoTile trackRef={focusedTrack} isScreenSharePlayer={focusedIsScreenShare} />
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
          {captionSegments.length === 0 ? (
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
          ) : (
            captionSegments.map((seg) => (
              <div key={seg.id} className={`${styles["message-row"]} ${styles.remote}`}>
                <div className={styles.avatar}>{seg.speakerName.charAt(0).toUpperCase()}</div>
                <div className={styles["message-content"]}>
                  <span className={styles["sender-name"]}>{seg.speakerName}</span>
                  <div className={styles["message-text"]}>{seg.text}</div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </TileInfoContext.Provider>
  );
}
