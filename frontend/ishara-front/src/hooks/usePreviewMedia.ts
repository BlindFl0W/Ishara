import { useState, useEffect, useCallback, useRef } from 'react';
import {
  getPreferredAudioInput,
  getPreferredVideoInput,
  getPreferredAudioOutput,
  setPreferredAudioInput,
  setPreferredVideoInput,
  setPreferredAudioOutput,
} from '../utils/mediaDevicePrefs';

/**
 * A lightweight hook for previewing local camera and microphone
 * before joining a meeting (used in the JoinMeeting lobby).
 *
 * Also exposes the available input devices and lets the user switch the active
 * mic/camera; the choice is persisted (see {@link mediaDevicePrefs}) so it carries
 * into the meeting room.
 */
export function usePreviewMedia() {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [isMicOn, setIsMicOn] = useState(false);
  const [isCamOn, setIsCamOn] = useState(false);
  const [micError, setMicError] = useState(false);
  const [camError, setCamError] = useState(false);

  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputDevices, setAudioOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState<string>("");
  const [selectedVideoId, setSelectedVideoId] = useState<string>("");
  const [selectedOutputId, setSelectedOutputId] = useState<string>("");

  const streamRef = useRef<MediaStream | null>(null);
  // Latest on/off, read inside applyDevice without re-creating the callback.
  const isMicOnRef = useRef(isMicOn);
  const isCamOnRef = useRef(isCamOn);
  useEffect(() => {
    isMicOnRef.current = isMicOn;
    isCamOnRef.current = isCamOn;
  }, [isMicOn, isCamOn]);

  // Refresh the device lists. Labels are only populated once permission is granted.
  const refreshDevices = useCallback(async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioDevices(devices.filter((d) => d.kind === "audioinput"));
      setVideoDevices(devices.filter((d) => d.kind === "videoinput"));
      const outputs = devices.filter((d) => d.kind === "audiooutput");
      setAudioOutputDevices(outputs);
      // Seed the speaker selection on first enumerate (there's no track to read it from,
      // unlike mic/cam). Keep any existing choice; prefer the persisted one.
      setSelectedOutputId((prev) => {
        if (prev || outputs.length === 0) return prev;
        const preferred = getPreferredAudioOutput();
        return outputs.find((d) => d.deviceId === preferred)?.deviceId ?? outputs[0].deviceId;
      });
    } catch (err) {
      console.warn("Failed to enumerate devices", err);
    }
  }, []);

  // Stop all tracks in the current stream
  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setLocalStream(null);
    }
  }, []);

  // Initialize media (both video and audio) to see if permissions are granted.
  // Seeds from any persisted device choice.
  const initMedia = useCallback(async () => {
    stopTracks();
    setMicError(false);
    setCamError(false);

    const preferredAudio = getPreferredAudioInput();
    const preferredVideo = getPreferredVideoInput();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: preferredVideo ? { deviceId: { ideal: preferredVideo } } : true,
        audio: preferredAudio ? { deviceId: { ideal: preferredAudio } } : true,
      });

      streamRef.current = stream;
      setLocalStream(stream);
      setIsMicOn(true);
      setIsCamOn(true);

      // Reflect the device actually granted in the selectors + persist it.
      const audioId = stream.getAudioTracks()[0]?.getSettings().deviceId ?? "";
      const videoId = stream.getVideoTracks()[0]?.getSettings().deviceId ?? "";
      setSelectedAudioId(audioId);
      setSelectedVideoId(videoId);
      if (audioId) setPreferredAudioInput(audioId);
      if (videoId) setPreferredVideoInput(videoId);

      await refreshDevices();
    } catch (err) {
      console.warn("Failed to get preview media", err);
      // If failed, we just leave them off and show error
      setMicError(true);
      setCamError(true);
    }
  }, [stopTracks, refreshDevices]);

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

  // Keep the device list fresh when hardware is plugged/unplugged.
  useEffect(() => {
    const onChange = () => void refreshDevices();
    navigator.mediaDevices.addEventListener?.("devicechange", onChange);
    return () => navigator.mediaDevices.removeEventListener?.("devicechange", onChange);
  }, [refreshDevices]);

  /**
   * Swap the active mic or camera. Re-acquires only the changed track and rebuilds the
   * stream with a fresh reference so the bound <video> rebinds (the other track is kept,
   * so switching the mic never flickers the camera preview).
   */
  const applyDevice = useCallback(async (kind: "audio" | "video", deviceId: string) => {
    try {
      const constraints: MediaStreamConstraints =
        kind === "audio"
          ? { audio: { deviceId: { exact: deviceId } } }
          : { video: { deviceId: { exact: deviceId } } };
      const fresh = await navigator.mediaDevices.getUserMedia(constraints);
      const newTrack = kind === "audio" ? fresh.getAudioTracks()[0] : fresh.getVideoTracks()[0];
      if (!newTrack) return;

      const prev = streamRef.current;
      const keptKind = kind === "audio" ? "video" : "audio";
      const keptTracks = prev
        ? prev.getTracks().filter((t) => t.kind === keptKind)
        : [];
      // Stop the old track of the kind we're replacing.
      prev?.getTracks().filter((t) => t.kind === kind).forEach((t) => t.stop());

      const enabled = kind === "audio" ? isMicOnRef.current : isCamOnRef.current;
      newTrack.enabled = enabled;

      const next = new MediaStream([...keptTracks, newTrack]);
      streamRef.current = next;
      setLocalStream(next);

      if (kind === "audio") {
        setSelectedAudioId(deviceId);
        setPreferredAudioInput(deviceId);
      } else {
        setSelectedVideoId(deviceId);
        setPreferredVideoInput(deviceId);
      }
      await refreshDevices();
    } catch (err) {
      console.warn(`Failed to switch ${kind} device`, err);
    }
  }, [refreshDevices]);

  const selectAudioDevice = useCallback((deviceId: string) => applyDevice("audio", deviceId), [applyDevice]);
  const selectVideoDevice = useCallback((deviceId: string) => applyDevice("video", deviceId), [applyDevice]);

  // No remote audio plays in the lobby, so selecting an output just persists the choice;
  // it's applied to the room on join (LiveKit audioOutput option).
  const selectOutputDevice = useCallback((deviceId: string) => {
    setSelectedOutputId(deviceId);
    setPreferredAudioOutput(deviceId);
  }, []);

  const toggleMic = useCallback(async () => {
    const nextState = !isMicOn;
    setIsMicOn(nextState);

    if (!nextState) {
      // Turn OFF: fully stop the track to release the hardware light/indicator
      streamRef.current?.getAudioTracks().forEach((track) => {
        track.stop();
        streamRef.current?.removeTrack(track);
      });
    } else {
      // Turn ON: acquire a fresh track
      try {
        const preferredAudio = getPreferredAudioInput();
        const fresh = await navigator.mediaDevices.getUserMedia({
          audio: preferredAudio ? { deviceId: { exact: preferredAudio } } : true,
        });
        const newTrack = fresh.getAudioTracks()[0];
        if (newTrack) {
          if (!streamRef.current) {
            const newStream = new MediaStream([newTrack]);
            streamRef.current = newStream;
            setLocalStream(newStream);
          } else {
            streamRef.current.addTrack(newTrack);
            // Trigger a re-render so components notice the new track
            setLocalStream(new MediaStream(streamRef.current.getTracks()));
          }
        }
      } catch (err) {
        console.warn("Failed to re-acquire microphone", err);
        setMicError(true);
        setIsMicOn(false);
      }
    }
  }, [isMicOn]);

  const toggleCam = useCallback(async () => {
    const nextState = !isCamOn;
    setIsCamOn(nextState);

    if (!nextState) {
      // Turn OFF: fully stop the track to release the hardware light/indicator
      streamRef.current?.getVideoTracks().forEach((track) => {
        track.stop();
        streamRef.current?.removeTrack(track);
      });
    } else {
      // Turn ON: acquire a fresh track
      try {
        const preferredVideo = getPreferredVideoInput();
        const fresh = await navigator.mediaDevices.getUserMedia({
          video: preferredVideo ? { deviceId: { exact: preferredVideo } } : true,
        });
        const newTrack = fresh.getVideoTracks()[0];
        if (newTrack) {
          if (!streamRef.current) {
            const newStream = new MediaStream([newTrack]);
            streamRef.current = newStream;
            setLocalStream(newStream);
          } else {
            streamRef.current.addTrack(newTrack);
            // Trigger a re-render so components notice the new track
            setLocalStream(new MediaStream(streamRef.current.getTracks()));
          }
        }
      } catch (err) {
        console.warn("Failed to re-acquire camera", err);
        setCamError(true);
        setIsCamOn(false);
      }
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
    // Device selection
    audioDevices,
    videoDevices,
    audioOutputDevices,
    selectedAudioId,
    selectedVideoId,
    selectedOutputId,
    selectAudioDevice,
    selectVideoDevice,
    selectOutputDevice,
  };
}
