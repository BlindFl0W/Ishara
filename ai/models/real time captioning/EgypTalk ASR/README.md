# Real-Time Egyptian Arabic ASR (EgypTalk)

This repository contains a real-time speech recognition system specifically optimized for Egyptian Arabic. It captures live audio from the microphone, processes it using Voice Activity Detection (VAD) to skip silence, and transcribes the speech using the `NAMAA-Space/EgypTalk-ASR-v2` NeMo FastConformer model.

## Model
- **Model ID**: `NAMAA-Space/EgypTalk-ASR-v2`
- **Framework**: NVIDIA NeMo
- **Architecture**: FastConformer
- **Language**: Egyptian Arabic

## Features
- **Real-Time Processing**: Captures and processes microphone audio in configurable chunks.
- **Voice Activity Detection (VAD)**: Skips silent audio chunks to improve performance and avoid hallucinated transcriptions.
- **RTL Arabic Terminal Display**: Automatically reshapes and fixes the Bidirectional (Bidi) text display so Arabic text renders perfectly in the terminal.

## Requirements
Ensure you have Python installed. The system requires `nemo_toolkit`, `PyTorch`, `sounddevice` (for microphone access), and other utilities.

You can install all dependencies via the provided `requirements.txt`:
```bash
pip install -r requirements.txt
```
*Note: You may need system-level audio dependencies (like `portaudio`) depending on your operating system to allow `sounddevice` and `soundfile` to work properly.*

## Project Structure
- `SpeechRecognition.py`: The main entry point for the real-time transcription.
- `config.py`: The central configuration file.
- `model/loader.py`: Handles downloading and loading the NeMo model.
- `audio/capture.py`: Manages the microphone audio stream.
- `audio/vad.py`: Voice Activity Detection logic.
- `utils/processor.py`: Audio preprocessing (flattening, normalization, etc.).

## Configuration
You can tweak the settings in `config.py` to match your hardware and preferences:
- `SAMPLE_RATE` (16000): NeMo requires exactly 16kHz mono audio.
- `CHUNK_DURATION_SECONDS` (3): The duration of audio captured before running transcription. Lower values make the system more responsive but might split words.
- `VAD_ENERGY_THRESHOLD` (0.01): The silence threshold. Chunks with energy below this value are skipped.

## Usage
To start transcribing your speech in real-time, simply run:
```bash
python SpeechRecognition.py
```
Speak into your microphone, and the Arabic transcriptions will appear in your terminal. Press `Ctrl+C` to stop the script.
