# SpeechRecognition.py
import numpy as np
import tempfile, os, soundfile as sf
import arabic_reshaper
from bidi.algorithm import get_display

import logging
from nemo.utils import logging as nemo_logging
nemo_logging.setLevel(logging.ERROR)

from config import SAMPLE_RATE
from model.loader import load_model
from audio.capture import create_audio_stream, audio_queue
from audio.vad import is_speech
from utils.processor import preprocess_audio


def transcribe_chunk(audio: np.ndarray, model) -> str:
    """
    Run NeMo inference on a single audio chunk.
    NeMo's .transcribe() expects either a file path or a list of file paths.
    We write the chunk to a temp WAV file and pass it in.
    Returns the Arabic transcription string.
    """
    # Write chunk to a temporary WAV file (NeMo requires a file path)
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp_path = tmp.name
        sf.write(tmp_path, audio, SAMPLE_RATE)

    try:
        import contextlib
        import sys
        # Completely silence NeMo warnings during transcription
        with open(os.devnull, "w") as f, contextlib.redirect_stdout(f), contextlib.redirect_stderr(f):
            transcriptions = model.transcribe([tmp_path], verbose=False)
        
        # NeMo transcribe() may return a tuple depending on the model type
        if isinstance(transcriptions, tuple):
            transcriptions = transcriptions[0]
            
        # Get the first result
        result = transcriptions[0] if transcriptions else ""
        
        # RNNT models return Hypothesis objects; extract the text
        if hasattr(result, "text"):
            result = result.text
        elif not isinstance(result, str):
            result = str(result)
            
    finally:
        os.remove(tmp_path)  # Clean up temp file

    return result.strip() if result else ""


def main():
    # Load model once at startup (no processor needed with NeMo)
    model, device = load_model()

    print("🎙️  Real-Time Egyptian Arabic ASR is running...")
    print("     Speak into your microphone. Press Ctrl+C to stop.\n")

    with create_audio_stream():
        try:
            while True:
                # Wait for the next audio chunk from the microphone
                raw_chunk = audio_queue.get()

                # Preprocess: flatten + normalize
                audio = preprocess_audio(raw_chunk)

                # Skip silent chunks — no need to run inference on silence
                if not is_speech(audio):
                    continue

                # Transcribe the chunk via NeMo
                result = transcribe_chunk(audio, model)

                if result:
                    # Fix disconnected Arabic letters + RTL order for terminal
                    reshaped_text = arabic_reshaper.reshape(result)
                    bidi_text = get_display(reshaped_text)
                    print(f"📝  {bidi_text}")

        except KeyboardInterrupt:
            print("\n\n✅ Stopped.")


if __name__ == "__main__":
    main()