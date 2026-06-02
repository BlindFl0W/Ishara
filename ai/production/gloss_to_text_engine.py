import logging
import torch
import torch.nn as nn
import math

logger = logging.getLogger(__name__)

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"

# ── Vocabulary (reconstructed from saved checkpoint) ──
class Vocabulary:
    def __init__(self, name, word2index, index2word, n_words):
        self.name = name
        self.word2index = word2index
        self.index2word = index2word
        self.n_words = n_words

    def tokenize_encoder(self, sentence):
        return [self.word2index.get(word, self.word2index.get("<UNK>", 3)) for word in sentence.split()]

# ── Model Architecture (must match training) ──
class PositionalEncoding(nn.Module):
    def __init__(self, d_model: int, max_len: int = 150):
        super().__init__()
        pe = torch.zeros(max_len, d_model)
        position = torch.arange(0, max_len, dtype=torch.float).unsqueeze(1)
        div_term = torch.exp(torch.arange(0, d_model, 2).float() * (-math.log(10000.0) / d_model))
        pe[:, 0::2] = torch.sin(position * div_term)
        pe[:, 1::2] = torch.cos(position * div_term)
        self.register_buffer('pe', pe.unsqueeze(0))

    def forward(self, x):
        return x + self.pe[:, :x.size(1), :]

class GlossToTextTransformer(nn.Module):
    def __init__(self, gloss_vocab_size, text_vocab_size, d_model=256, nhead=2, num_layers=2):
        super().__init__()
        self.d_model = d_model
        self.gloss_emb = nn.Embedding(gloss_vocab_size, d_model)
        self.text_emb = nn.Embedding(text_vocab_size, d_model)
        self.pos_enc = PositionalEncoding(d_model)
        self.transformer = nn.Transformer(
            d_model=d_model, nhead=nhead,
            num_encoder_layers=num_layers, num_decoder_layers=num_layers,
            batch_first=True, dropout=0.1
        )
        self.generator = nn.Linear(d_model, text_vocab_size)

    def forward(self, src, tgt):
        src_mask = (src == 0)
        tgt_pad_mask = (tgt == 0)
        tgt_mask = self.transformer.generate_square_subsequent_mask(tgt.size(1)).to(src.device)
        src_emb = self.pos_enc(self.gloss_emb(src) * math.sqrt(self.d_model))
        tgt_emb = self.pos_enc(self.text_emb(tgt) * math.sqrt(self.d_model))
        output = self.transformer(src_emb, tgt_emb, tgt_mask=tgt_mask,
                                  src_key_padding_mask=src_mask,
                                  tgt_key_padding_mask=tgt_pad_mask)
        return self.generator(output)

# ── Loading ──
def load_gloss2text_model(checkpoint_path: str):
    """
    Load the GlossToTextTransformer and its vocabularies from a complete checkpoint.
    
    Returns (model, g_vocab, t_vocab).
    """
    logger.info(f"Loading gloss-to-text checkpoint: {checkpoint_path}")
    try:
        ckpt = torch.load(checkpoint_path, map_location=DEVICE, weights_only=False)
    except FileNotFoundError:
        logger.error(f"Gloss-to-text checkpoint not found at {checkpoint_path}. Please create and download it first!")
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
    model.to(DEVICE)
    model.eval()

    logger.info(f"Gloss-to-text model loaded: gloss_vocab={g_vocab.n_words}, text_vocab={t_vocab.n_words}")
    return model, g_vocab, t_vocab

# ── Inference ──
def translate_glosses(gloss_string: str, model, g_vocab, t_vocab, max_len=50) -> str:
    """
    Translate a space-separated gloss string into natural text.
    """
    if not gloss_string or not gloss_string.strip() or model is None:
        return gloss_string if gloss_string else ""

    model.eval()
    tokens = g_vocab.tokenize_encoder(gloss_string)
    src = torch.tensor(tokens).unsqueeze(0).to(DEVICE)
    
    sos_idx = t_vocab.word2index.get("<SOS>", 1)
    eos_idx = t_vocab.word2index.get("<EOS>", 2)
    
    trg = [sos_idx]

    for _ in range(max_len):
        trg_t = torch.tensor(trg).unsqueeze(0).to(DEVICE)
        with torch.no_grad():
            out = model(src, trg_t)
        pred = out.argmax(2)[:, -1].item()
        trg.append(pred)
        if pred == eos_idx:
            break

    # Filter out special tokens: <PAD>=0, <SOS>=1, <EOS>=2
    result = " ".join([t_vocab.index2word[i] for i in trg if i not in (0, 1, 2, 3)])
    return result
