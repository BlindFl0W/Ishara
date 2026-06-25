# -*- coding: utf-8 -*-
"""
model_loader.py — Single Responsibility: deserialize saved checkpoints into
runnable, eval-mode model instances.

Public API
----------
load_model(checkpoint_path)
    Load the SignLanguageConformer from a training checkpoint.
    Returns (model, idx2word).

load_gloss2text_model(checkpoint_path)
    Load the GlossToTextTransformer and its vocabularies from a checkpoint.
    Returns (model, g_vocab, t_vocab).

load_signbart_model(checkpoint_path)
    Load the SignBart ASL model from a rich checkpoint.
    Returns (model, idx2gloss).
"""

import os
import json
import logging

import torch

from conformer_model import SignLanguageConformer, DEVICE as CONFORMER_DEVICE
from gloss_to_text_model import GlossToTextTransformer, Vocabulary, DEVICE as G2T_DEVICE
from signbart_model import SignBart, DEVICE as SIGNBART_DEVICE

logger = logging.getLogger(__name__)


# ── Conformer loader ──────────────────────────────────────────────────────────

def load_model(checkpoint_path: str):
    """
    Load the SignLanguageConformer from a training checkpoint.

    Returns
    -------
    (model, idx2word)
        model    : SignLanguageConformer in eval mode, placed on DEVICE.
        idx2word : dict mapping token index → gloss word.
    """
    logger.info(f"Loading Conformer checkpoint: {checkpoint_path}")
    ckpt = torch.load(checkpoint_path, map_location=CONFORMER_DEVICE, weights_only=False)

    cfg        = ckpt["cfg"]
    vocab      = ckpt["vocab"]
    vocab_size = len(vocab) - 1  # subtract <blank> at index 0

    model = SignLanguageConformer(vocab_size, cfg)
    model.load_state_dict(ckpt["model_state_dict"])
    model.to(CONFORMER_DEVICE)
    model.eval()

    idx2word    = {v: k for k, v in vocab.items()}
    idx2word[0] = "<blank>"

    metrics = ckpt.get("metrics", {})
    epoch   = ckpt.get("epoch", "?")
    val_wer = metrics.get("val_wer", None)
    val_acc = metrics.get("val_acc", None)

    logger.info(f"Conformer: output_size={model.output_size} | vocab={vocab_size} words")
    logger.info(
        f"Epoch: {epoch}"
        + (f" | Val WER: {val_wer:.4f}" if val_wer is not None else "")
        + (f" | Val Acc: {val_acc:.2f}%" if val_acc is not None else "")
    )
    logger.info(f"Device: {CONFORMER_DEVICE}")
    return model, idx2word


# ── Gloss-to-Text loader ──────────────────────────────────────────────────────

def load_gloss2text_model(checkpoint_path: str):
    """
    Load the GlossToTextTransformer and its vocabularies from a checkpoint.

    Returns
    -------
    (model, g_vocab, t_vocab)
        Returns (None, None, None) if the checkpoint file is not found,
        so callers can degrade gracefully.
    """
    logger.info(f"Loading Gloss-to-Text checkpoint: {checkpoint_path}")
    try:
        ckpt = torch.load(checkpoint_path, map_location=G2T_DEVICE, weights_only=False)
    except FileNotFoundError:
        logger.error(
            f"Gloss-to-Text checkpoint not found at {checkpoint_path}. "
            "Please download it first (see assets/README.md)."
        )
        return None, None, None

    g_vocab = Vocabulary(
        "Gloss",
        ckpt["g_vocab_word2index"],
        {int(k): v for k, v in ckpt["g_vocab_index2word"].items()},
        ckpt["g_vocab_n_words"],
    )
    t_vocab = Vocabulary(
        "Text",
        ckpt["t_vocab_word2index"],
        {int(k): v for k, v in ckpt["t_vocab_index2word"].items()},
        ckpt["t_vocab_n_words"],
    )

    model = GlossToTextTransformer(g_vocab.n_words, t_vocab.n_words)
    model.load_state_dict(ckpt["model_state_dict"])
    model.to(G2T_DEVICE)
    model.eval()

    logger.info(
        f"Gloss-to-Text model loaded: "
        f"gloss_vocab={g_vocab.n_words}, text_vocab={t_vocab.n_words}"
    )
    return model, g_vocab, t_vocab


