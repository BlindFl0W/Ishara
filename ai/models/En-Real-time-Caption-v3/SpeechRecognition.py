import sys
from model.whisper_model import load_model
from audio.recorder import record_audio_chunk
import config

def main():
    model = load_model()

    print("\n🎤 Listening... Start speaking English! (Press Ctrl+C to stop)\n")
    
    try:
        while True:
            # Record a short burst of audio
            audio_data = record_audio_chunk()
            
            # If no speech was detected, skip transcription
            if audio_data is None:
                continue
                
            # Run the Hugging Face model over the audio chunk
            segments, info = model.transcribe(
                audio_data, 
                beam_size=config.BEAM_SIZE, 
            )
            
            # Print the text chunks dynamically, filtering by detected language
            # 2. We check if the detected language is English
            if info.language == "en":
                # 3. If it is English, print the captions
                for segment in segments:
                    if segment.text.strip():
                        print(f"{segment.text.strip()}", end=' ')
                        sys.stdout.flush()
            else:
                # If it's not English, we just ignore it!
                pass

    except KeyboardInterrupt:
        print("\n👋 Exiting captioning tool.")

if __name__ == "__main__":
    main()
