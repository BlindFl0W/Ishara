import math
import numpy as np
import torch
import torch.nn as nn

WLASL_K = 83
WLASL_MAX_FRAMES = 128
WLASL_NUM_CLASSES = 300

POSE_INDICES = [11, 12, 13, 14, 15, 16, 23, 24]  # 8 points
FACE_INDICES = [
    0, 13, 14, 17, 37, 39, 40, 61, 78, 80, 81, 82, 84, 87, 88, 91, 95,
    146, 178, 181, 185, 191, 267, 269, 270, 291, 308, 310, 311, 312, 314, 317, 318
]  # 33 points

# ── Preprocessing ─────────────────────────────────────────────────────────────

def advanced_part_normalize(kps: np.ndarray) -> np.ndarray:
    """
    Part-wise bounding-box normalization.
    Matches asl_signbart_v2.py's preprocess_keypoints() exactly.

    Input:  (T, 83, 2)  raw normalized coords
    Output: (T, 83, 2)  part-normalized coords
    """
    normed = kps.copy().astype(np.float32)
    parts = {
        "body":       (0,  41),   # 8 pose + 33 face
        "left_hand":  (41, 62),   # 21 LH points
        "right_hand": (62, 83),   # 21 RH points
    }
    for name, (s, e) in parts.items():
        part = kps[:, s:e, :]                       # (T, K_part, 2)
        flat = part.reshape(-1, 2)

        # Find bounding box of all valid (non-zero) points
        valid_mask = ~np.all(flat == 0, axis=1)
        valid = flat[valid_mask]

        if len(valid) == 0:
            continue  # entire part absent — leave as zeros

        MARGIN = 0.05
        xmin, ymin = valid[:, 0].min(), valid[:, 1].min()
        xmax, ymax = valid[:, 0].max(), valid[:, 1].max()
        w = xmax - xmin
        h = ymax - ymin
        xmin -= MARGIN * w;  xmax += MARGIN * w
        ymin -= MARGIN * h;  ymax += MARGIN * h
        bw = max(xmax - xmin, 1e-6)
        bh = max(ymax - ymin, 1e-6)

        pt_mask = ~np.all(part == 0, axis=2)        # (T, K_part)
        normed[:, s:e, 0][pt_mask] = (part[:, :, 0][pt_mask] - xmin) / bw
        normed[:, s:e, 1][pt_mask] = (part[:, :, 1][pt_mask] - ymin) / bh

    return normed

def preprocess_for_inference(raw_kps: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Takes raw keypoints of shape (T, 83, 2), applies normalization, pads/trims 
    to max_frames, and returns Ix, Iy, mask ready for inference.
    """
    kps = advanced_part_normalize(raw_kps)
    
    T = kps.shape[0]
    mask = np.zeros(WLASL_MAX_FRAMES, dtype=bool)

    if T >= WLASL_MAX_FRAMES:
        kps  = kps[:WLASL_MAX_FRAMES]
        mask[:WLASL_MAX_FRAMES] = True
    else:
        pad  = np.zeros((WLASL_MAX_FRAMES - T, WLASL_K, 2), dtype=np.float32)
        kps  = np.concatenate([kps, pad], axis=0)
        mask[:T] = True

    Ix = kps[:, :, 0]
    Iy = kps[:, :, 1]
    
    return Ix, Iy, mask


# ── Model Architecture ────────────────────────────────────────────────────────

class CoordProjection(nn.Module):
    def __init__(self, K: int, d_model: int):
        super().__init__()
        self.proj = nn.Linear(K, d_model)
        self.norm = nn.LayerNorm(d_model)

    def forward(self, x):
        return self.norm(self.proj(x))

class PositionalEncoding(nn.Module):
    def __init__(self, d_model: int, max_len: int = 512, dropout: float = 0.1):
        super().__init__()
        self.dropout = nn.Dropout(dropout)
        pe  = torch.zeros(max_len, d_model)
        pos = torch.arange(max_len).unsqueeze(1).float()
        div = torch.exp(torch.arange(0, d_model, 2).float() * (-math.log(10000.0) / d_model))
        pe[:, 0::2] = torch.sin(pos * div)
        pe[:, 1::2] = torch.cos(pos * div)
        self.register_buffer("pe", pe.unsqueeze(0))

    def forward(self, x):
        return self.dropout(x + self.pe[:, :x.size(1)])

class SignBart(nn.Module):
    def __init__(
        self,
        K           = 83,
        d_model     = 128,
        ff_dim      = 512,
        n_heads     = 4,
        num_enc     = 2,
        num_dec     = 2,
        num_classes = 300,
        max_len     = 128,
        dropout     = 0.1,
    ):
        super().__init__()
        self.proj_x = CoordProjection(K, d_model)
        self.proj_y = CoordProjection(K, d_model)
        self.pe_x = PositionalEncoding(d_model, max_len, dropout)
        self.pe_y = PositionalEncoding(d_model, max_len, dropout)

        enc_layer = nn.TransformerEncoderLayer(
            d_model=d_model, nhead=n_heads, dim_feedforward=ff_dim,
            dropout=dropout, batch_first=True, norm_first=True
        )
        self.encoder = nn.TransformerEncoder(enc_layer, num_layers=num_enc)

        dec_layer = nn.TransformerDecoderLayer(
            d_model=d_model, nhead=n_heads, dim_feedforward=ff_dim,
            dropout=dropout, batch_first=True, norm_first=True
        )
        self.decoder = nn.TransformerDecoder(dec_layer, num_layers=num_dec)

        self.norm       = nn.LayerNorm(d_model)
        self.classifier = nn.Linear(d_model, num_classes)

    def forward(self, Ix, Iy, mask=None):
        B, T, _ = Ix.shape
        pad_mask = ~mask if mask is not None else None

        x_emb = self.pe_x(self.proj_x(Ix))
        y_emb = self.pe_y(self.proj_y(Iy))

        enc_out = self.encoder(x_emb, src_key_padding_mask=pad_mask)

        # Decoder fully attends to encoder memory and target sequence
        dec_out = self.decoder(
            tgt=y_emb, memory=enc_out,
            tgt_key_padding_mask=pad_mask, memory_key_padding_mask=pad_mask,
        )

        dec_out = self.norm(dec_out)
        if mask is not None:
            m = mask.unsqueeze(-1).float()
            pooled = (dec_out * m).sum(1) / m.sum(1)
        else:
            pooled = dec_out.mean(1)

        return self.classifier(pooled)
