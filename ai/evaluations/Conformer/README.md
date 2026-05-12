# SignLanguageConformer Evaluation

**Notebook**: [Kaggle](https://www.kaggle.com/code/amrfl0w/signlanguageconformer-training-notebook-1/)

## Overview
This notebook evaluates a **Conformer-based model** for **Arabic Sign Language (ArSL) recognition** at the gloss level using CTC (Connectionist Temporal Classification) loss.

## Model Architecture
- **Model**: SignLanguageConformer
- **Conformer Blocks**: 4 layers
- **Hidden Dimension**: 256
- **Attention Heads**: 8
- **Convolutional Kernel Size**: 31
- **Subsampling**: 2x Conv1D layers (4x temporal reduction)

## Input
- **Source**: MediaPipe pose landmarks
- **Features per frame**: 130 (23 pose points + 21 left hand + 21 right hand, x/y coordinates only)
- **Preprocessing**: Z-coordinates and lower body landmarks dropped

## Output
- **Vocabulary Size**: 388 Arabic sign glosses + 2 special tokens (CTC blank, unknown)
- **Total Classes**: 390

## Training Configuration
- **Loss Function**: CTC Loss
- **Batch Size**: 32
- **Optimizer**: AdamW with OneCycleLR scheduler
- **Evaluation Metric**: Word Error Rate (WER)
- **Early Stopping**: Based on validation WER

## Dataset
- Custom dataset with MediaPipe-processed sign language videos
- Train/Validation/Test splits
- Labels: Arabic gloss sequences 

## Key Components
1. **PositionalEncoding** - Sinusoidal position embeddings
2. **ConvSubsampling** - Reduces temporal resolution
3. **ConformerBlock** - FFN → Attention → Convolution → FFN architecture
4. **CTC Decoding** - Greedy decoding with blank removal

## Metrics
- **WER (Word Error Rate)** - Primary evaluation metric
- Tracks substitutions, insertions, and deletions

