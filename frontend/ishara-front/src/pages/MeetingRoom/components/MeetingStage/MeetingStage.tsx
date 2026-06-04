import React, { useState } from "react";
import { type Participant, type RemoteParticipant, type LocalParticipant } from 'livekit-client';
import styles from "./MeetingStage.module.css";
import VideoTile from "./VideoTile";
import type { MeetingParticipantResponse } from "../../../../types/meeting.types";

interface MeetingStageProps {
  currentUserId: number | null;
  participants: MeetingParticipantResponse[];
  /** LiveKit local participant (for track attachment) */
  localParticipant: LocalParticipant | null;
  /** LiveKit remote participants (for track attachment) */
  remoteParticipants: RemoteParticipant[];
  isDimmed: boolean;
  isCamOn: boolean;
  displayName: string;
  isMicOn: boolean;
  isHandRaised: boolean;
  isScreenSharing: boolean;
  isCaptionsOpen: boolean;
  captionsPanelRef: React.RefObject<HTMLDivElement | null>;
}

export default function MeetingStage({
  currentUserId,
  participants,
  localParticipant,
  remoteParticipants,
  isDimmed,
  isCamOn,
  displayName,
  isMicOn,
  isHandRaised,
  isScreenSharing,
  isCaptionsOpen,
  captionsPanelRef,
}: MeetingStageProps) {
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const TILES_PER_PAGE = 9;

  // --- Helper: Find the LiveKit participant object for a given user ID ---
  const findLkParticipant = (userId: number): Participant | undefined => {
    if (localParticipant && Number(localParticipant.identity) === userId) {
      return localParticipant;
    }
    return remoteParticipants.find(rp => Number(rp.identity) === userId);
  };

  // --- Identify Screen Share ---
  const remoteScreenSharer = participants.find(p => p.screenSharing && p.user.id !== currentUserId);
  const localIsScreenSharing = isScreenSharing;
  const hasActiveScreenShare = localIsScreenSharing || !!remoteScreenSharer;
  const screenSharerName = localIsScreenSharing ? "You" : (remoteScreenSharer ? remoteScreenSharer.user.username : "");
  
  // Find the LiveKit participant who is screen sharing (for track attachment)
  const screenShareLkParticipant = localIsScreenSharing 
    ? localParticipant 
    : (remoteScreenSharer ? findLkParticipant(remoteScreenSharer.user.id) : undefined);

  // --- Build participant metadata lookup from DB list ---
  // Used as an overlay for display name / role — may be missing for very
  // recent joiners whose STOMP event hasn't arrived yet (graceful fallback).
  const dbParticipantByUserId = new Map(
    participants.map(p => [p.user.id, p])
  );

  // --- Build tile list from LiveKit participants (source of truth for presence) ---
  // This ensures tiles appear / disappear immediately as participants connect
  // / disconnect from the LiveKit room, without any page refresh.
  const allLkParticipants = [
    ...(localParticipant ? [localParticipant] : []),
    ...remoteParticipants,
  ];

  const allTiles = allLkParticipants.map((lkp) => {
    const userId = Number(lkp.identity);
    const isMe = userId === currentUserId;
    const dbParticipant = dbParticipantByUserId.get(userId);
    return {
      id: lkp.sid,          // stable LiveKit session ID as React key
      isLocal: isMe,
      lkParticipant: lkp,
      participant: dbParticipant, // may be undefined for very-late STOMP delivery
    };
  });

  const totalPages = Math.ceil(allTiles.length / TILES_PER_PAGE);
  const currentTiles = allTiles.slice((currentPage - 1) * TILES_PER_PAGE, currentPage * TILES_PER_PAGE);

  // Layout Dynamic Classes
  const gridLayoutClass = `grid-${Math.min(currentTiles.length, 9)}`;

  return (
    <div className={`${styles["video-stage"]} ${isDimmed ? styles.dimmed : ""} ${hasActiveScreenShare ? styles["layout-presentation"] : ""}`}>
      
      {/* 1. Presentation Mode Main Stage */}
      {hasActiveScreenShare && screenShareLkParticipant && (
          <div className={styles["presentation-container"]}>
             <VideoTile 
                lkParticipant={screenShareLkParticipant}
                fallbackName={screenSharerName}
                isScreenSharePlayer={true}
                isLocal={localIsScreenSharing} 
             />
          </div>
      )}

      {/* 2. Tiles Grid */}
      <div className={`${styles["tiles-container"]} ${hasActiveScreenShare ? styles["sidebar-grid"] : styles[gridLayoutClass]}`}>
        {currentTiles.map((tile) => (
          <VideoTile
             key={tile.id}
             lkParticipant={tile.lkParticipant}
             participant={tile.participant}
             isLocal={tile.isLocal}
             fallbackName={tile.isLocal ? displayName : undefined}
             isMicOn={tile.isLocal ? isMicOn : undefined}
             isCamOn={tile.isLocal ? isCamOn : undefined}
             isHandRaised={tile.isLocal ? isHandRaised : undefined}
          />
        ))}
        {/* Pagination controls inside stage if applicable */}
        {!hasActiveScreenShare && totalPages > 1 && (
            <div className={styles["pagination-controls"]}>
              <button disabled={currentPage === 1} onClick={() => setCurrentPage(p => p - 1)}>
                 <i className="fa-solid fa-chevron-left"></i>
              </button>
              <span>{currentPage} / {totalPages}</span>
              <button disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => p + 1)}>
                 <i className="fa-solid fa-chevron-right"></i>
              </button>
            </div>
        )}
      </div>

      {/* SIDEBAR PAGINATION */}
      {hasActiveScreenShare && totalPages > 1 && (
          <div className={styles["sidebar-pagination"]}>
            <button disabled={currentPage === 1} onClick={() => setCurrentPage(p => p - 1)}><i className="fa-solid fa-chevron-left"></i></button>
            <button disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => p + 1)}><i className="fa-solid fa-chevron-right"></i></button>
          </div>
      )}

      {/* Captions Section */}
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
