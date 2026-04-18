"""
Models for Sign Language Recognition and Gloss-to-Text Translation.

Contains:
- GlossToTextTransformer: Transformer model for translating glosses to text
- SignLanguageConformer: Conformer model for sign language recognition from landmarks
"""

import torch
import torch.nn as nn
import math


# =============================================================================
# Vocabulary Class (for Gloss-to-Text Transformer)
# =============================================================================

class Vocabulary:
    """Vocabulary class for tokenizing and indexing words."""
    
    def __init__(self, name: str):
        self.name = name
        self.word2index = {"<PAD>": 0, "<SOS>": 1, "<EOS>": 2, "<UNK>": 3}
        self.index2word = {0: "<PAD>", 1: "<SOS>", 2: "<EOS>", 3: "<UNK>"}
        self.n_words = 4

    def add_sentence(self, sentence: str):
        """Add all words from a sentence to the vocabulary."""
        for word in sentence.split():
            self.add_word(word)

    def add_word(self, word: str):
        """Add a single word to the vocabulary."""
        if word not in self.word2index:
            self.word2index[word] = self.n_words
            self.index2word[self.n_words] = word
            self.n_words += 1

    def tokenize_decoder(self, sentence: str) -> list:
        """Tokenize a sentence for decoder input (with SOS and EOS)."""
        return [self.word2index["<SOS>"]] + \
               [self.word2index.get(word, self.word2index["<UNK>"]) for word in sentence.split()] + \
               [self.word2index["<EOS>"]]
    
    def tokenize_encoder(self, sentence: str) -> list:
        """Tokenize a sentence for encoder input (no SOS/EOS)."""
        return [self.word2index.get(word, self.word2index["<UNK>"]) for word in sentence.split()]


# =============================================================================
# Gloss-to-Text Transformer
# =============================================================================

class PositionalEncodingTransformer(nn.Module):
    """Positional encoding for the Gloss-to-Text Transformer (batch_first=True)."""
    
    def __init__(self, d_model: int, max_len: int = 100):
        super().__init__()
        pe = torch.zeros(max_len, d_model)
        position = torch.arange(0, max_len, dtype=torch.float).unsqueeze(1)
        div_term = torch.exp(torch.arange(0, d_model, 2).float() * (-math.log(10000.0) / d_model))
        pe[:, 0::2] = torch.sin(position * div_term)
        pe[:, 1::2] = torch.cos(position * div_term)
        self.register_buffer('pe', pe.unsqueeze(0))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        """
        Args:
            x: Tensor of shape (Batch, SeqLen, d_model)
        Returns:
            Tensor with positional encoding added
        """
        return x + self.pe[:, :x.size(1), :]


class GlossToTextTransformer(nn.Module):
    """
    Transformer model for translating sign language glosses to natural language text.
    
    Args:
        gloss_vocab_size: Size of the gloss (source) vocabulary
        text_vocab_size: Size of the text (target) vocabulary
        d_model: Dimension of the model (default: 256)
        nhead: Number of attention heads (default: 4)
        num_layers: Number of encoder/decoder layers (default: 1)
    """
    
    def __init__(self, gloss_vocab_size: int, text_vocab_size: int, 
                 d_model: int = 256, nhead: int = 4, num_layers: int = 1):
        super().__init__()
        self.gloss_emb = nn.Embedding(gloss_vocab_size, d_model)
        self.text_emb = nn.Embedding(text_vocab_size, d_model)
        self.pos_enc = PositionalEncodingTransformer(d_model)
        self.transformer = nn.Transformer(
            d_model=d_model, 
            nhead=nhead, 
            num_encoder_layers=num_layers, 
            num_decoder_layers=num_layers, 
            batch_first=True
        )
        self.generator = nn.Linear(d_model, text_vocab_size)

    def forward(self, src: torch.Tensor, tgt: torch.Tensor) -> torch.Tensor:
        """
        Forward pass of the transformer.
        
        Args:
            src: Source gloss sequence (Batch, SrcLen)
            tgt: Target text sequence (Batch, TgtLen)
        
        Returns:
            Output logits (Batch, TgtLen, text_vocab_size)
        """
        src_mask = (src == 0)  # PAD mask
        tgt_pad_mask = (tgt == 0)
        tgt_mask = self.transformer.generate_square_subsequent_mask(tgt.size(1)).to(src.device)
        
        src_emb = self.pos_enc(self.gloss_emb(src) * math.sqrt(512))
        tgt_emb = self.pos_enc(self.text_emb(tgt) * math.sqrt(512))
        
        output = self.transformer(
            src_emb, tgt_emb, 
            tgt_mask=tgt_mask, 
            src_key_padding_mask=src_mask, 
            tgt_key_padding_mask=tgt_pad_mask
        )
        return self.generator(output)


