# provision_build.py — build-time checkpoint downloader for caption-agent.
#
# Called by the Dockerfile so errors surface with real tracebacks.
# Environment variables (set from ARG in the Dockerfile):
#   NEMO_MODEL_ID        HF repo id, e.g. "NAMAA-Space/EgypTalk-ASR-v2"
#   NEMO_MODEL_FILE      NeMo checkpoint filename
#   WHISPER_MODEL_SIZE   faster-whisper model size, e.g. "base.en"
#   HF_REVISION          git revision / commit SHA (default: "main")

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from provision import ensure_nemo, ensure_whisper

ensure_nemo(
    repo_id=os.environ["NEMO_MODEL_ID"],
    filename=os.environ["NEMO_MODEL_FILE"],
    revision=os.environ.get("HF_REVISION", "main"),
)
ensure_whisper(
    model_size=os.environ["WHISPER_MODEL_SIZE"],
    revision=os.environ.get("HF_REVISION", "main"),
)
