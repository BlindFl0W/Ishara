# Gloss-to-Text Transformer

This repository contains a PyTorch implementation of a Transformer model designed to translate Sign Language Glosses into spoken language text. This project is structured modularly, making it easy to maintain, scale, and debug.
## 📁 File Structure

- **`main.py`**: The entry point for the project. It orchestrates data loading, vocabulary building, model initialization, training, and testing inference.
- **`models.py`**: Contains the PyTorch architecture for the model, including the `PositionalEncoding` and the core `GlossToTextTransformer` classes.
- **`gloss_dataset.py`**: Handles data processing. Includes the `Vocabulary` class for tokenization, `load_pairs` for reading the text dataset, and `collate_fn` for dynamic batch padding.
- **`train.py`**: Contains the training and validation loop. It handles mixed-precision training (AMP), gradient scaling, checkpointing, and metric tracking over epochs.
- **`inference.py`**: Provides the `translate` function, using greedy decoding to generate text step-by-step from an input gloss sequence.
- **`metrics.py`**: Contains helper functions for evaluation, currently featuring the `calculate_accuracy` module.

## 🚀 How to Run

1. **Prerequisites**: Ensure you have `torch` installed and configured for CUDA if available.
2. **Dataset**: Update the `base_path` in `main.py` if your dataset is located in a different directory. The current default path is:
   `/kaggle/input/datasets/ziadnasser19/isharah1000/Annotations/Annotations/isharah1000/SI`
3. **Execute**: Start the training and subsequent inference process by running:
   ```bash
   python main.py
   ```

## 🧠 Model Checkpoints

During training, the script will automatically create a `checkpoints/` directory. It will systematically save:
- `epoch_{X}.pth`: The model weights saved at the end of each respective epoch.
- `best_model.pth`: The model weights that achieved the lowest validation loss during the training run.

## ⚙️ Model Details

- **Architecture**: Standard Transformer Encoder-Decoder.
- **Optimization**: AdamW optimizer paired with `CrossEntropyLoss`.
- **Features**: Integrates PyTorch AMP (Automatic Mixed Precision) for memory efficiency and faster training.