# =============================================================================
# Sign Language Conformer
# =============================================================================

class PositionalEncodingConformer(nn.Module):
    """Positional encoding for the Conformer (time-first format)."""
    
    def __init__(self, d_model: int, dropout: float = 0.1, max_len: int = 5000):
        super().__init__()
        self.dropout = nn.Dropout(p=dropout)
        
        position = torch.arange(max_len).unsqueeze(1)
        div_term = torch.exp(torch.arange(0, d_model, 2) * (-math.log(10000.0) / d_model))
        pe = torch.zeros(max_len, 1, d_model)
        pe[:, 0, 0::2] = torch.sin(position * div_term)
        pe[:, 0, 1::2] = torch.cos(position * div_term)
        self.register_buffer('pe', pe)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        """
        Args:
            x: Tensor of shape (Time, Batch, d_model)
        Returns:
            Tensor with positional encoding added and dropout applied
        """
        x = x + self.pe[:x.size(0)]
        return self.dropout(x)


class ConvSubsampling(nn.Module):
    """Convolutional subsampling layer that reduces temporal dimension by 4x."""
    
    def __init__(self, input_dim: int, output_dim: int):
        super().__init__()
        self.conv1 = nn.Conv1d(input_dim, output_dim, kernel_size=3, stride=2, padding=1)
        self.conv2 = nn.Conv1d(output_dim, output_dim, kernel_size=3, stride=2, padding=1)
        self.relu = nn.ReLU()
        self.layer_norm = nn.LayerNorm(output_dim)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        """
        Args:
            x: Input tensor (Batch, Time, Features)
        Returns:
            Subsampled tensor (Batch, Time/4, output_dim)
        """
        x = x.permute(0, 2, 1)  # (B, C, T)
        x = self.relu(self.conv1(x))
        x = self.relu(self.conv2(x))
        x = x.permute(0, 2, 1)  # (B, T/4, C)
        return self.layer_norm(x)


class MultiHeadedSelfAttention(nn.Module):
    """Multi-headed self-attention module for Conformer."""
    
    def __init__(self, d_model: int, num_heads: int, dropout: float = 0.1):
        super().__init__()
        assert d_model % num_heads == 0
        self.d_k = d_model // num_heads
        self.num_heads = num_heads
        self.linear_q = nn.Linear(d_model, d_model)
        self.linear_k = nn.Linear(d_model, d_model)
        self.linear_v = nn.Linear(d_model, d_model)
        self.linear_out = nn.Linear(d_model, d_model)
        self.dropout = nn.Dropout(dropout)
        
    def forward(self, x: torch.Tensor, mask: torch.Tensor = None) -> torch.Tensor:
        """
        Args:
            x: Input tensor (Batch, Time, d_model)
            mask: Optional attention mask
        Returns:
            Output tensor (Batch, Time, d_model)
        """
        batch_size = x.size(0)
        
        # Project to query, key, value
        q = self.linear_q(x).view(batch_size, -1, self.num_heads, self.d_k).transpose(1, 2)
        k = self.linear_k(x).view(batch_size, -1, self.num_heads, self.d_k).transpose(1, 2)
        v = self.linear_v(x).view(batch_size, -1, self.num_heads, self.d_k).transpose(1, 2)
        
        # Compute attention scores
        scores = torch.matmul(q, k.transpose(-2, -1)) / math.sqrt(self.d_k)
        
        # Apply mask (if provided)
        # NOTE: Use dtype-aware minimum value to avoid overflow with float16 (mixed precision)
        if mask is not None:
            scores = scores.masked_fill(mask == 0, torch.finfo(scores.dtype).min)
        
        # Compute attention weights
        attn_weights = torch.softmax(scores, dim=-1)
        attn_weights = self.dropout(attn_weights)
        
        # Apply attention to values
        context = torch.matmul(attn_weights, v)
        context = context.transpose(1, 2).contiguous().view(batch_size, -1, self.num_heads * self.d_k)
        
        # Final projection
        return self.linear_out(context)


