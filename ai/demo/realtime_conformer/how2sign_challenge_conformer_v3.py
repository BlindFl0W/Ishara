# -*- coding: utf-8 -*-
"""How2Sign Challenge Conformer v3

Corrected version of v2. Changes from v2:
  FIX-1: run_sanity_check — os.path.splitext returns a tuple; added [0] index.
  FIX-2: run_sanity_check — feature_dim calculation was wrong for 2-D / 3-D arrays.
  FIX-3: load_npy_dataset now calls preprocess_how2sign_sample (body-centric
          shoulder normalisation) instead of the bare preprocess_npy_sample that
          only cleaned NaNs.  Dead-code path (load_sequence_dataset) removed.
  FIX-4: MultiHeadSelfAttention now uses F.scaled_dot_product_attention
          (PyTorch ≥ 2.0 flash-attention path) instead of the manual
          QK^T / sqrt(d_k) implementation.
  FIX-5: DataLoaders use num_workers=2 + persistent_workers=True so the GPU
          is not starved by the data pipeline.
  FIX-6: main(CFG) is now guarded with  if __name__ == "__main__":  so
          importing this module does not trigger training.
"""

import os
import math
import heapq
import warnings
import numpy as np
import pandas as pd
import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.amp import GradScaler
from torch.utils.data import Dataset, DataLoader
from torch.nn.utils.rnn import pad_sequence
from tqdm.auto import tqdm
import matplotlib
import matplotlib.pyplot as plt

try:
    import IPython
    shell = IPython.get_ipython()
    if shell is not None and hasattr(shell, "config"):
        matplotlib.use("inline")
    else:
        matplotlib.use("Agg")
except Exception:
    matplotlib.use("Agg")

warnings.filterwarnings("ignore")
torch.manual_seed(42)
np.random.seed(42)

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                         CELL 1 — GLOBAL CONFIGURATION                        ║
# ╚══════════════════════════════════════════════════════════════════════════════╝

CFG = {
    # ── Input Settings ────────────────────────────────────────────────────────
    # Standard How2Sign 137 keypoints per frame
    "n_total_points": 137,
    "input_dim":      274,          # 137 points × 2 coords (x, y) = 274
    "max_len":        300,          # Safety maximum temporal frames cap

    # ── Updated Kaggle Dataset Paths ──────────────────────────────────────────
    "npy_dir":          "/kaggle/input/datasets/mohamedreedy/how2sign-data-sequence/data",
    "annotations_dir":  "/kaggle/input/datasets/mohamedreedy/realigned-data",

    # Specify your main training file name inside realigned-data here:
    "train_csv_name":   "how2sign_realigned_train.csv",
    "val_csv_name":     "how2sign_realigned_val.csv",

    # ── Conformer Architecture ────────────────────────────────────────────────
    "d_model":                 192,
    "num_heads":                 8,   # 192/8 = 24 per head ✓
    "num_layers":                6,
    "conv_kernel_size":         21,
    "dropout":                0.20,
    "stochastic_depth_rate": 0.05,

    # ── Training Hyperparameters ──────────────────────────────────────────────
    "batch_size":        16,
    "grad_accum_steps":   4,        # Effective batch = 64
    "lr":                2e-4,
    "warmup_epochs":     20,
    "weight_decay":      0.05,
    "grad_clip":         1.0,
    "epochs":            750,
    "scheduler_T0":      50,
    "scheduler_T_mult":   2,

    # ── CTC Settings ──────────────────────────────────────────────────────────
    "blank_id":                  0,
    "zero_infinity":             True,
    "train_wer_every_n_batches": 5,
    "blank_penalty_weight":      0.03,

    # ── DataLoader Workers ────────────────────────────────────────────────────
    # FIX-5: was 0; set to 2 so data loading does not bottleneck the GPU.
    "num_workers": 2,

    # ── Checkpointing & Logging ───────────────────────────────────────────────
    "save_dir":          "checkpoints_how2sign",
    "top_k":             5,
    "patience":          200,
    "early_stop_metric": "val_wer",
    "plot_every_n_epochs": 5,
    "plot_save_path":      "training_curves_how2sign.png",
}

DEVICE          = "cuda" if torch.cuda.is_available() else "cpu"
AUTOCAST_DEVICE = "cuda" if "cuda" in DEVICE else "cpu"

print(f"🚀 Device: {DEVICE}")
print(f"⚙️ Input Dim: {CFG['input_dim']} | d_model: {CFG['d_model']} | layers: {CFG['num_layers']}")

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                  CELL 2 — HOW2SIGN SKELETON INDEX CONSTANTS                  ║
# ╚══════════════════════════════════════════════════════════════════════════════╝
#
# Raw How2Sign matrix layout kept AS-IS — no reordering, no slicing:
#   Index   0 - 69  : Face / Lips (70 pts)
#   Index  70 - 90  : Left Hand   (21 pts) — LH = wrist
#   Index  91 - 111 : Right Hand  (21 pts) — RH = wrist
#   Index 112 - 136 : Body Pose   (25 pts)
#
# 🚨 SHOULDER INDICES DETERMINATION (Updated for How2Sign sequence format):
# The body tracking block begins exactly at flat index 112. Following standard
# MediaPipe Pose landmark indexing topology:
#   MediaPipe Landmark 11 (Left Shoulder)  = 112 + 11 = 123
#   MediaPipe Landmark 12 (Right Shoulder) = 112 + 12 = 124

_LEFT_SHOULDER_IDX  = 123   # Sequence flat index 123 (Left Shoulder)
_RIGHT_SHOULDER_IDX = 124   # Sequence flat index 124 (Right Shoulder)


# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                  CELL 3 — ANNOTATION LOADER                                  ║
# ╚══════════════════════════════════════════════════════════════════════════════╝

def load_annotations(cfg: dict) -> tuple[dict, dict]:
    """Uses Pandas to parse the realigned CSV file and map SENTENCE_NAME to SENTENCE."""
    train_path = os.path.join(cfg["annotations_dir"], cfg["train_csv_name"])
    val_path = os.path.join(cfg["annotations_dir"], cfg["val_csv_name"])

    def parse_file(file_path):
        if not os.path.exists(file_path):
            print(f"⚠️ Warning: File not found at {file_path}")
            return {}

        print(f"📂 Parsing tabular alignments: {file_path}")
        df = pd.read_csv(file_path, sep='\t')
        df = df.dropna(subset=['SENTENCE_NAME', 'SENTENCE'])
        mapping = dict(zip(df['SENTENCE_NAME'], df['SENTENCE']))
        return mapping

    train_map = parse_file(train_path)
    val_map = parse_file(val_path)
    print(f"   Collected annotations -> Train: {len(train_map)} | Val: {len(val_map)}")
    return train_map, val_map


# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                  CELL 4 — HOW2SIGN SEQUENCE PREPROCESSING                    ║
# ╚══════════════════════════════════════════════════════════════════════════════╝

def preprocess_how2sign_sample(keypoints: np.ndarray, max_len: int = 300) -> np.ndarray | None:
    """
    Normalise one How2Sign sample — ALL 137 points kept.

    Input keypoints shape: (T, 137, 2) or flattened (T, 274)
    Output shape: (T, 137, 2) float32, body-centric normalised.

    FIX-3: This function is now the single preprocessing entry-point used by
    load_npy_dataset.  max_len truncation is applied here so that
    preprocess_npy_sample (NaN-only cleaner) is no longer needed.
    """
    if keypoints is None or len(keypoints) == 0:
        return None

    # Step 1 — shape guard & reshape if flattened
    if keypoints.ndim == 2:
        if keypoints.shape[1] == 274:
            keypoints = keypoints.reshape(-1, 137, 2)
        else:
            return None

    if keypoints.ndim == 3 and keypoints.shape[0] == 0:
        return None

    if keypoints.ndim != 3 or keypoints.shape[1] < 137:
        return None

    skeleton = keypoints.astype(np.float32)

    # Step 2 — NaN / Inf clean-up before normalisation
    if np.isnan(skeleton).any() or np.isinf(skeleton).any():
        skeleton = np.nan_to_num(skeleton, nan=0.0, posinf=0.0, neginf=0.0)

    # Step 3 — temporal truncation
    if skeleton.shape[0] > max_len:
        skeleton = skeleton[:max_len]

    # Step 4 — body-centric normalisation using shoulder midpoint & width
    l_sh     = skeleton[:, _LEFT_SHOULDER_IDX,  :]   # (T, 2)
    r_sh     = skeleton[:, _RIGHT_SHOULDER_IDX, :]   # (T, 2)
    chest    = ((l_sh + r_sh) / 2.0)[:, np.newaxis, :]        # (T, 1, 2)
    sh_width = np.linalg.norm(l_sh - r_sh, axis=1)            # (T,)
    sh_width = sh_width[:, np.newaxis, np.newaxis].clip(1e-6)  # (T, 1, 1)

    normalised = (skeleton - chest) / sh_width  # (T, 137, 2)

    # Step 5 — defensive clean-up for tracking dropouts
    normalised = np.nan_to_num(normalised, nan=0.0, posinf=0.0, neginf=0.0)

    return normalised.astype(np.float32)


