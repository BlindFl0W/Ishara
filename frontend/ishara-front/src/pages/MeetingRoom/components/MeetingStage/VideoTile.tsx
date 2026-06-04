import { useEffect, useRef, useState } from 'react';
import { Track, ParticipantEvent, type Participant } from 'livekit-client';
import styles from './MeetingStage.module.css';
import { MIC_ON_SVG, MIC_OFF_SVG, Raise_Hand_SVG } from '../MeetingIcons';
import type { MeetingParticipantResponse } from '../../../../types/meeting.types';
import { parseMetadata } from '../../../../hooks/useLiveKitRoom';

interface VideoTileProps {
  /** The LiveKit participant object (used to attach video/audio tracks) */
  lkParticipant?: Participant;
  /** Our DB participant data (for display name, role, etc.) */
  participant?: MeetingParticipantResponse;
  isLocal?: boolean;
  isScreenSharePlayer?: boolean;
  fallbackName?: string;
  isCamOn?: boolean;
  isMicOn?: boolean;
  isHandRaised?: boolean;
}

export default function VideoTile({ 
    lkParticipant,
    participant, 
    isLocal, 
    isScreenSharePlayer,
    fallbackName,
    isCamOn,
    isMicOn,
    isHandRaised
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  // ─── Track change listener ────────────────────────────────────────────
  // LiveKit participant objects are MUTABLE — when a track is subscribed,
  // the same object reference is updated. React doesn't see this as a prop
  // change. We use a version counter that increments whenever tracks change
  // on this participant, triggering the attachment effects below.
  const [trackVersion, setTrackVersion] = useState(0);

  useEffect(() => {
    if (!lkParticipant) return;

    const onTrackChange = () => setTrackVersion(n => n + 1);

    lkParticipant.on(ParticipantEvent.TrackSubscribed, onTrackChange);
    lkParticipant.on(ParticipantEvent.TrackUnsubscribed, onTrackChange);
    lkParticipant.on(ParticipantEvent.TrackMuted, onTrackChange);
    lkParticipant.on(ParticipantEvent.TrackUnmuted, onTrackChange);
    lkParticipant.on(ParticipantEvent.LocalTrackPublished, onTrackChange);
    lkParticipant.on(ParticipantEvent.LocalTrackUnpublished, onTrackChange);

    // Trigger initial attachment check
    onTrackChange();

    return () => {
      lkParticipant.off(ParticipantEvent.TrackSubscribed, onTrackChange);
      lkParticipant.off(ParticipantEvent.TrackUnsubscribed, onTrackChange);
      lkParticipant.off(ParticipantEvent.TrackMuted, onTrackChange);
      lkParticipant.off(ParticipantEvent.TrackUnmuted, onTrackChange);
      lkParticipant.off(ParticipantEvent.LocalTrackPublished, onTrackChange);
      lkParticipant.off(ParticipantEvent.LocalTrackUnpublished, onTrackChange);
    };
  }, [lkParticipant]);

  // ─── Attach video track ───────────────────────────────────────────────
  useEffect(() => {
    const el = videoRef.current;
    if (!lkParticipant || !el) return;

    const trackSource = isScreenSharePlayer 
      ? Track.Source.ScreenShare 
      : Track.Source.Camera;

    const publication = lkParticipant.getTrackPublication(trackSource);
    const track = publication?.track;

    if (track) {
      track.attach(el);
    } else {
      el.srcObject = null;
    }

    return () => {
      if (track) {
        track.detach(el);
      }
    };
  }, [lkParticipant, isScreenSharePlayer, trackVersion]);

  // ─── Attach audio track (remote only) ─────────────────────────────────
  useEffect(() => {
    const el = audioRef.current;
    if (!lkParticipant || isLocal || !el) return;

    const publication = lkParticipant.getTrackPublication(Track.Source.Microphone);
    const track = publication?.track;

    if (track) {
      track.attach(el);
    }

    return () => {
      if (track) {
        track.detach(el);
      }
    };
  }, [lkParticipant, isLocal, trackVersion]);

  // ─── Derive display state from LiveKit participant directly ───────────
  const rawName = participant?.user?.username || fallbackName || "User";
  const name = isLocal && !isScreenSharePlayer ? `${rawName} (You)` : rawName;
  
  // For video: prefer LiveKit's live state, fall back to DB participant data
  const isVideoOn = isScreenSharePlayer 
    ? true 
    : lkParticipant
      ? lkParticipant.isCameraEnabled
      : (isCamOn ?? participant?.videoEnabled ?? false);

  const audioOn = lkParticipant
    ? lkParticipant.isMicrophoneEnabled
    : (isMicOn ?? participant?.audioEnabled ?? true);
    
  // For remote participants: read handRaised directly from LiveKit metadata
  // (synced in real-time by the SFU's ParticipantMetadataChanged event).
  // For local participant: use the isHandRaised prop from the hook.
  const handRaised = isLocal
    ? (isHandRaised ?? false)
    : parseMetadata(lkParticipant?.metadata).handRaised ?? false;

  return (
    <div className={`${styles["video-section"]} ${isScreenSharePlayer ? styles["screen-share-presentation"] : ""}`}>
      <video
        ref={videoRef}
        className={`${styles["video-feed"]} ${isVideoOn ? "" : styles.hidden} ${isScreenSharePlayer ? styles["screen-share-video"] : ""}`}
        autoPlay
        playsInline
        muted={isLocal}
      />

      {/* Hidden audio element for remote participants */}
      {!isLocal && <audio ref={audioRef} autoPlay />}

      {!isVideoOn && !isScreenSharePlayer && (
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
            {audioOn ? (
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
