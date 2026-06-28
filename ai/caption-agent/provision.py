# provision.py — download-if-missing checkpoint provisioning.
#
# Mirrors sign-agent/provision.py: weights live in project-local assets/
# subdirectories. Locally we download once and reuse with no network call;
# in Docker the same files are baked at build time (Dockerfile), so the
# check below simply finds them already present.
#
# huggingface_hub is imported lazily so mock mode / unit tests run without it.

import logging
import os

logger = logging.getLogger("caption-agent.provision")

_ASSETS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets")


def ensure_nemo(
    repo_id: str,
    filename: str,
    revision: str = "main",
    assets_dir: str = _ASSETS_DIR,
) -> str:
    """Return a local path to the NeMo checkpoint, downloading from HF only if absent."""
    local_dir = os.path.join(assets_dir, "nemo")
    local_path = os.path.join(local_dir, filename)

    if os.path.exists(local_path):
        logger.info("NeMo checkpoint present, skipping download: %s", local_path)
        return local_path

    from huggingface_hub import hf_hub_download

    os.makedirs(local_dir, exist_ok=True)
    logger.info("downloading NeMo %s/%s (rev=%s) …", repo_id, filename, revision)
    downloaded = hf_hub_download(
        repo_id=repo_id,
        filename=filename,
        revision=revision,
        local_dir=local_dir,
    )
    logger.info("downloaded NeMo checkpoint → %s", downloaded)
    return downloaded


def ensure_whisper(
    model_size: str,
    revision: str = "main",
    assets_dir: str = _ASSETS_DIR,
) -> str:
    """Return a local directory path to the faster-whisper model, downloading if absent.

    faster-whisper accepts a directory path in place of a model-size string, so
    the returned path can be passed directly to WhisperModel().
    """
    local_dir = os.path.join(assets_dir, "whisper", model_size)

    if os.path.exists(os.path.join(local_dir, "model.bin")):
        logger.info("Whisper model present, skipping download: %s", local_dir)
        return local_dir

    from huggingface_hub import snapshot_download

    os.makedirs(local_dir, exist_ok=True)
    logger.info("downloading faster-whisper-%s (rev=%s) …", model_size, revision)
    snapshot_download(
        repo_id=f"Systran/faster-whisper-{model_size}",
        local_dir=local_dir,
        revision=revision,
    )
    logger.info("downloaded Whisper model → %s", local_dir)
    return local_dir
