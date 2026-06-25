# Gloss to Text Translation Model

This directory contains the PyTorch implementation of a Transformer-based model designed to translate Sign Language Glosses into written Text (specifically Arabic). The codebase has been fully modularized into separate files for readability, maintainability, and ease of experimentation.

## Project Structure

The code is divided into the following 5 main Python modules:

### 1. `gloss_dataset.py`
This module is responsible for dataset preparation, tokenization, and formatting.
- **`Vocabulary`**: A class that manages the mapping between text/gloss tokens and their respective integer IDs. It handles the injection of special tokens (`<PAD>`, `<SOS>`, `<EOS>`, `<UNK>`).
- **`load_gloss_text_pairs()`**: Parses the dataset files and extracts the aligned `(Gloss, Text)` sentence pairs.
- **`collate_fn()`**: A PyTorch data collator that dynamically pads input sequences during training so that all sequences in a given batch have uniform length.

### 2. `models.py`
This file defines the neural network architecture.
- **`PositionalEncoding`**: Injects sequence order information into the input embeddings, a requirement since Transformers lack recurrence.
- **`GlossToTextTransformer`**: The core Sequence-to-Sequence model. It utilizes a standard PyTorch `nn.Transformer` combined with embedding layers and a final linear generation layer to project internal representations back into text vocabulary probabilities.

### 3. `metrics.py`
This script contains functions to evaluate the model's performance during training and validation.
- **`calculate_accuracy()`**: Computes the basic token-level prediction accuracy while safely ignoring the `<PAD>` tokens.
- **`calculate_bleu()`**: Calculates the BLEU score using the standard `sacrebleu` library. This is the primary metric for evaluating the quality of machine translation.

### 4. `plot_history.py`
Provides visualization tools to analyze model convergence.
- **`plot_metrics()`**: Uses Matplotlib to plot the side-by-side graphs for Training/Validation Loss and Training/Validation Accuracy across all epochs.

### 5. `train.py`
This is the main entry point for the project. Executing this script orchestrates the entire pipeline:
1. Loads the data and builds the respective Gloss and Text vocabularies.
2. Initializes the PyTorch `DataLoader` objects.
3. Sets up the model, the `AdamW` optimizer, and the loss function.
4. Executes the main Training & Validation loops utilizing Mixed Precision (`autocast` / `GradScaler`) for memory and compute efficiency.
5. Saves model checkpoints (`epoch_*.pth`) and automatically tracks/saves the `best_model.pth`.
6. Generates the metrics plot after training completes.
7. Uses a custom `translate_gloss()` function to perform auto-regressive decoding on a few samples, showing you the real outputs of your trained model.

## Usage

To start training the model, navigate to this directory in your terminal and execute:

```powershell
python train.py
```
