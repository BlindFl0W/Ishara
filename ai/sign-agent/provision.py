# provision.py — download-if-missing checkpoint provisioning (KD-1).
#
# Mirrors the video-upload feature's convention (see legacy-frontend/README.md):
# weights live in the PUBLIC Hugging Face repo `A-m-r/GP_Ishara_models` under a
# per-feature folder (here: `realtime_sign/`). Locally we download once into
# `assets/<folder>/` and reuse the file on every subsequent run with no network
# call; in Docker the same files are baked at build time (Dockerfile), so the
# check below simply finds them already present.
#
# Public repo → no HF_TOKEN required (KD-7).

import logging
import os

logger = logging.getLogger("sign-agent.provision")

# assets/ lives next to this module.
_ASSETS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets")


def ensure_local(repo_id: str, revision: str, folder: str, filename: str) -> str:
    """Return a local path to ``filename``, downloading it from HF only if absent.

    Parameters
    ----------
    repo_id  : Hugging Face repo, e.g. "A-m-r/GP_Ishara_models" (public).
    revision : git revision to pin — "main" or an exact commit SHA (HF_REVISION).
    folder   : per-feature subfolder inside the repo, e.g. "realtime_sign".
    filename : checkpoint file name, e.g. "MODEL_CHECKPOINT.pt".

    Returns
    -------
    Absolute path to the checkpoint on the local filesystem.
    """
    local_dir = os.path.join(_ASSETS_DIR, folder)
    local_path = os.path.join(local_dir, filename)

    if os.path.exists(local_path):
        logger.info("checkpoint present, skipping download: %s", local_path)
        return local_path

    # Imported lazily so the mock/skeleton path never requires huggingface_hub.
    from huggingface_hub import hf_hub_download

    os.makedirs(local_dir, exist_ok=True)
    logger.info(
        "downloading %s/%s (rev %s) from %s …", folder, filename, revision, repo_id
    )
    downloaded = hf_hub_download(
        repo_id=repo_id,
        filename=f"{folder}/{filename}",
        revision=revision,
        local_dir=_ASSETS_DIR,   # lands at assets/<folder>/<filename>
    )
    logger.info("downloaded checkpoint → %s", downloaded)
    return downloaded
