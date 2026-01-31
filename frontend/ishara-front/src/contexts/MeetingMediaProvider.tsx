import { createContext, useContext, useState, useCallback, type ReactNode } from "react";

interface MeetingMediaContextType {
  localStream: MediaStream | null;
  isMicOn: boolean;
  isCamOn: boolean;
  micError: boolean;
  camError: boolean;
  toggleMic: () => Promise<void>;
  toggleCam: () => Promise<void>;
  stopStream: () => void;
  resetError: (type: 'mic' | 'cam') => void; // <--- NEW
}

const MeetingMediaContext = createContext<MeetingMediaContextType | undefined>(undefined);

export function MeetingMediaProvider({ children }: { children: ReactNode }) {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [isMicOn, setIsMicOn] = useState(false);
  const [isCamOn, setIsCamOn] = useState(false);
  const [micError, setMicError] = useState(false);
  const [camError, setCamError] = useState(false);

  // Helper to update specific tracks
  const updateStreamTrack = useCallback((newTrack: MediaStreamTrack | null, type: 'video' | 'audio') => {
    setLocalStream((prevStream) => {
      if (!prevStream) {
        return newTrack ? new MediaStream([newTrack]) : null;
      }

      const currentTracks = prevStream.getTracks();
      const tracksToKeep = currentTracks.filter((t) => t.kind !== type);
      const tracksToStop = currentTracks.filter((t) => t.kind === type);

      tracksToStop.forEach((t) => t.stop());

      const newTracks = [...tracksToKeep];
      if (newTrack) newTracks.push(newTrack);

      return new MediaStream(newTracks);
    });
  }, []);

  const toggleMic = useCallback(async () => {
    if (isMicOn) {
      updateStreamTrack(null, 'audio');
      setIsMicOn(false);
      setMicError(false);
    } else {
      try {
        setMicError(false);
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        updateStreamTrack(stream.getAudioTracks()[0], 'audio');
        setIsMicOn(true);
      } catch (err) {
        console.error("Mic permission denied:", err);
        setMicError(true);
      }
    }
  }, [isMicOn, updateStreamTrack]);

  const toggleCam = useCallback(async () => {
    if (isCamOn) {
      updateStreamTrack(null, 'video');
      setIsCamOn(false);
      setCamError(false);
    } else {
      try {
        setCamError(false);
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        updateStreamTrack(stream.getVideoTracks()[0], 'video');
        setIsCamOn(true);
      } catch (err) {
        console.error("Camera permission denied:", err);
        setCamError(true);
      }
    }
  }, [isCamOn, updateStreamTrack]);

  const stopStream = useCallback(() => {
    if (localStream) {
      localStream.getTracks().forEach(track => track.stop());
      setLocalStream(null);
      setIsMicOn(false);
      setIsCamOn(false);
      setMicError(false);
      setCamError(false);
    }
  }, [localStream]);

  // NEW: Function to manually dismiss errors
  const resetError = useCallback((type: 'mic' | 'cam') => {
    if (type === 'mic') setMicError(false);
    if (type === 'cam') setCamError(false);
  }, []);

  return (
    <MeetingMediaContext.Provider
      value={{ 
        localStream, 
        isMicOn, 
        isCamOn, 
        micError, 
        camError, 
        toggleMic, 
        toggleCam, 
        stopStream,
        resetError // <--- Exported
      }}
    >
      {children}
    </MeetingMediaContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useMeetingMedia() {
  const context = useContext(MeetingMediaContext);
  if (context === undefined) {
    throw new Error("useMeetingMedia must be used within a MeetingMediaProvider");
  }
  return context;
}