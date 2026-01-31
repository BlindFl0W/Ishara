import { createContext, useContext, useState, useCallback, type ReactNode } from "react";

interface MeetingMediaContextType {
  localStream: MediaStream | null;
  isMicOn: boolean;
  isCamOn: boolean;
  toggleMic: () => Promise<void>;
  toggleCam: () => Promise<void>;
  stopStream: () => void;
}

const MeetingMediaContext = createContext<MeetingMediaContextType | undefined>(undefined);

export function MeetingMediaProvider({ children }: { children: ReactNode }) {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [isMicOn, setIsMicOn] = useState(false);
  const [isCamOn, setIsCamOn] = useState(false);

  // Helper to update specific tracks without killing the whole stream
  const updateStreamTrack = useCallback((newTrack: MediaStreamTrack | null, type: 'video' | 'audio') => {
    setLocalStream((prevStream) => {
      // If no stream exists yet, create one only if we have a track
      if (!prevStream) {
        return newTrack ? new MediaStream([newTrack]) : null;
      }

      const currentTracks = prevStream.getTracks();
      const tracksToKeep = currentTracks.filter((t) => t.kind !== type);
      const tracksToStop = currentTracks.filter((t) => t.kind === type);

      // Stop old hardware tracks
      tracksToStop.forEach((t) => t.stop());

      // Combine remaining tracks with the new one (if any)
      const newTracks = [...tracksToKeep];
      if (newTrack) newTracks.push(newTrack);

      return new MediaStream(newTracks);
    });
  }, []);

  const toggleMic = useCallback(async () => {
    if (isMicOn) {
      updateStreamTrack(null, 'audio');
      setIsMicOn(false);
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        updateStreamTrack(stream.getAudioTracks()[0], 'audio');
        setIsMicOn(true);
      } catch (err) {
        console.error("Mic permission denied:", err);
      }
    }
  }, [isMicOn, updateStreamTrack]);

  const toggleCam = useCallback(async () => {
    if (isCamOn) {
      updateStreamTrack(null, 'video');
      setIsCamOn(false);
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        updateStreamTrack(stream.getVideoTracks()[0], 'video');
        setIsCamOn(true);
      } catch (err) {
        console.error("Camera permission denied:", err);
      }
    }
  }, [isCamOn, updateStreamTrack]);

  const stopStream = useCallback(() => {
    if (localStream) {
      localStream.getTracks().forEach(track => track.stop());
      setLocalStream(null);
      setIsMicOn(false);
      setIsCamOn(false);
    }
  }, [localStream]);

  return (
    <MeetingMediaContext.Provider
      value={{ localStream, isMicOn, isCamOn, toggleMic, toggleCam, stopStream }}
    >
      {children}
    </MeetingMediaContext.Provider>
  );
}

export function useMeetingMedia() {
  const context = useContext(MeetingMediaContext);
  if (context === undefined) {
    throw new Error("useMeetingMedia must be used within a MeetingMediaProvider");
  }
  return context;
}