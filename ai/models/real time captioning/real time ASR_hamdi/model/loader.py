import torch
from transformers import WhisperProcessor, WhisperForConditionalGeneration
from config import MODEL_ID, LANGUAGE, TASK

def get_device():
    """Automatically select GPU if available, otherwise CPU."""
    if torch.cuda.is_available():
        print("✅ GPU detected — using CUDA.")
        return torch.device("cuda")
    print("⚠️  No GPU found — using CPU (slower).")
    return torch.device("cpu")

def load_model():
    """
    Load the Egyptian Arabic Whisper model and processor.
    First run: downloads ~240MB from HuggingFace and caches locally.
    Subsequent runs: loads instantly from cache.
    """
    device = get_device()
    print(f"Loading model: {MODEL_ID} ...")

    processor = WhisperProcessor.from_pretrained(
        MODEL_ID,
        language=LANGUAGE,
        task=TASK
    )

    model = WhisperForConditionalGeneration.from_pretrained(MODEL_ID)
    model = model.to(device)
    model.eval()  # Disable dropout for inference

    print("✅ Model loaded successfully.\n")
    return processor, model, device