# ── SignBart loader ───────────────────────────────────────────────────────────

def load_signbart_model(checkpoint_path: str, vocab_path: str = None):
    """
    Load the SignBart ASL model from a rich checkpoint.

    Expects the checkpoint to be a dict with keys:
        model_state_dict : OrderedDict — model weights
        label_map        : dict        — gloss_string → class_index
        cfg              : dict        — architecture hyperparameters
        best_val_acc     : float       — best validation accuracy (informational)

    Returns
    -------
    (model, idx2gloss)
        model     : SignBart in eval mode, placed on DEVICE.
        idx2gloss : dict mapping class index → ASL gloss string.

    Returns (None, None) if the checkpoint file is not found, so callers
    can degrade gracefully without crashing the worker.
    """
    logger.info(f"Loading SignBart checkpoint: {checkpoint_path}")
    try:
        ckpt = torch.load(checkpoint_path, map_location=SIGNBART_DEVICE, weights_only=False)
    except FileNotFoundError:
        logger.error(
            f"SignBart checkpoint not found at {checkpoint_path}. "
            "Please download it first (see assets/README.md)."
        )
        return None, None

    # Check if the checkpoint is a rich checkpoint or raw state dict
    if isinstance(ckpt, dict) and "cfg" in ckpt:
        # Rich checkpoint format
        cfg       = ckpt["cfg"]
        label_map = ckpt["label_map"]
        state_dict = ckpt["model_state_dict"]
        idx2gloss = {v: k for k, v in label_map.items()}
    else:
        # Raw state dict format (like best_signbart_v2.pth / SIGNBART_ASL_MODEL.pth)
        logger.info("SignBart checkpoint is a raw state dict. Loading default WLASL-300 configuration...")
        
        # Default WLASL-300 hyperparameters matching the training notebook
        cfg = {
            "K": 83,
            "d_model": 128,
            "ff_dim": 512,
            "n_heads": 4,
            "num_enc": 2,
            "num_dec": 2,
            "num_classes": 300,
            "max_len": 128,
            "dropout": 0.1
        }
        state_dict = ckpt

        # Attempt to load vocab mapping from JSON
        # Look in the specified vocab_path first, then same directory as checkpoint, etc.
        vocab_paths = []
        if vocab_path:
            vocab_paths.append(vocab_path)
        vocab_paths.extend([
            os.path.join(os.path.dirname(checkpoint_path), "wlasl_300_vocab.json"),
            os.path.join(os.path.dirname(os.path.dirname(checkpoint_path)), "wlasl_300_vocab.json"),
            "/app/wlasl_300_vocab.json",
            os.path.join(os.path.dirname(os.path.abspath(__file__)), "wlasl_300_vocab.json")
        ])
        
        idx2gloss = None
        for path in vocab_paths:
            if os.path.exists(path):
                try:
                    with open(path, "r", encoding="utf-8") as f:
                        vocab_data = json.load(f)
                    # Convert keys to int (json keys are strings)
                    idx2gloss = {int(k): v for k, v in vocab_data["idx2gloss"].items()}
                    logger.info(f"Loaded ASL vocabulary mapping from {path}")
                    break
                except Exception as e:
                    logger.warning(f"Failed to read vocab from {path}: {e}")

        if idx2gloss is None:
            logger.error("Could not find or load wlasl_300_vocab.json to map indices to words!")
            return None, None

    model = SignBart(
        K=cfg.get("K", 83),
        d_model=cfg["d_model"],
        ff_dim=cfg["ff_dim"],
        n_heads=cfg["n_heads"],
        num_enc=cfg["num_enc"],
        num_dec=cfg["num_dec"],
        num_classes=cfg["num_classes"],
        max_len=cfg["max_len"],
        dropout=cfg["dropout"],
    )
    
    model.load_state_dict(state_dict)
    model.to(SIGNBART_DEVICE)
    model.eval()

    best_val_acc = ckpt.get("best_val_acc", None) if isinstance(ckpt, dict) else None
    logger.info(
        f"SignBart loaded: {len(idx2gloss)} ASL classes"
        + (f" | Best Val Acc: {best_val_acc * 100:.2f}%" if best_val_acc is not None else "")
        + f" | device={SIGNBART_DEVICE}"
    )
    return model, idx2gloss
