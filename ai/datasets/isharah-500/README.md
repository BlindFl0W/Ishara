# Isharah-500 Dataset

A continuous sign language corpus containing 500 sentences performed by 15 signers (7,500 video sequences total).

## Demo

🔗 **[Isharah Dataset Demo on Kaggle](https://www.kaggle.com/code/amrfl0w/isharah-dataset-demo/notebook?scriptVersionId=285897337)**

The demo notebook provides a complete walkthrough of the dataset, including usage examples, data visualization, and implementation details.

---

## Feature Extraction Pipeline

The raw videos can be processed into skeletal feature vectors using the pipeline defined in `feature_extraction.py`. This preprocessing step is essential for training the translation model (Encoder-Decoder).

### Overview

- **Model:** MediaPipe Holistic (Pose + Hands).
- **Output:** 258-dimensional vector per frame:
  - **Pose:** 33 landmarks × 4 values (x, y, z, visibility) = 132 features.
  - **Left Hand:** 21 landmarks × 3 values (x, y, z) = 63 features.
  - **Right Hand:** 21 landmarks × 3 values (x, y, z) = 63 features.
- **Occlusion Handling:** Uses linear interpolation (`smart_interpolate`) to fill missing hand data when hands are temporarily occluded or out of frame.

### Usage Code

```python
from ai.datasets.isharah_500.isharah import IsharahDataset
from ai.datasets.isharah_500.feature_extraction import process_dataset

# 1. Load Dataset
dataset = IsharahDataset(mode='train')

# 2. Extract Features (Returns Numpy Arrays)
# X_train shape: (N_videos, T_frames, 258)
# y_train shape: (N_videos,)
X_train, y_train = process_dataset(dataset)

```

### Execution Notebooks (Kaggle)

The feature extraction pipeline involves heavy processing and was executed on Kaggle to leverage GPU resources. The workflow is split into two stages:

1. **[Step 1: Chunk Processing (Extraction)](https://www.kaggle.com/code/ziadnasser2/isharah-500-mediapipe)**

- **Purpose:** Iterates through the dataset in batches (chunks) to extract MediaPipe features.
- **Logic:** Loads videos, applies `extract_landmarks_from_frame`, and saves intermediate `.npy` files (e.g., `X_features_0_500.npy`) to manage memory.

2. **[Step 2: Aggregation & Export](https://www.kaggle.com/code/ziadnasser2/notebookc6a6b5e1e8)**

- **Purpose:** Merges the intermediate training chunks into a single file.
- **Logic:** Processes the remaining Validation and Test sets, verifies data dimensions (frame counts), and structures the final output into clean `train`, `val`, and `test` directories.

```

```
