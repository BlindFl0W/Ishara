from faster_whisper import WhisperModel
import config

def load_model():
    print("Loading Whisper model from Hugging Face... Please wait...")
    model = WhisperModel(
        config.MODEL_SIZE, 
        device=config.DEVICE, 
        compute_type=config.COMPUTE_TYPE
    )
    print(f"🎉 Model '{config.MODEL_SIZE}' loaded successfully!")
    return model
