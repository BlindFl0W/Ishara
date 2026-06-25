import torch
import numpy as np
import arabic_reshaper
from bidi.algorithm import get_display

from config import SAMPLE_RATE
from model.loader import load_model
from audio.capture import create_audio_stream, audio_queue
from audio.vad import is_speech
from utils.processor import preprocess_audio

def transcribe_chunk(audio: np.ndarray, processor, model, device) -> str:
    """
    Run inference on a single audio chunk.
    Returns the Arabic transcription string.
    """
    # Step 1: Extract mel-spectrogram features
    inputs = processor(
        audio,
        sampling_rate=SAMPLE_RATE,
        return_tensors="pt"
    )
    input_features = inputs["input_features"].to(device)

    # Step 2: Generate token IDs (forced to Arabic transcription)
    with torch.no_grad():
        predicted_ids = model.generate(
            input_features,
            language="ar",
            task="transcribe"
        )

    # Step 3: Decode token IDs to Arabic text
    transcription = processor.batch_decode(
        predicted_ids,
        skip_special_tokens=True
    )[0]

    return transcription.strip()


def main():
    # Load model once at startup
    processor, model, device = load_model()

    print("🎙️  Real-Time Egyptian Arabic ASR is running...")
    print("     Speak into your microphone. Press Ctrl+C to stop.\n")

    with create_audio_stream():
        try:
            while True:
                # Wait for the next audio chunk from the microphone
                raw_chunk = audio_queue.get()

                # Preprocess the audio
                audio = preprocess_audio(raw_chunk)

                # Skip silent chunks — no need to run inference on silence
                if not is_speech(audio):
                    continue

                # Transcribe the chunk
                result = transcribe_chunk(audio, processor, model, device)

                if result:
                    # Fix disconnected Arabic letters and reverse order for the terminal
                    reshaped_text = arabic_reshaper.reshape(result)
                    bidi_text = get_display(reshaped_text)
                    print(f"📝  {bidi_text}")

        except KeyboardInterrupt:
            print("\n\n✅ Stopped.")


if __name__ == "__main__":
    main()
