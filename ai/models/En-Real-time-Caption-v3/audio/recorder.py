import sounddevice as sd
import numpy as np
import config

def record_audio_chunk():
    """
    Records audio until a brief period of silence is detected or MAX_DURATION is reached.
    This prevents cutting off words mid-sentence.
    """
    chunk_duration = 0.5  # Check for silence every 0.5 seconds
    chunk_samples = int(config.SAMPLE_RATE * chunk_duration)
    
    max_silence_chunks = max(1, int(config.SILENCE_DURATION / chunk_duration))
    max_total_chunks = max(1, int(config.MAX_DURATION / chunk_duration))
    
    audio_buffer = []
    silence_chunks = 0
    has_speech = False
    
    # Use an InputStream to avoid dropping audio between recording chunks
    with sd.InputStream(samplerate=config.SAMPLE_RATE, channels=1, dtype="float32") as stream:
        for _ in range(max_total_chunks):
            chunk, _ = stream.read(chunk_samples)
            audio_buffer.append(chunk)
            
            # Calculate RMS energy of the current chunk
            rms = np.sqrt(np.mean(chunk**2))
            
            if rms > config.SILENCE_THRESHOLD:
                has_speech = True
                silence_chunks = 0
            else:
                silence_chunks += 1
                
            # Stop early if we've captured speech followed by enough silence
            if has_speech and silence_chunks >= max_silence_chunks:
                break
                
    # If no speech was detected at all, return None to skip transcription
    if not has_speech:
        return None
        
    # Flatten the multi-dimensional array into a 1D audio stream
    return np.concatenate(audio_buffer).flatten()
