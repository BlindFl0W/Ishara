import os
import urllib.request

REPO_URL = "https://github.com/rezwanh001/MSLR-Pose86K-CSLR-Isharah"
MODELS_URL = "https://github.com/rezwanh001/MSLR-Pose86K-CSLR-Isharah/blob/main/Update_MSLR-2025/src/model.py"
RAW_MODELS_URL = "https://raw.githubusercontent.com/rezwanh001/MSLR-Pose86K-CSLR-Isharah/refs/heads/main/Update_MSLR-2025/src/model.py"
DESTINATION_DIR = "."
DESTINATION_FILE = "models.py"

def download_models():
    target_file = os.path.join(DESTINATION_DIR, DESTINATION_FILE)


    if not os.path.exists(DESTINATION_DIR):
        os.makedirs(DESTINATION_DIR, exist_ok=True)
    
    with urllib.request.urlopen(RAW_MODELS_URL) as response:
            content = response.read().decode('utf-8')
    
    header = f"""# THIS FILE IS DOWNLOADED FROM THE FOLLOWING REPOSITORY:
# {REPO_URL}
# FROM THE FOLLOWING FILE:
# {MODELS_URL}

# ALL CREDITS GO TO THE ORIGINAL AUTHOR
"""
    with open(target_file, 'w') as file:
        file.write(header + content)

if __name__ == "__main__":
    download_models()