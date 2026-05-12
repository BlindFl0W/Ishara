import { useEffect, useRef } from 'react';
import styles from './MeetingStage.module.css';
import { MIC_ON_SVG, MIC_OFF_SVG, Raise_Hand_SVG } from '../MeetingIcons';
import type { MeetingParticipantResponse } from '../../../../types/meeting.types';

interface VideoTileProps {
  stream: MediaStream | null;
  participant?: MeetingParticipantResponse;
  isLocal?: boolean;
  micError?: boolean;
  camError?: boolean;
  isScreenSharePlayer?: boolean;
  fallbackName?: string;
  isCamOn?: boolean;
  isMicOn?: boolean;
  isHandRaised?: boolean;
}

export default function VideoTile({ 
    stream, 
    participant, 
    isLocal, 
    micError, 
    camError, 
    isScreenSharePlayer,
    fallbackName,
    isCamOn,
    isMicOn,
    isHandRaised
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current && stream) {
      if (videoRef.current.srcObject !== stream) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(e => console.error("Play error:", e));
      }
    } else if (videoRef.current) {
        videoRef.current.srcObject = null;
    }
  }, [stream]);

  const rawName = participant?.user?.username || fallbackName || "User";
  const name = isLocal && !isScreenSharePlayer ? `${rawName} (You)` : rawName;
  
  // For the local tile: always trust the explicit isCamOn prop (authoritative).
  // For remote tiles: use participant.videoEnabled.
  // isScreenSharePlayer tiles are always "video on" (screen itself).
  const isVideoOn = isScreenSharePlayer 
    ? true 
    : isLocal 
      ? (isCamOn ?? (participant?.videoEnabled ?? false))
      : (participant?.videoEnabled ?? false);

  const audioOn = isLocal 
    ? (isMicOn ?? (participant?.audioEnabled ?? true))
    : (participant?.audioEnabled ?? true);
    
  // For local tile: prefer explicit isHandRaised prop (may arrive before participant sync)
  const handRaised = isLocal 
    ? (isHandRaised ?? participant?.handRaised ?? false)
    : (participant?.handRaised ?? false);

  return (
    <div className={`${styles["video-section"]} ${isScreenSharePlayer ? styles["screen-share-presentation"] : ""}`}>
      <video
        ref={videoRef}
        className={`${styles["video-feed"]} ${isVideoOn ? "" : styles.hidden} ${isScreenSharePlayer ? styles["screen-share-video"] : ""}`}
        autoPlay
        playsInline
        muted={isLocal} // always mute local to prevent echo
      />

      {!isVideoOn && !camError && !isScreenSharePlayer && (
        <div className={styles["camera-placeholder"]}>
          <div className={styles["avatar-preview"]}>
            {rawName.charAt(0).toUpperCase()}
          </div>
          {isLocal && <p>Your camera is off</p>}
        </div>
      )}

      {/* Hand Raised Badge */}
      <div className={`${styles["badge-hand-raised"]} ${handRaised ? styles.visible : ""}`}>
        {Raise_Hand_SVG}
      </div>

      {/* Label */}
      <div className={styles["participant-label"]}>
        <span>{name} {isScreenSharePlayer ? "'s Screen" : ""}</span>
        {!isScreenSharePlayer && (
            <div className={styles["mic-icon"]}>
            {micError ? (
                <i className="fa-solid fa-exclamation-circle" style={{ color: "#ff4d4d" }}></i>
            ) : audioOn ? (
                MIC_ON_SVG
            ) : (
                MIC_OFF_SVG
            )}
            </div>
        )}
      </div>
    </div>
  );
}
