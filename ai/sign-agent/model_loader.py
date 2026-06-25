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
"""

import logging

import torch

from conformer_model import SignLanguageConformer, DEVICE as CONFORMER_DEVICE
from gloss_to_text_model import GlossToTextTransformer, Vocabulary, DEVICE as G2T_DEVICE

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
