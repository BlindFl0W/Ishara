"""
Manual check that the real ASR models actually transcribe - no LiveKit, no meeting, no Docker.

This calls the same WhisperTranscriber / NemoTranscriber classes the live agent uses
(see transcriber.py), but feeds them a WAV file or live mic recording directly.

Setup (one-time):
    .venv/Scripts/python.exe -m pip install -r requirements-model.txt
    .venv/Scripts/python.exe -m pip install sounddevice   # only needed for --record

Usage:
    # Against an existing 16kHz mono WAV file:
    .venv/Scripts/python.exe manual_model_check.py --lang EN  --file path\\to\\english.wav
    .venv/Scripts/python.exe manual_model_check.py --lang EGY --file path\\to\\egyptian.wav

    # Or record straight from your microphone instead of using a file:
    .venv/Scripts/python.exe manual_model_check.py --lang EN  --record 6
    .venv/Scripts/python.exe manual_model_check.py --lang EGY --record 6

The first run for each language downloads model weights (NeMo ~1GB+, Whisper base.en ~150MB)
and can take several minutes. Later runs reuse the cached weights and are fast.
"""
import argparse

import numpy as np

from config import Config
from transcriber import NemoTranscriber, WhisperTranscriber

SAMPLE_RATE = 16000


def load_wav(path: str) -> np.ndarray:
    import soundfile as sf

    pcm, sr = sf.read(path, dtype="float32")
    if pcm.ndim > 1:
        pcm = pcm.mean(axis=1)  # downmix stereo -> mono
    if sr != SAMPLE_RATE:
        raise SystemExit(
            f"'{path}' is {sr}Hz, but the models expect {SAMPLE_RATE}Hz.\n"
            f"Resample it first, e.g.: ffmpeg -i \"{path}\" -ar 16000 -ac 1 \"{path}.16k.wav\""
        )
    return pcm


def record(seconds: float) -> np.ndarray:
    import sounddevice as sd

    print(f"Default input device: {sd.query_devices(kind='input')['name']}")
    print(f"Recording {seconds:.1f}s - SPEAK NOW...", flush=True)
    pcm = sd.rec(int(seconds * SAMPLE_RATE), samplerate=SAMPLE_RATE, channels=1, dtype="float32")
    sd.wait()
    pcm = pcm.reshape(-1)

    # Tell the user whether the mic actually captured anything (silence => empty transcript).
    peak = float(np.abs(pcm).max()) if pcm.size else 0.0
    bars = int(min(peak, 1.0) * 40)
    print(f"Done. Mic level: [{'#' * bars}{'-' * (40 - bars)}] peak={peak:.3f}")
    if peak < 0.01:
        print("  WARNING: that's basically silence - wrong mic, muted, or speaking too quietly.")

    # Save the clip so we can replay/inspect it if the transcript looks off.
    try:
        import soundfile as sf

        sf.write("last_recording.wav", pcm, SAMPLE_RATE)
        print("  Saved your audio to last_recording.wav")
    except Exception:
        pass
    return pcm


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--lang", required=True, choices=["EN", "EGY"], help="Which model to run")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--file", help="Path to a 16kHz mono WAV file")
    source.add_argument("--record", type=float, metavar="SECONDS", help="Record from the mic instead of a file")
    args = parser.parse_args()

    pcm = load_wav(args.file) if args.file else record(args.record)

    config = Config.from_env()
    transcriber = WhisperTranscriber(config) if args.lang == "EN" else NemoTranscriber(config)

    print(f"Loading the {args.lang} model (first time downloads weights, can take a few minutes)...")
    result = transcriber.transcribe(pcm, args.lang)

    print("\n--- Transcript ---")
    print(result.text or "(empty - no speech detected, try a louder/clearer clip)")


if __name__ == "__main__":
    main()
