# Real-Time Egyptian Arabic ASR (Whisper)

This repository contains a real-time speech recognition system for Egyptian Arabic, built on top of the Hugging Face `transformers` library. It uses a fine-tuned Whisper model to transcribe live microphone audio, integrating Voice Activity Detection (VAD) and terminal text formatting for seamless Arabic text display.

## Model
- **Model ID**: `itshamdi404/Egy_Arabic_whisper-small`
- **Framework**: Hugging Face Transformers (`transformers`, `torch`)
- **Architecture**: Whisper (Small)
- **Language**: Arabic (`ar`)

## Features
- **Real-Time Transcription**: Continuously captures microphone input and runs inference using Whisper.
- **Voice Activity Detection (VAD)**: Ignores silent chunks to optimize CPU/GPU usage and prevent empty transcriptions.
- **Native Arabic Terminal Rendering**: Uses `arabic-reshaper` and `python-bidi` to fix disconnected characters and ensure correct Right-to-Left (RTL) output in standard terminals.

## Requirements
Ensure you have Python installed. The system requires `transformers`, `PyTorch`, `sounddevice` (for audio capture), and other supporting libraries.

Install all required packages via `requirements.txt`:
```bash
pip install -r requirements.txt
```
*Note: Ensure you have `portaudio` or equivalent system libraries installed if `sounddevice` throws errors regarding missing audio backends.*

## Project Structure
- `SpeechRecognition.py`: The main execution script.
- `config.py`: Centralized configuration settings.
- `model/loader.py`: Handles downloading and loading the Hugging Face Whisper model and processor.
- `audio/capture.py`: Sets up the asynchronous microphone audio queue.
- `audio/vad.py`: Determines if an audio chunk contains speech or silence.
- `utils/processor.py`: Utility functions for audio preprocessing before passing to the processor.

## Configuration
You can adjust the parameters in `config.py` to tune the balance between latency and accuracy:
- `CHUNK_DURATION_SECONDS` (5): The length of the audio chunk sent to Whisper. Higher values give the model more context for accurate translation, but increase the delay.
- `VAD_ENERGY_THRESHOLD` (0.01): Audio chunks with energy lower than this are ignored as silence.
- `SAMPLE_RATE` (16000): Required sample rate for the Whisper model.

## Usage
Run the following command to start the application:
```bash
python SpeechRecognition.py
```
The application will begin listening to your default microphone. The transcribed Egyptian Arabic text will be printed to your console in real-time. Press `Ctrl+C` to safely stop the process.
