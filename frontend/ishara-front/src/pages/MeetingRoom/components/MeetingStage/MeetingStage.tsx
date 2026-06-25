import React, { useMemo } from "react";
import { isTrackReference } from "@livekit/components-core";
import {
  CarouselLayout,
  FocusLayoutContainer,
  GridLayout,
  useLocalParticipant,
  useTracks,
} from "@livekit/components-react";
import { Track } from "livekit-client";
import styles from "./MeetingStage.module.css";
import VideoTile from "./VideoTile";
import CaptionsPanel from "./CaptionsPanel";
import { TileInfoContext, type GetTileInfo } from "./TileInfoContext";
import type { MeetingParticipantResponse } from "../../../../types/meeting.types";
import { useLiveCaptions } from "../../hooks/useLiveCaptions";
import { groupCaptionSegments } from "../../../../utils/captionSegments";

interface MeetingStageProps {
  isDimmed: boolean;
  isCaptionsOpen: boolean;
  captionsPanelRef: React.RefObject<HTMLDivElement | null>;
  spotlightIdentity?: string;
  participants: MeetingParticipantResponse[];
}

export default function MeetingStage({
  isDimmed,
  isCaptionsOpen,
  captionsPanelRef,
  spotlightIdentity,
  participants,
}: MeetingStageProps) {
  const allCameraTracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: true }],
    { onlySubscribed: false },
  );
  // The caption agent joins as a real (non-hidden) participant so its transcriptions are
  // delivered, but it publishes no media — filter it out of the grid so it never shows as an
  // empty tile.
  const cameraTracks = useMemo(
    () => allCameraTracks.filter((t) => !t.participant.isAgent),
    [allCameraTracks],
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

  const { localParticipant } = useLocalParticipant();
  const captionSegments = useLiveCaptions(
    (identity) => getTileInfo(identity).name,
  );
  // Coalesce raw ~2.5s chunks into rolling per-speaker turns (Google-Meet-style).
  const captionLines = useMemo(
    () => groupCaptionSegments(captionSegments),
    [captionSegments],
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

        <CaptionsPanel
          isOpen={isCaptionsOpen}
          lines={captionLines}
          localIdentity={localParticipant.identity}
          getTileInfo={getTileInfo}
          panelRef={captionsPanelRef}
        />
      </div>
    </TileInfoContext.Provider>
  );
}
