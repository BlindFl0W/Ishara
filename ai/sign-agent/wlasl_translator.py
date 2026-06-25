import json
import logging
import threading

import numpy as np
import torch
import torch.nn.functional as F

from config import Config
from translator import SignResult
from wlasl_model import (
    SignBart,
    preprocess_for_inference,
    WLASL_K,
    WLASL_MAX_FRAMES,
    WLASL_NUM_CLASSES,
)

logger = logging.getLogger("sign-agent.wlasl_translator")
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"

class WlaslTranslator:
    def __init__(self, config: Config):
        self._cfg = config
        self._lock = threading.Lock()
        
        self._blank_threshold = config.wlasl_blank_threshold
        self._blank_patience = config.wlasl_blank_patience
        self._emit_threshold = config.wlasl_emit_threshold
        
        self._model = None
        self._idx2word = None
        
        # Word Accumulator logic
        self._last_emitted_word: str | None = None
        self._blank_streak = 0

    def provision(self) -> tuple[str, str]:
        from provision import ensure_local
        
        repo = self._cfg.wlasl_model_repo
        rev = self._cfg.wlasl_model_revision
        folder = self._cfg.wlasl_model_folder
        
        model_path = ensure_local(repo, rev, folder, self._cfg.wlasl_model_file)
        vocab_path = ensure_local(repo, rev, folder, self._cfg.wlasl_vocab_file)
        return model_path, vocab_path

    def _ensure_model(self) -> None:
        if self._model is not None:
            return
            
        model_path, vocab_path = self.provision()
        
        # Load vocab
        with open(vocab_path, "r", encoding="utf-8") as f:
            raw_vocab = json.load(f)
            # handle both {"idx2gloss": {"0": "word"}} and {"0": "word"} formats
            if "idx2gloss" in raw_vocab:
                raw_vocab = raw_vocab["idx2gloss"]
            self._idx2word = {int(k): v for k, v in raw_vocab.items()}
            
        logger.info(f"WLASL vocab loaded with {len(self._idx2word)} classes")
        
        # Load model
        logger.info(f"Loading WLASL SignBart checkpoint: {model_path}")
        self._model = SignBart(
            K=WLASL_K,
            d_model=128,
            ff_dim=512,
            n_heads=4,
            num_enc=2,
            num_dec=2,
            num_classes=WLASL_NUM_CLASSES,
            max_len=WLASL_MAX_FRAMES,
            dropout=0.1
        )
        
        state_dict = torch.load(model_path, map_location=DEVICE, weights_only=True)
        self._model.load_state_dict(state_dict)
        self._model.to(DEVICE)
        self._model.eval()
        
        logger.info("WLASL SignBart model loaded and ready.")

    def translate(self, window: np.ndarray, is_segment: bool = False) -> SignResult:
        with self._lock:
            self._ensure_model()
            
            T, D = window.shape
            
            if D != WLASL_K * 2:
                logger.error(f"Expected frame width {WLASL_K*2}, got {D}. WLASL needs {WLASL_K} keypoints.")
                return SignResult(text="", is_final=False)
                
            raw_kps = window.reshape(T, WLASL_K, 2)
            
            # Preprocess
            Ix_np, Iy_np, mask_np = preprocess_for_inference(raw_kps)
            
            Ix = torch.from_numpy(Ix_np).unsqueeze(0).to(DEVICE)
            Iy = torch.from_numpy(Iy_np).unsqueeze(0).to(DEVICE)
            mask = torch.from_numpy(mask_np).unsqueeze(0).to(DEVICE)
            
            with torch.no_grad():
                if DEVICE == 'cpu':
                    logits = self._model(Ix, Iy, mask=mask)
                else:
                    with torch.amp.autocast(device_type=DEVICE):
                        logits = self._model(Ix, Iy, mask=mask)
                
                probs = F.softmax(logits, dim=-1)
                top_prob, top_idx = torch.max(probs, dim=-1)
                
                prob = top_prob.item()
                idx = top_idx.item()
                
            gloss = self._idx2word.get(idx, "<unk>")
            
            # 1. Blank/Silence detection to reset duplicate prevention
            if prob < self._blank_threshold:
                self._blank_streak += 1
                if self._blank_streak >= self._blank_patience:
                    self._last_emitted_word = None
                return SignResult(text="", is_final=False)
                
            self._blank_streak = 0
            
            # 2. Direct emission with consecutive duplicate prevention
            if prob >= self._emit_threshold:
                if gloss != self._last_emitted_word:
                    self._last_emitted_word = gloss
                    # Emit immediately as a final segment
                    return SignResult(text=gloss, is_final=True)
                    
            return SignResult(text="", is_final=False)

    def warmup(self) -> None:
        with self._lock:
            self._ensure_model()
            logger.info("WlaslTranslator warmed up")
