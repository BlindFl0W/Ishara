import torch
import torch.nn as nn
import math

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
