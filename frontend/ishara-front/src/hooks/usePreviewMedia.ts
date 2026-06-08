import { useState, useEffect, useCallback, useRef } from 'react';

/**
 * A lightweight hook for previewing local camera and microphone
 * before joining a meeting (used in the JoinMeeting lobby).
 */
export function usePreviewMedia() {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [isMicOn, setIsMicOn] = useState(false);
  const [isCamOn, setIsCamOn] = useState(false);
  const [micError, setMicError] = useState(false);
  const [camError, setCamError] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);

  // Stop all tracks in the current stream
  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setLocalStream(null);
    }
  }, []);

  // Initialize media (both video and audio) to see if permissions are granted
  const initMedia = useCallback(async () => {
    stopTracks();
    setMicError(false);
    setCamError(false);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });

      // By default in the lobby, we might want to start with them off, but
      // we need to request permissions first. Let's start with both ON so the user can preview.
      streamRef.current = stream;
      setLocalStream(stream);
      setIsMicOn(true);
      setIsCamOn(true);
    } catch (err) {
      console.warn("Failed to get preview media", err);
      // If failed, we just leave them off and show error
      setMicError(true);
      setCamError(true);
    }
  }, [stopTracks]);

  // Run once on mount
  useEffect(() => {
    const initId = window.setTimeout(() => {
      void initMedia();
    }, 0);
    return () => {
      window.clearTimeout(initId);
      stopTracks();
    };
  }, [initMedia, stopTracks]);

  const toggleMic = useCallback(() => {
    if (streamRef.current) {
      const audioTracks = streamRef.current.getAudioTracks();
      audioTracks.forEach((track) => {
        track.enabled = !isMicOn;
      });
      setIsMicOn(!isMicOn);
    }
  }, [isMicOn]);

  const toggleCam = useCallback(() => {
    if (streamRef.current) {
      const videoTracks = streamRef.current.getVideoTracks();
      videoTracks.forEach((track) => {
        track.enabled = !isCamOn;
      });
      setIsCamOn(!isCamOn);
    }
  }, [isCamOn]);

  const resetError = useCallback((type: 'mic' | 'cam' | 'screen') => {
    if (type === 'mic') setMicError(false);
    if (type === 'cam') setCamError(false);
  }, []);

  return {
    localStream,
    isMicOn,
    isCamOn,
    toggleMic,
    toggleCam,
    micError,
    camError,
    resetError,
    stopTracks,
  };
}