class ConformerBlock(nn.Module):
    """
    Conformer block consisting of:
    - Feed-forward module 1
    - Multi-headed self-attention
    - Convolution module
    - Feed-forward module 2
    """
    
    def __init__(self, d_model: int, num_heads: int, 
                 conv_kernel_size: int = 31, dropout: float = 0.1):
        super().__init__()
        
        # Feed-forward module 1
        self.ffn1 = nn.Sequential(
            nn.Linear(d_model, d_model * 4),
            nn.SiLU(),
            nn.Dropout(dropout),
            nn.Linear(d_model * 4, d_model),
            nn.Dropout(dropout)
        )
        self.ffn1_norm = nn.LayerNorm(d_model)
        
        # Multi-headed self-attention
        self.attention = MultiHeadedSelfAttention(d_model, num_heads, dropout)
        self.attention_norm = nn.LayerNorm(d_model)
        
        # Convolution module
        self.conv_norm = nn.LayerNorm(d_model)
        self.conv = nn.Sequential(
            nn.Conv1d(d_model, d_model * 2, kernel_size=1),
            nn.GLU(dim=1),
            nn.Conv1d(d_model, d_model, kernel_size=conv_kernel_size, 
                      padding=conv_kernel_size // 2, groups=d_model),
            nn.BatchNorm1d(d_model),
            nn.SiLU(),
            nn.Conv1d(d_model, d_model, kernel_size=1),
            nn.Dropout(dropout)
        )
       
        # Feed-forward module 2
        self.ffn2 = nn.Sequential(
            nn.Linear(d_model, d_model * 4),
            nn.SiLU(),
            nn.Dropout(dropout),
            nn.Linear(d_model * 4, d_model),
            nn.Dropout(dropout)
        )
        self.ffn2_norm = nn.LayerNorm(d_model)
        
        self.final_norm = nn.LayerNorm(d_model)
        self.dropout = nn.Dropout(dropout)

    def forward(self, x: torch.Tensor, mask: torch.Tensor = None) -> torch.Tensor:
        """
        Args:
            x: Input tensor (Batch, Time, d_model)
            mask: Optional attention mask
        Returns:
            Output tensor (Batch, Time, d_model)
        """
        # FFN module 1
        residual = x
        x = self.ffn1_norm(x)
        x = 0.5 * self.ffn1(x) + residual
        
        # Attention module
        residual = x
        x = self.attention_norm(x)
        x = self.attention(x, mask) + residual
        
        # Convolution module
        residual = x
        x = self.conv_norm(x)
        x = x.permute(0, 2, 1)  # (B, C, T)
        x = self.conv(x)
        x = x.permute(0, 2, 1)  # (B, T, C)
        x = x + residual
        
        # FFN module 2
        residual = x
        x = self.ffn2_norm(x)
        x = 0.5 * self.ffn2(x) + residual
        
        x = self.final_norm(x)
        return self.dropout(x)


class SignLanguageConformer(nn.Module):
    """
    Conformer model for Sign Language Recognition from pose landmarks.
    
    Uses CTC (Connectionist Temporal Classification) for sequence-to-sequence
    recognition without explicit alignment.
    
    Args:
        vocab_size: Number of gloss labels in the vocabulary
        cfg: Configuration dictionary (for compatibility, currently unused)
        input_dim: Input feature dimension (default: 130 = 65 landmarks * 2 coordinates)
        d_model: Model dimension (default: 256)
        num_heads: Number of attention heads (default: 8)
        num_layers: Number of conformer blocks (default: 4)
        conv_kernel_size: Kernel size for convolution module (default: 31)
        dropout: Dropout rate (default: 0.1)
    """
    
    def __init__(self, vocab_size: int, cfg: dict = None,
                 input_dim: int = 130, d_model: int = 256, 
                 num_heads: int = 8, num_layers: int = 4,
                 conv_kernel_size: int = 31, dropout: float = 0.1):
        super().__init__()
        
        # Add +2 for <unk> and <pad> tokens (CTC blank at index 0)
        self.output_size = vocab_size + 2
        
        # Input projection
        self.input_proj = nn.Sequential(
            nn.Linear(input_dim, d_model),
            nn.LayerNorm(d_model)
        )
        
        # Convolutional subsampling
        self.subsampling = ConvSubsampling(d_model, d_model)
        
        # Positional encoding
        self.pos_encoding = PositionalEncodingConformer(d_model, dropout=dropout)
        
        # Conformer blocks
        self.conformer_blocks = nn.ModuleList([
            ConformerBlock(
                d_model=d_model,
                num_heads=num_heads,
                conv_kernel_size=conv_kernel_size,
                dropout=dropout
            ) for _ in range(num_layers)
        ])
        
        # Output classifier
        self.classifier = nn.Sequential(
            nn.LayerNorm(d_model),
            nn.Linear(d_model, d_model * 4),
            nn.SiLU(),
            nn.Dropout(dropout),
            nn.Linear(d_model * 4, self.output_size)
        )

    def forward(self, x: torch.Tensor, input_lengths: torch.Tensor = None) -> torch.Tensor:
        """
        Forward pass of the Conformer.
        
        Args:
            x: Input tensor (Batch, Time, Features)
            input_lengths: Original sequence lengths before padding (Batch,)
                          Used for attention masking
        
        Returns:
            Output logits (Batch, Time/4, Classes)
        """
        batch_size, seq_len, _ = x.shape
        device = x.device
        
        # Create attention mask if lengths provided
        # Mask: True for valid positions, False for padding
        mask = None
        if input_lengths is not None:
            # Create mask for original sequence
            mask = torch.arange(seq_len, device=device).unsqueeze(0) < input_lengths.unsqueeze(1)
        
        # Input projection
        x = self.input_proj(x)
        
        # Subsampling (reduces time dimension by 4x due to stride=2 twice)
        x = self.subsampling(x)
        subsampled_len = x.shape[1]
        
        # Update mask for subsampled sequence length
        if input_lengths is not None:
            # Calculate subsampled lengths: ceil((L + 1) / 2) applied twice
            subsampled_lengths = ((input_lengths + 1) // 2 + 1) // 2
            subsampled_lengths = subsampled_lengths.clamp(min=1)  # Ensure at least 1
            
            # Create mask for subsampled sequence: (B, 1, 1, T') for attention broadcasting
            mask = torch.arange(subsampled_len, device=device).unsqueeze(0) < subsampled_lengths.unsqueeze(1)
            mask = mask.unsqueeze(1).unsqueeze(2)  # (B, 1, 1, T')
        
        # Positional encoding
        x = x.permute(1, 0, 2)  # (T, B, C) for positional encoding
        x = self.pos_encoding(x)
        x = x.permute(1, 0, 2)  # (B, T, C)
        
        # Conformer blocks with attention mask
        for block in self.conformer_blocks:
            x = block(x, mask)
        
        # Classifier
        return self.classifier(x)

