# provision_build.py — build-time checkpoint downloader for sign-agent.
#
# Called by the Dockerfile instead of an inline `python -c` one-liner so that
# errors surface with real tracebacks and the logic is readable and testable.
#
# Environment variables (set via ARG → ENV in the Dockerfile):
#   SIGN_MODEL_REPO        HF repo id, e.g. "A-m-r/GP_Ishara_models"
#   SIGN_MODEL_FOLDER      per-feature subfolder, e.g. "video_upload"
#   SIGN_MODEL_FILE        first checkpoint filename
#   SIGN_GLOSS2TEXT_FILE   second checkpoint filename
#   HF_REVISION            git revision / commit SHA (default: "main")

import os
from huggingface_hub import hf_hub_download

repo_id   = os.environ["SIGN_MODEL_REPO"]
folder    = os.environ["SIGN_MODEL_FOLDER"]
revision  = os.environ.get("HF_REVISION", "main")
files     = [
    os.environ["SIGN_MODEL_FILE"],
    os.environ["SIGN_GLOSS2TEXT_FILE"],
]
local_dir = "assets"

os.makedirs(local_dir, exist_ok=True)

for fname in files:
    hf_path = f"{folder}/{fname}"
    print(f"downloading {repo_id}/{hf_path} @ {revision} …")
    downloaded = hf_hub_download(
        repo_id=repo_id,
        filename=hf_path,
        revision=revision,
        local_dir=local_dir,
    )
    print(f"  → {downloaded}")