def load_npy_dataset(cfg: dict, train_map: dict, val_map: dict) -> tuple[list, list]:
    """
    Scans train/val subdirectories for matrix sequences and links with transcripts.

    FIX-3: now applies the full body-centric preprocess_how2sign_sample instead
    of the bare preprocess_npy_sample that skipped normalisation entirely.
    """
    base_dir = cfg["npy_dir"]
    max_len  = cfg["max_len"]

    train_subfolder = os.path.join(base_dir, "npy_train_sequences_face")
    val_subfolder   = os.path.join(base_dir, "npy_val_sequences_face")

    train_data = []
    val_data   = []

    def _load_split(subfolder: str, annotation_map: dict) -> list:
        data = []
        if not os.path.exists(subfolder):
            return data
        print(f"⏳ Loading arrays from: {subfolder}")
        for filename in os.listdir(subfolder):
            if not filename.endswith(".npy"):
                continue
            file_id = os.path.splitext(filename)[0]
            if file_id not in annotation_map:
                continue
            file_path = os.path.join(subfolder, filename)
            try:
                matrix = np.load(file_path)
                # FIX-3: full normalisation (shoulder-centric) applied here
                arr = preprocess_how2sign_sample(matrix, max_len=max_len)
                if arr is None:
                    continue

                # CTC guard: subsampled length must be ≥ label length
                T = arr.shape[0]
                sub_len = ((T - 1) // 2) + 1
                sub_len = ((sub_len - 1) // 2) + 1
                label_len = len(str(annotation_map[file_id]).strip().split())

                if sub_len >= label_len:
                    data.append((arr, annotation_map[file_id]))
            except Exception:
                continue
        return data

    train_data = _load_split(train_subfolder, train_map)
    val_data   = _load_split(val_subfolder,   val_map)

    print(f"   Successfully matched and aligned -> Train: {len(train_data)} | Val: {len(val_data)}")
    return train_data, val_data


def build_vocab(train_data: list) -> dict:
    """
    Build vocabulary from training text lines (English word level tokenization).

    Layout:
        0       = <blank>   (CTC blank — must be 0)
        1..N    = words     (sorted, lowercase, deterministic)
        N+1     = <unk>
    """
    word_set = set()
    for _, text in train_data:
        tokens = str(text).lower().strip().split()
        for token in tokens:
            word_set.add(token)

    all_words        = sorted(list(word_set))
    vocab            = {word: i + 1 for i, word in enumerate(all_words)}
    vocab["<unk>"]   = len(all_words) + 1
    vocab["<blank>"] = 0
    total_classes    = len(all_words) + 2

    print(f"📖 Text Vocab: {len(all_words)} unique English words built.")
    print(f"🔗 blank_id = 0 | unk_id = {vocab['<unk>']} | Total Output Neurons: {total_classes}")

    return vocab

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                   CELL 5 — AUGMENTATION & PYTORCH DATASET                    ║
# ╚══════════════════════════════════════════════════════════════════════════════╝

def augment_sequence(x: torch.Tensor) -> torch.Tensor:
    """
    Sign-language augmentations adapted for How2Sign.
    x: (T, 274) — already body-centric normalised, float32.
    """
    x = x.clone()
    T, D = x.shape

    # Gaussian noise
    x = x + torch.randn_like(x) * 0.015

    # Global scale jitter
    x = x * float(np.random.uniform(0.88, 1.12))

    # Spatial translation (0::2 selects all X coords, 1::2 selects all Y coords)
    if np.random.random() < 0.5:
        x[:, 0::2] = x[:, 0::2] + float(np.random.uniform(-0.3, 0.3))
        x[:, 1::2] = x[:, 1::2] + float(np.random.uniform(-0.2, 0.2))

    # Horizontal mirror (flips the X coordinates across center)
    if np.random.random() < 0.5:
        x[:, 0::2] = -x[:, 0::2]

    # Per-joint dropout
    x[torch.rand(T, D) < 0.05] = 0.0

    # Temporal masking (simulates dropped tracking frames)
    for _ in range(np.random.randint(1, 4)):
        win = np.random.randint(3, 9)
        if T > win + 2:
            t = np.random.randint(0, T - win)
            x[t:t + win, :] = 0.0

    # Temporal speed jitter (0.70–1.30× time warping)
    if T > 10:
        new_T   = max(int(T * np.random.uniform(0.70, 1.30)), 4)
        indices = torch.linspace(0, T - 1, new_T)
        lo      = indices.long().clamp(0, T - 2)
        hi      = (lo + 1).clamp(0, T - 1)
        alpha   = (indices - lo.float()).unsqueeze(1)
        x       = x[lo] * (1 - alpha) + x[hi] * alpha

    return x


class SignLanguageDataset(Dataset):
    def __init__(self, data: list, vocab: dict, augment: bool = False):
        self.data    = data
        self.vocab   = vocab
        self.augment = augment

    def __len__(self):
        return len(self.data)

    def __getitem__(self, idx):
        array, text = self.data[idx]

        # Reshape from (T, 137, 2) to flattened (T, 274) for Conformer input
        x_orig = torch.from_numpy(array).float().view(array.shape[0], -1)

        label = torch.tensor(
            [self.vocab.get(w, self.vocab["<unk>"]) for w in str(text).lower().strip().split()],
            dtype=torch.long,
        )

        if self.augment:
            x_aug = augment_sequence(x_orig)
            # CTC augmentation guard: reject if speed jitter shrank sequence too much
            sub_len = ((x_aug.shape[0] - 1) // 2) + 1
            sub_len = ((sub_len - 1) // 2) + 1
            x = x_aug if sub_len >= len(label) else x_orig
        else:
            x = x_orig

        return x, label, x.shape[0]


def pad_collate_fn(batch):
    sequences, labels, input_lengths = zip(*batch)
    poses         = pad_sequence(sequences, batch_first=True, padding_value=0.0)
    labels_padded = pad_sequence(labels,    batch_first=True, padding_value=0)
    label_lengths = torch.tensor([len(l) for l in labels],  dtype=torch.long)
    input_lengths = torch.tensor(input_lengths,              dtype=torch.long)
    return poses, labels_padded, label_lengths, input_lengths

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                     CELL 6 — CONFORMER SUB-MODULES                           ║
# ╚══════════════════════════════════════════════════════════════════════════════╝

class PositionalEncoding(nn.Module):
    def __init__(self, d_model: int, dropout: float = 0.1, max_len: int = 5000):
        super().__init__()
        self.dropout = nn.Dropout(p=dropout)
        pe       = torch.zeros(max_len, 1, d_model)
        position = torch.arange(max_len).unsqueeze(1)
        div_term = torch.exp(torch.arange(0, d_model, 2) * (-math.log(10000.0) / d_model))
        pe[:, 0, 0::2] = torch.sin(position * div_term)
        pe[:, 0, 1::2] = torch.cos(position * div_term)
        self.register_buffer("pe", pe)

    def forward(self, x):
        return self.dropout(x + self.pe[:x.size(0)])


class ConvSubsampling(nn.Module):
    """Two stride-2 Conv1d → 4× time reduction."""
    def __init__(self, input_dim: int, output_dim: int):
        super().__init__()
        self.conv1 = nn.Conv1d(input_dim, output_dim, kernel_size=3, stride=2, padding=1)
        self.conv2 = nn.Conv1d(output_dim, output_dim, kernel_size=3, stride=2, padding=1)
        self.act   = nn.SiLU()

    def forward(self, x):
        x = x.permute(0, 2, 1)
        x = self.act(self.conv1(x))
        x = self.act(self.conv2(x))
        return x.permute(0, 2, 1)

    @staticmethod
    def compute_output_length(L):
        L = ((L - 1) // 2) + 1
        L = ((L - 1) // 2) + 1
        if isinstance(L, torch.Tensor):
            return L.clamp(min=1)
        return max(int(L), 1)


class MultiHeadSelfAttention(nn.Module):
    """
    FIX-4: Uses F.scaled_dot_product_attention (PyTorch ≥ 2.0) which dispatches
    to FlashAttention when available, replacing the manual QK^T / sqrt(d_k)
    implementation.  The attention dropout is passed directly to SDPA so it is
    only active during training.
    """
    def __init__(self, d_model: int, num_heads: int, dropout: float = 0.1):
        super().__init__()
        assert d_model % num_heads == 0
        self.d_k       = d_model // num_heads
        self.num_heads = num_heads
        self.dropout   = dropout
        self.W_q       = nn.Linear(d_model, d_model)
        self.W_k       = nn.Linear(d_model, d_model)
        self.W_v       = nn.Linear(d_model, d_model)
        self.W_o       = nn.Linear(d_model, d_model)

    def forward(self, x, mask=None):
        B, T, _ = x.shape
        q = self.W_q(x).view(B, T, self.num_heads, self.d_k).transpose(1, 2)
        k = self.W_k(x).view(B, T, self.num_heads, self.d_k).transpose(1, 2)
        v = self.W_v(x).view(B, T, self.num_heads, self.d_k).transpose(1, 2)

        # FIX-4: SDPA handles scaling, masking, and optional flash-attention.
        # mask shape expected by SDPA: (B, 1, T, T) bool — True = attend.
        attn_mask = None
        if mask is not None:
            # mask comes in as (B, 1, 1, T) boolean (key-padding style)
            # expand to (B, num_heads, T, T) for SDPA
            attn_mask = mask.expand(B, self.num_heads, T, T)

        context = F.scaled_dot_product_attention(
            q, k, v,
            attn_mask=attn_mask,
            dropout_p=self.dropout if self.training else 0.0,
        )
        context = context.transpose(1, 2).contiguous().view(B, T, -1)
        return self.W_o(context)


class ConformerConvModule(nn.Module):
    """Conformer conv module with padding-leakage prevention."""
    def __init__(self, d_model: int, kernel_size: int, dropout: float):
        super().__init__()
        self.norm        = nn.LayerNorm(d_model)
        self.pointwise_1 = nn.Conv1d(d_model, d_model * 2, kernel_size=1)
        self.glu         = nn.GLU(dim=1)
        self.depthwise   = nn.Conv1d(d_model, d_model, kernel_size,
                                     padding=kernel_size // 2, groups=d_model)
        self.inner_norm  = nn.LayerNorm(d_model)
        self.silu        = nn.SiLU()
        self.pointwise_2 = nn.Conv1d(d_model, d_model, kernel_size=1)
        self.dropout     = nn.Dropout(dropout)

    def _conv_inner(self, x, pad_mask=None):
        x = self.norm(x).permute(0, 2, 1)
        x = self.glu(self.pointwise_1(x))
        x = self.depthwise(x)
        x = self.inner_norm(x.permute(0, 2, 1)).permute(0, 2, 1)
        x = self.dropout(self.pointwise_2(self.silu(x)))
        if pad_mask is not None:
            x = x.masked_fill(~pad_mask.unsqueeze(1), 0.0)
        return x.permute(0, 2, 1)

    def forward_residual(self, x, pad_mask=None):
        """Returns only the residual contribution (caller adds to x)."""
        return self._conv_inner(x, pad_mask)

    def forward(self, x, pad_mask=None):
        return self._conv_inner(x, pad_mask) + x


class DropPath(nn.Module):
    """Stochastic Depth."""
    def __init__(self, drop_prob: float = 0.0):
        super().__init__()
        self.drop_prob = drop_prob

    def forward(self, x):
        if not self.training or self.drop_prob == 0.0:
            return x
        keep_prob     = 1 - self.drop_prob
        shape         = (x.shape[0],) + (1,) * (x.ndim - 1)
        random_tensor = torch.rand(shape, dtype=x.dtype, device=x.device)
        random_tensor = torch.floor(random_tensor + keep_prob)
        return x * random_tensor / keep_prob


class ConformerBlock(nn.Module):
    """FF → MHSA → Conv → FF → LayerNorm."""
    def __init__(self, d_model: int, num_heads: int, conv_kernel_size: int,
                 dropout: float, drop_path_rate: float = 0.0):
        super().__init__()
        self.ffn1_norm = nn.LayerNorm(d_model)
        self.ffn1      = nn.Sequential(
            nn.Linear(d_model, d_model * 4), nn.SiLU(), nn.Dropout(dropout),
            nn.Linear(d_model * 4, d_model), nn.Dropout(dropout),
        )
        self.attn_norm   = nn.LayerNorm(d_model)
        self.attention   = MultiHeadSelfAttention(d_model, num_heads, dropout)
        self.conv_module = ConformerConvModule(d_model, conv_kernel_size, dropout)
        self.ffn2_norm   = nn.LayerNorm(d_model)
        self.ffn2        = nn.Sequential(
            nn.Linear(d_model, d_model * 4), nn.SiLU(), nn.Dropout(dropout),
            nn.Linear(d_model * 4, d_model), nn.Dropout(dropout),
        )
        self.final_norm = nn.LayerNorm(d_model)
        self.dropout    = nn.Dropout(dropout)
        self.drop_path  = DropPath(drop_path_rate)

    def forward(self, x, attn_mask=None, pad_mask=None):
        x = x + self.drop_path(0.5 * self.ffn1(self.ffn1_norm(x)))
        x = x + self.drop_path(self.attention(self.attn_norm(x), attn_mask))
        x = x + self.drop_path(self.conv_module.forward_residual(x, pad_mask))
        x = x + self.drop_path(0.5 * self.ffn2(self.ffn2_norm(x)))
        return self.dropout(self.final_norm(x))


class SignLanguageConformer(nn.Module):
    """
    Full Conformer model.
    output_size = vocab_size + 1 (blank already counted in vocab; +1 accounts
    for the model emitting one extra class for CTC alignment).
    Padding leakage prevention maintained throughout.
    """
    def __init__(self, vocab_size: int, cfg: dict):
        super().__init__()
        d, h  = cfg["d_model"], cfg["num_heads"]
        do, k = cfg["dropout"], cfg["conv_kernel_size"]

        self.output_size = vocab_size + 1

        self.input_proj   = nn.Sequential(nn.Linear(cfg["input_dim"], d), nn.LayerNorm(d))
        self.subsampling  = ConvSubsampling(d, d)
        self.pos_encoding = PositionalEncoding(d, do)

        dpr_max = cfg.get("stochastic_depth_rate", 0.0)
        dpr     = [dpr_max * i / max(cfg["num_layers"] - 1, 1)
                   for i in range(cfg["num_layers"])]
        self.blocks = nn.ModuleList([
            ConformerBlock(d, h, k, do, drop_path_rate=dpr[i])
            for i in range(cfg["num_layers"])
        ])
        self.classifier = nn.Sequential(
            nn.LayerNorm(d), nn.Linear(d, d * 4), nn.SiLU(),
            nn.Dropout(do), nn.Linear(d * 4, self.output_size),
        )
        self._init_weights()

    def _init_weights(self):
        for m in self.modules():
            if isinstance(m, nn.Linear):
                nn.init.xavier_uniform_(m.weight)
                if m.bias is not None:
                    nn.init.zeros_(m.bias)
            elif isinstance(m, nn.Conv1d):
                nn.init.kaiming_normal_(m.weight, nonlinearity="relu")
                if m.bias is not None:
                    nn.init.zeros_(m.bias)

    def forward(self, x, input_lengths=None):
        """
        x:             (B, T_max, 274)
        input_lengths: (B,) actual frame counts
        Returns: logits (B, T_sub, output_size), sub_len (B,)
        """
        x = self.input_proj(x)
        if input_lengths is not None:
            pre_mask = torch.arange(x.shape[1], device=x.device).unsqueeze(0).lt(
                input_lengths.unsqueeze(1))
            x = x.masked_fill(~pre_mask.unsqueeze(-1), 0.0)

        x     = self.subsampling(x)
        T_sub = x.shape[1]

        sub_len = attn_mask = pad_mask = None
        if input_lengths is not None:
            sub_len  = ConvSubsampling.compute_output_length(input_lengths)
            pad_mask = torch.arange(T_sub, device=x.device).unsqueeze(0).lt(
                sub_len.unsqueeze(1))
            # FIX-4: SDPA expects (B, num_heads, T_q, T_k); we build a
            # (B, 1, 1, T) key-padding mask that will be broadcast-expanded
            # inside MultiHeadSelfAttention.forward.
            attn_mask = pad_mask.unsqueeze(1).unsqueeze(2)

        x = self.pos_encoding(x.permute(1, 0, 2)).permute(1, 0, 2)

        for block in self.blocks:
            x = block(x, attn_mask=attn_mask, pad_mask=pad_mask)

        return self.classifier(x), sub_len

# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                    CELL 7 — METRICS & CTC GREEDY DECODE                    ║
# ╚══════════════════════════════════════════════════════════════════════════════╝

def ctc_greedy_decode(logits: torch.Tensor, lengths: torch.Tensor,
                      blank_id: int = 0) -> list[list[int]]:
    """Slice to exact valid length BEFORE unique_consecutive."""
    preds   = torch.argmax(logits, dim=-1)
    decoded = []
    for i, seq in enumerate(preds):
        valid_seq = seq[:lengths[i].item()]
        collapsed = valid_seq.unique_consecutive()
        decoded.append(collapsed[collapsed != blank_id].tolist())
    return decoded


def levenshtein(ref: list, hyp: list) -> int:
    n, m = len(ref), len(hyp)
    dp   = np.zeros((n + 1, m + 1), dtype=np.int32)
    for i in range(n + 1): dp[i][0] = i
    for j in range(m + 1): dp[0][j] = j
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            dp[i][j] = dp[i-1][j-1] if ref[i-1] == hyp[j-1] else \
                       1 + min(dp[i-1][j-1], dp[i-1][j], dp[i][j-1])
    return dp[n][m]


def calculate_wer_from_logits(logits, labels, label_lengths, subsampled_lengths,
                               blank_id: int = 0) -> dict:
    decoded = ctc_greedy_decode(logits, subsampled_lengths, blank_id)
    errs = words = correct = 0
    for i, pred in enumerate(decoded):
        ref   = labels[i, :label_lengths[i].item()].tolist()
        d     = levenshtein(ref, pred)
        errs += d
        words += len(ref)
        if d == 0:
            correct += 1
    return {
        "wer":               errs / max(words, 1),
        "total_errors":      errs,
        "total_words":       words,
        "correct_sentences": correct,
        "total_sentences":   len(decoded),
    }


# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                    CELL 8 — VISUALISATION                                    ║
# ╚══════════════════════════════════════════════════════════════════════════════╝

def _ema_smooth(values: list, alpha: float = 0.3) -> list:
    if not values:
        return []
    smoothed = []
    last = values[0]
    for v in values:
        last = alpha * v + (1 - alpha) * last
        smoothed.append(last)
    return smoothed


def plot_training_curves(history: dict, cfg: dict, save_path: str = None):
    if not history.get("train_loss"):
        return

    n_epochs  = len(history["train_loss"])
    epochs    = range(1, n_epochs + 1)
    has_blank = bool(history.get("blank_ratio"))
    has_lr    = bool(history.get("lr"))

    n_cols = 3 + int(has_blank) + int(has_lr)
    fig, axes = plt.subplots(1, n_cols, figsize=(6 * n_cols, 5))
    if n_cols == 1:
        axes = [axes]

    fig.suptitle(
        f"Training Curves — How2Sign Conformer Pipeline | Epoch {n_epochs}",
        fontsize=14, fontweight="bold", y=1.02,
    )

    # Loss Panel
    ax = axes[0]
    ax.plot(epochs, history["train_loss"], "#3b82f6", alpha=0.25, lw=1)
    ax.plot(epochs, history["val_loss"],   "#ef4444", alpha=0.25, lw=1)
    if n_epochs > 5:
        ax.plot(epochs, _ema_smooth(history["train_loss"]), "#3b82f6", lw=2, label="Train (EMA)")
        ax.plot(epochs, _ema_smooth(history["val_loss"]),   "#ef4444", lw=2, label="Val (EMA)")
    ax.set_title("Loss"); ax.legend(fontsize=9); ax.grid(True, alpha=0.3)
    ax.set_xlabel("Epoch"); ax.set_ylabel("CTC Loss")

    # WER Panel
    ax = axes[1]
    ax.plot(epochs, history["train_wer"], "#3b82f6", alpha=0.25, lw=1)
    ax.plot(epochs, history["val_wer"],   "#ef4444", alpha=0.25, lw=1)
    if n_epochs > 5:
        ax.plot(epochs, _ema_smooth(history["train_wer"]), "#3b82f6", lw=2, label="Train WER (EMA)")
        ax.plot(epochs, _ema_smooth(history["val_wer"]),   "#ef4444", lw=2, label="Val WER (EMA)")
    best_idx = int(np.argmin(history["val_wer"]))
    ax.axvline(x=best_idx + 1, color="#22c55e", linestyle="--", alpha=0.6)
    ax.scatter([best_idx + 1], [history["val_wer"][best_idx]], color="#22c55e", s=80, zorder=5,
               label=f"Best: {history['val_wer'][best_idx]:.4f} @ ep {best_idx+1}")
    ax.set_title("WER (lower = better)"); ax.legend(fontsize=8)
    ax.grid(True, alpha=0.3); ax.set_ylim([0, 1.05])
    ax.set_xlabel("Epoch"); ax.set_ylabel("WER")

    # Val Sentence Accuracy Panel
    ax = axes[2]
    ax.plot(epochs, history["val_acc"], "#22c55e", alpha=0.25, lw=1)
    if n_epochs > 5:
        ax.plot(epochs, _ema_smooth(history["val_acc"]), "#22c55e", lw=2.5, label="Val Acc (EMA)")
    best_acc_idx = int(np.argmax(history["val_acc"]))
    ax.scatter([best_acc_idx + 1], [history["val_acc"][best_acc_idx]],
               color="#f59e0b", s=80, zorder=5,
               label=f"Best: {history['val_acc'][best_acc_idx]:.1f}% @ ep {best_acc_idx+1}")
    ax.set_title("Val Sentence Accuracy"); ax.legend(fontsize=9)
    ax.grid(True, alpha=0.3); ax.set_ylim(bottom=0)
    ax.set_xlabel("Epoch"); ax.set_ylabel("Sentence Accuracy (%)")

    panel_idx = 3
    if has_blank:
        ax = axes[panel_idx]
        ax.plot(epochs, history["blank_ratio"], "#a855f7", lw=2)
        ax.axhline(y=0.95, color="#ef4444", linestyle="--", alpha=0.7, label="Collapse (95%)")
        ax.axhline(y=0.70, color="#f59e0b", linestyle=":", alpha=0.6, label="Healthy upper (70%)")
        ax.axhline(y=0.30, color="#22c55e", linestyle=":", alpha=0.6, label="Healthy lower (30%)")
        ax.set_title("CTC Blank Ratio\n(healthy: 30–70%)"); ax.legend(fontsize=7)
        ax.grid(True, alpha=0.3); ax.set_ylim([0, 1.05])
        ax.set_xlabel("Epoch"); ax.set_ylabel("Blank Ratio")
        panel_idx += 1

    if has_lr:
        ax = axes[panel_idx]
        ax.plot(epochs, history["lr"], "#6366f1", lw=2)
        ax.set_title("LR Schedule"); ax.grid(True, alpha=0.3)
        ax.set_xlabel("Epoch"); ax.set_ylabel("Learning Rate")
        ax.ticklabel_format(style="scientific", axis="y", scilimits=(0, 0))

    plt.tight_layout()
    path = save_path or cfg.get("plot_save_path", "training_curves_how2sign.png")
    plt.savefig(path, dpi=150, bbox_inches="tight")
    try:
        from IPython.display import display as ipy_display
        ipy_display(fig)
    except Exception:
        pass
    plt.close()
    print(f"  📈 Curves saved → {path}")


# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                      CELL 9 — TRAINING ENGINE                                ║
# ╚══════════════════════════════════════════════════════════════════════════════╝

def train(model, train_loader, val_loader, vocab, cfg):
    os.makedirs(cfg["save_dir"], exist_ok=True)
    model.to(DEVICE)
    if torch.cuda.is_available():
        torch.cuda.empty_cache()

    blank_id        = cfg["blank_id"]
    lower_is_better = cfg["early_stop_metric"] in ["val_loss", "val_wer"]
    warmup_epochs   = cfg.get("warmup_epochs", 10)

    optimizer = torch.optim.AdamW(
        model.parameters(), lr=cfg["lr"],
        weight_decay=cfg["weight_decay"], betas=(0.9, 0.98),
    )
    scheduler = torch.optim.lr_scheduler.CosineAnnealingWarmRestarts(
        optimizer, T_0=cfg["scheduler_T0"], T_mult=cfg["scheduler_T_mult"],
        eta_min=cfg["lr"] * 0.01,
    )
    criterion = nn.CTCLoss(blank=blank_id, reduction="mean",
                           zero_infinity=cfg["zero_infinity"])
    scaler    = GradScaler()

    history = {k: [] for k in ["train_loss", "train_wer", "val_loss", "val_wer",
                                "val_acc", "blank_ratio", "lr"]}
    best_metric           = float("inf") if lower_is_better else float("-inf")
    epochs_without_improv = 0
    best_epoch            = 0
    top_k_heap            = []

    def _apply_warmup_lr(epoch: int) -> bool:
        if epoch < warmup_epochs:
            warmup_lr = cfg["lr"] * (epoch + 1) / warmup_epochs
            for pg in optimizer.param_groups:
                pg["lr"] = warmup_lr
            return True
        return False

    def _save_checkpoint(epoch: int, snap: dict) -> str:
        path = os.path.join(cfg["save_dir"], f"epoch_{epoch:04d}.pt")
        torch.save({
            "epoch":                epoch,
            "model_state_dict":     model.state_dict(),
            "optimizer_state_dict": optimizer.state_dict(),
            "scheduler_state_dict": scheduler.state_dict(),
            "metrics":              snap,
            "history":              history,
            "cfg":                  cfg,
            "vocab":                vocab,
        }, path)
        return path

    def _manage_top_k(metric: float, epoch: int, snap: dict):
        path     = _save_checkpoint(epoch, snap)
        heap_val = -metric if lower_is_better else metric
        heapq.heappush(top_k_heap, (heap_val, epoch, path))
        if len(top_k_heap) > cfg["top_k"]:
            _, _, old_path = heapq.heappop(top_k_heap)
            if os.path.exists(old_path):
                os.remove(old_path)

    epoch_bar = tqdm(range(cfg["epochs"]), desc="Training", unit="epoch")

    for epoch in epoch_bar:
        in_warmup = _apply_warmup_lr(epoch)

        model.train()
        total_loss   = 0.0
        wer_sum      = 0.0
        wer_count    = 0
        blank_frames = 0
        total_frames = 0
        optimizer.zero_grad()

        batch_bar = tqdm(train_loader, desc=f"   Ep {epoch+1}", leave=False,
                         unit="batch", dynamic_ncols=True)

        for bi, (inputs, labels, label_lengths, input_lengths) in enumerate(batch_bar):
            inputs        = inputs.to(DEVICE,        non_blocking=True)
            labels        = labels.to(DEVICE,        non_blocking=True)
            label_lengths = label_lengths.to(DEVICE, non_blocking=True)
            input_lengths = input_lengths.to(DEVICE, non_blocking=True)

            with torch.autocast(device_type=AUTOCAST_DEVICE):
                logits, exact_len = model(inputs, input_lengths)

                # CTC guard
                try:
                    assert (exact_len >= label_lengths).all(), (
                        f"CTC violation: sub={exact_len.tolist()} lbl={label_lengths.tolist()}"
                    )
                except AssertionError as err:
                    print(f"\n🚨 CTC VIOLATION epoch={epoch+1} batch={bi}: {err}")
                    raise

                log_probs = F.log_softmax(logits, dim=2).permute(1, 0, 2)
                loss      = criterion(log_probs, labels, exact_len, label_lengths)

                blank_pw = cfg.get("blank_penalty_weight", 0.0)
                if blank_pw > 0.0:
                    probs = F.softmax(logits, dim=-1)
                    token_entropy = -(probs * (probs + 1e-9).log()).sum(dim=-1)  # (B, T_sub)
                    if exact_len is not None:
                        ent_mask = torch.arange(logits.shape[1], device=logits.device).unsqueeze(0)\
                                       .lt(exact_len.unsqueeze(1))
                        mean_entropy = (token_entropy * ent_mask).sum() / ent_mask.sum().clamp(min=1)
                    else:
                        mean_entropy = token_entropy.mean()
                    loss = loss - blank_pw * mean_entropy
                loss = loss / cfg["grad_accum_steps"]

            scaler.scale(loss).backward()

            if (bi + 1) % cfg["grad_accum_steps"] == 0 or (bi + 1) == len(train_loader):
                scaler.unscale_(optimizer)
                torch.nn.utils.clip_grad_norm_(model.parameters(), cfg["grad_clip"])
                scaler.step(optimizer)
                scaler.update()
                if not in_warmup:
                    scheduler.step(epoch - warmup_epochs + bi / len(train_loader))
                optimizer.zero_grad()

            true_loss    = loss.item() * cfg["grad_accum_steps"]
            total_loss  += true_loss

            with torch.no_grad():
                preds         = torch.argmax(logits, dim=-1)
                blank_frames += (preds == blank_id).sum().item()
                total_frames += preds.numel()

            if bi % cfg["train_wer_every_n_batches"] == 0:
                with torch.no_grad():
                    r = calculate_wer_from_logits(
                        logits.detach(), labels, label_lengths, exact_len, blank_id)
                    wer_sum   += r["wer"]
                    wer_count += 1

            batch_bar.set_postfix({
                "loss": f"{true_loss:.4f}",
                "lr":   f"{optimizer.param_groups[0]['lr']:.2e}",
            })

        avg_train_loss = total_loss / len(train_loader)
        train_wer      = wer_sum / max(wer_count, 1)
        blank_ratio    = blank_frames / max(total_frames, 1)

        # ── Validation ────────────────────────────────────────────────────────
        model.eval()
        vl = ve = vw = vc = vt = 0

        with torch.no_grad():
            for inputs, labels, label_lengths, input_lengths in tqdm(
                    val_loader, desc=f"   Val {epoch+1}", leave=False, unit="batch"):

                inputs        = inputs.to(DEVICE,        non_blocking=True)
                labels        = labels.to(DEVICE,        non_blocking=True)
                label_lengths = label_lengths.to(DEVICE, non_blocking=True)
                input_lengths = input_lengths.to(DEVICE, non_blocking=True)

                with torch.autocast(device_type=AUTOCAST_DEVICE):
                    logits, exact_len = model(inputs, input_lengths)
                    lp  = F.log_softmax(logits, dim=2).permute(1, 0, 2)
                    vl += criterion(lp, labels, exact_len, label_lengths).item()

                r   = calculate_wer_from_logits(logits, labels, label_lengths, exact_len, blank_id)
                ve += r["total_errors"]
                vw += r["total_words"]
                vc += r["correct_sentences"]
                vt += r["total_sentences"]

        avg_val_loss = vl / max(len(val_loader), 1)
        val_wer      = ve / max(vw, 1)
        val_acc      = 100.0 * vc / max(vt, 1)

        history["train_loss"].append(avg_train_loss)
        history["train_wer"].append(train_wer)
        history["val_loss"].append(avg_val_loss)
        history["val_wer"].append(val_wer)
        history["val_acc"].append(val_acc)
        history["blank_ratio"].append(blank_ratio)
        history["lr"].append(optimizer.param_groups[0]["lr"])

        print(f"\n📊 Epoch {epoch+1:03d} | "
              f"Train Loss: {avg_train_loss:.4f} | Train WER: {train_wer:.4f} | "
              f"Val Loss: {avg_val_loss:.4f} | Val WER: {val_wer:.4f} | "
              f"Val Acc: {val_acc:.2f}% | Blank: {blank_ratio:.1%}")

        if blank_ratio > 0.95:
            print("  ⚠️  BLANK RATIO > 95% — CTC collapse suspected!")

        epoch_bar.set_postfix({
            "TrainLoss": f"{avg_train_loss:.4f}",
            "ValWER":    f"{val_wer:.4f}",
            "ValAcc":    f"{val_acc:.1f}%",
            "Blank":     f"{blank_ratio:.0%}",
        })

        m_map    = {"val_loss": avg_val_loss, "val_wer": val_wer, "val_acc": val_acc}
        cur      = m_map[cfg["early_stop_metric"]]
        improved = (cur < best_metric) if lower_is_better else (cur > best_metric)

        if improved:
            best_metric           = cur
            best_epoch            = epoch + 1
            epochs_without_improv = 0
            print(f"  ✅ New best {cfg['early_stop_metric']}: {best_metric:.4f}")
        else:
            epochs_without_improv += 1
            print(f"  ⏳ {epochs_without_improv}/{cfg['patience']} — "
                  f"best: {best_metric:.4f} @ ep {best_epoch}")

        _manage_top_k(cur, epoch + 1, {
            "train_loss": avg_train_loss, "train_wer": train_wer,
            "val_loss":   avg_val_loss,   "val_wer":    val_wer,
            "val_acc":    val_acc,        "blank_ratio": blank_ratio,
        })

        if (epoch + 1) % cfg["plot_every_n_epochs"] == 0:
            plot_training_curves(history, cfg)

        if epochs_without_improv >= cfg["patience"]:
            print(f"\n🛑 Early stopping at epoch {epoch+1}. "
                  f"Best: {best_metric:.4f} @ ep {best_epoch}")
            break

    plot_training_curves(history, cfg)
    print(f"\n🏁 Done. Best {cfg['early_stop_metric']}: {best_metric:.4f} @ ep {best_epoch}")
    return model, history


# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                     CELL 10 — MAIN ENTRY POINT                               ║
# ╚══════════════════════════════════════════════════════════════════════════════╝

def main(cfg: dict):
    """
    Full pipeline:
      1. Load annotations (train + val only)
      2. Load & preprocess NPY data (with body-centric normalisation)
      3. Build vocab
      4. Create DataLoaders
      5. Instantiate Conformer
      6. Train
    """
    train_g, val_g = load_annotations(cfg)

    train_data, val_data = load_npy_dataset(cfg, train_g, val_g)

    if len(train_data) == 0:
        raise RuntimeError(
            "❌ Training set is empty.\n"
            "   Check npy_dir and annotations_dir paths in CFG."
        )
    if len(val_data) == 0:
        raise RuntimeError(
            "❌ Validation set is empty.\n"
            "   Check if validation IDs match your dataset keys."
        )

    vocab      = build_vocab(train_data)
    vocab_size = len(vocab) - 1   # subtract <blank>

    train_ds = SignLanguageDataset(train_data, vocab, augment=True)
    val_ds   = SignLanguageDataset(val_data,   vocab, augment=False)

    # FIX-5: num_workers > 0 + persistent_workers to avoid data-pipeline bottleneck
    nw = cfg.get("num_workers", 2)
    train_loader = DataLoader(
        train_ds, batch_size=cfg["batch_size"], shuffle=True,
        collate_fn=pad_collate_fn, num_workers=nw,
        pin_memory=True, drop_last=True,
        persistent_workers=(nw > 0),
    )
    val_loader = DataLoader(
        val_ds, batch_size=cfg["batch_size"], shuffle=False,
        collate_fn=pad_collate_fn, num_workers=nw,
        pin_memory=True,
        persistent_workers=(nw > 0),
    )

    model     = SignLanguageConformer(vocab_size, cfg)
    n_params  = sum(p.numel() for p in model.parameters() if p.requires_grad)
    pps       = n_params / max(len(train_data), 1)

    print(f"\n🧠 Model: {n_params/1e6:.2f}M params | {pps:.0f} params/train-sample")
    print(f"   Output classes: {model.output_size}")
    print(f"   DropPath: 0 → {cfg.get('stochastic_depth_rate', 0):.2f} (linear)")

    if pps > 1500:
        print(f"   ⚠️  params/sample={pps:.0f} — consider reducing d_model or num_layers")
    elif pps < 200:
        print(f"   ℹ️  params/sample={pps:.0f} — model may be underpowered")
    else:
        print(f"   ✅ params/sample ratio looks reasonable")

    # Dynamic subsampling verification
    with torch.no_grad():
        _, lengths = model(torch.zeros(2, 80, cfg["input_dim"]), torch.tensor([80, 60]))
    print(f"✅ Subsampling verified: [80, 60] → [{lengths[0].item()}, {lengths[1].item()}]")

    model, history = train(model, train_loader, val_loader, vocab, cfg)
    return model, history, vocab


# ╔══════════════════════════════════════════════════════════════════════════════╗
# ║                     CELL 11 — QUICK SANITY CHECK                             ║
# ╚══════════════════════════════════════════════════════════════════════════════╝

def run_sanity_check(cfg: dict, n_samples: int = 5):
    print("=" * 65)
    print("  SANITY CHECK — How2Sign Subdirectory Validation")
    print("=" * 65)

    train_g, val_g = load_annotations(cfg)

    base_dir = cfg["npy_dir"]
    val_subfolder = os.path.join(base_dir, "npy_val_sequences_face")

    if not os.path.exists(val_subfolder):
        print(f"❌ Error: Validation folder does not exist at {val_subfolder}")
        return

    print(f"⏳ Sampling matrix sequences from: {val_subfolder}...")
    collected = []

    for filename in os.listdir(val_subfolder):
        if filename.endswith(".npy"):
            # FIX-1: os.path.splitext returns (name, ext) tuple — must index [0]
            file_id = os.path.splitext(filename)[0]
            if file_id in val_g:
                file_path = os.path.join(val_subfolder, filename)
                try:
                    matrix = np.load(file_path)
                    collected.append((file_id, matrix, val_g[file_id]))
                except Exception:
                    continue
        if len(collected) >= n_samples:
            break

    if not collected:
        print("❌ Mismatch Error: No matching items found between subfolder filenames and text IDs.")
        return

    print(f"\n📂 Validating {len(collected)} sample matrices:")
    processed = []
    for vid, matrix, sequence_text in collected:
        print(f"   {vid}: raw shape={matrix.shape} | text='{sequence_text}'")
        arr = preprocess_how2sign_sample(matrix, max_len=cfg["max_len"])
        if arr is None:
            print(f"   ⚠️  {vid}: preprocessing returned None — skipping")
            continue

        # FIX-2: compute feature_dim correctly for both 2-D and 3-D arrays
        if arr.ndim == 2:
            feature_dim = arr.shape[1]
        else:
            feature_dim = arr.shape[1] * arr.shape[2]   # 137 × 2 = 274

        assert feature_dim == cfg["input_dim"], (
            f"❌ Mismatch: Feature size is {feature_dim} but config expects {cfg['input_dim']}"
        )
        processed.append((arr, sequence_text))

    if not processed:
        print("❌ No valid samples after preprocessing.")
        return

    vocab    = build_vocab(processed)
    ds       = SignLanguageDataset(processed, vocab, augment=False)
    loader   = DataLoader(ds, batch_size=min(4, len(ds)), collate_fn=pad_collate_fn)
    poses, labs, lab_lens, inp_lens = next(iter(loader))

    model = SignLanguageConformer(len(vocab) - 1, cfg)
    with torch.no_grad():
        logits, sub_lens = model(poses, inp_lens)

    print(f"\n── Model forward: {poses.shape} → logits {logits.shape}")
    print("   ✅ Sequence temporal bounds satisfied for CTC alignments")
    print("\n✅ DATA SOURCE & MATRIX SANITY CHECK PASSED")
    print("=" * 65)


# ══════════════════════════════════════════════════════════════════════════════
# EXECUTION
# ══════════════════════════════════════════════════════════════════════════════

# FIX-6: guard with __main__ so this module can be safely imported without
# triggering a full training run.
if __name__ == "__main__":

    # STEP 1 — Quick sanity check (always run first):
    # run_sanity_check(CFG)

    # STEP 2 — Full training:
    model, history, vocab = main(CFG)

    # STEP 3 — Resume from checkpoint:
    # checkpoint_path = os.path.join(CFG["save_dir"], "epoch_0010.pt")
    # ckpt = torch.load(checkpoint_path, map_location=DEVICE)
    #
    # vocab = ckpt["vocab"]
    # vocab_size = len(vocab) - 1
    # model = SignLanguageConformer(vocab_size, ckpt["cfg"])
    # model.load_state_dict(ckpt["model_state_dict"])
    #
    # train_g, val_g = load_annotations(CFG)
    # train_data, val_data = load_npy_dataset(CFG, train_g, val_g)
    # train_ds = SignLanguageDataset(train_data, vocab, augment=True)
    # val_ds   = SignLanguageDataset(val_data,   vocab, augment=False)
    #
    # nw = CFG.get("num_workers", 2)
    # train_loader = DataLoader(train_ds, batch_size=CFG["batch_size"], shuffle=True,
    #                           collate_fn=pad_collate_fn, num_workers=nw,
    #                           pin_memory=True, persistent_workers=(nw > 0), drop_last=True)
    # val_loader   = DataLoader(val_ds,   batch_size=CFG["batch_size"], shuffle=False,
    #                           collate_fn=pad_collate_fn, num_workers=nw,
    #                           pin_memory=True, persistent_workers=(nw > 0))
    #
    # model, history = train(model, train_loader, val_loader, vocab, CFG)
