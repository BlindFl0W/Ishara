import React, { useState } from "react";
import styles from "./MeetingStage.module.css";
import VideoTile from "./VideoTile";
import type { MeetingParticipantResponse } from "../../../../types/meeting.types";

interface MeetingStageProps {
  currentUserId: number | null;
  participants: MeetingParticipantResponse[];
  remoteStreams: Map<number, MediaStream>;
  isDimmed: boolean;
  isCamOn: boolean;
  localVideoRef?: React.RefObject<HTMLVideoElement | null>; // Not utilized directly now, VideoTile handles it natively
  camPlaceholderRef?: React.RefObject<HTMLDivElement | null>;
  displayName: string;
  isMicOn: boolean;
  isHandRaised: boolean;
  isCaptionsOpen: boolean;
  captionsPanelRef: React.RefObject<HTMLDivElement | null>;
  micError: boolean;
  camError: boolean;
  screenError: boolean;
  onResetError: (type: 'mic' | 'cam' | 'screen') => void;
  onRetryMic: () => void;
  onRetryCam: () => void;
  onRetryScreen: () => void;
  localScreenStream: MediaStream | null;
  isScreenSharing: boolean;
  localStream: MediaStream | null;
}

export default function MeetingStage({
  currentUserId,
  participants,
  remoteStreams,
  isDimmed,
  isCamOn,
  displayName,
  isMicOn,
  isHandRaised,
  isCaptionsOpen,
  captionsPanelRef,
  micError,
  camError,
  screenError,
  onResetError,
  onRetryMic,
  onRetryCam,
  onRetryScreen,
  localScreenStream,
  isScreenSharing,
  localStream
}: MeetingStageProps) {
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const TILES_PER_PAGE = 9;

  // --- Identify Screen Share ---
  const remoteScreenSharer = participants.find(p => p.screenSharing && p.user.id !== currentUserId);
  const activeScreenShareStream = isScreenSharing 
        ? localScreenStream 
        : (remoteScreenSharer ? remoteStreams.get(remoteScreenSharer.user.id) : null);
  
  const hasActiveScreenShare = activeScreenShareStream !== null && activeScreenShareStream !== undefined;
  const screenSharerName = isScreenSharing ? "You" : (remoteScreenSharer ? remoteScreenSharer.user.username : "");

  // --- Filter and Paginate Video Tiles ---
  // Generate list of all participants to create tiles for
  const allTiles = participants.map((p) => {
    const isMe = p.user.id === currentUserId;
    return {
      id: p.participantId,
      isLocal: isMe,
      stream: isMe ? localStream : remoteStreams.get(p.user.id) || null,
      participant: p
    };
  });

  const totalPages = Math.ceil(allTiles.length / TILES_PER_PAGE);
  const currentTiles = allTiles.slice((currentPage - 1) * TILES_PER_PAGE, currentPage * TILES_PER_PAGE);

  // Layout Dynamic Classes
  const gridLayoutClass = `grid-${Math.min(currentTiles.length, 9)}`;

  // --- Errors handling logic ---
  const hasError = micError || camError || screenError;
  let errorTitle = "Access Denied";
  let errorMessage = "Please check permissions.";
  let showMicActions = false;
  let showCamActions = false;
  let showScreenActions = false;

  if (micError) { showMicActions = true; errorTitle = "Mic Blocked"; errorMessage = "Allow microphone access."; }
  if (camError) { showCamActions = true; errorTitle = "Camera Blocked"; errorMessage = "Allow camera access."; }
  if (screenError) { showScreenActions = true; errorTitle = "Screen Share Blocked"; errorMessage = "Allow screen recording."; }

  return (
    <div className={`${styles["video-stage"]} ${isDimmed ? styles.dimmed : ""} ${hasActiveScreenShare ? styles["layout-presentation"] : ""}`}>
      
      {/* 1. Presentation Mode Main Stage */}
      {hasActiveScreenShare && (
          <div className={styles["presentation-container"]}>
             <VideoTile 
                stream={activeScreenShareStream!}
                fallbackName={screenSharerName}
                isScreenSharePlayer={true}
                isLocal={isScreenSharing} 
             />
          </div>
      )}

      {/* 2. Tiles Grid */}
      <div className={`${styles["tiles-container"]} ${hasActiveScreenShare ? styles["sidebar-grid"] : styles[gridLayoutClass]}`}>
        {currentTiles.map((tile) => (
          <VideoTile
             key={tile.id}
             stream={tile.stream}
             participant={tile.participant}
             isLocal={tile.isLocal}
             micError={tile.isLocal ? micError : false}
             camError={tile.isLocal ? camError : false}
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


      {/* --- ERROR OVERLAY --- */}
      {hasError && (
        <div className={styles["permission-overlay"]}>
          <i className="fa-solid fa-triangle-exclamation"></i>
          <h3>{errorTitle}</h3>
          <p>{errorMessage}</p>

          <div style={{ display: 'flex', gap: '10px', marginTop: '15px' }}>
            <button 
              className={styles["btn-retry"]}
              style={{ padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', background: '#3b82f6', color: 'white', border: 'none' }}
              onClick={() => {
                if (showMicActions) onRetryMic();
                if (showCamActions) onRetryCam();
                if (showScreenActions) onRetryScreen();
              }}
            >
              Try Again
            </button>

            <button 
              style={{ background: 'transparent', border: '1px solid #666', color: '#ccc', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer' }}
              onClick={() => {
                if (showMicActions) onResetError('mic');
                if (showCamActions) onResetError('cam');
                if (showScreenActions) onResetError('screen');
              }}
            >
              Continue without
            </button>
          </div>
        </div>
      )}

      {/* Captions Section */}
      <div
        className={`${styles["captions-section"]} ${isCaptionsOpen && styles.active}`}
        id="captionsPanel"
        ref={captionsPanelRef}
      >
          {/* Will be dynamically fed with translation events if they occur */}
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
