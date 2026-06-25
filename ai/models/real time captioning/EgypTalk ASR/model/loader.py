# model/loader.py
import torch
from nemo.collections.asr.models import ASRModel
from config import MODEL_ID

def get_device():
    """Automatically select GPU if available, otherwise CPU."""
    if torch.cuda.is_available():
        print("✅ GPU detected — using CUDA.")
        return "cuda"
    print("⚠️  No GPU found — using CPU (slower).")
    return "cpu"

from huggingface_hub import hf_hub_download

def load_model():
    """
    Load EgypTalk-ASR-v2 via NeMo.
    Downloads the specific .nemo file from HuggingFace and restores the model from it.
    Returns: (model, device)
    """
    device = get_device()
    print(f"Loading model: {MODEL_ID} ...")

    # The file in the repository is named 'asr-egyptian-nemo-v2.0.nemo'
    nemo_file_path = None
    retries = 3
    for attempt in range(retries):
        try:
            nemo_file_path = hf_hub_download(
                repo_id=MODEL_ID,
                filename="asr-egyptian-nemo-v2.0.nemo"
            )
            break
        except Exception as e:
            print(f"⚠️  Download failed on attempt {attempt + 1}/{retries}: {e}")
            if attempt < retries - 1:
                import time
                print("Retrying in 2 seconds...")
                time.sleep(2)
            else:
                print("❌ Failed to download the model after multiple attempts.")
                raise e

    # Use restore_from on the specific .nemo file path
    model = ASRModel.restore_from(nemo_file_path)
    model = model.to(device)
    model.eval()

    print("✅ Model loaded successfully.\n")
    return model, device