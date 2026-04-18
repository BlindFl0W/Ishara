import mediapipe as mp
import numpy as np
import torch
from typing import List, Union

# Constants for Feature Indices
# Pose: 33 landmarks * 4 (x, y, z, visibility) = 132
# Hands: 21 landmarks * 3 (x, y, z) = 63 each
POSE_END = 132
LH_START = 132
LH_END = 195
RH_START = 195
RH_END = 258


def extract_landmarks_from_frame(
    frame_tensor: Union[torch.Tensor, np.ndarray], 
    holistic_model: mp.solutions.holistic.Holistic
) -> np.ndarray:
    """
    Extracts skeletal landmarks from a single video frame using MediaPipe Holistic.

    Args:
        frame_tensor (torch.Tensor | np.ndarray): Input image. 
            - If Tensor: Expected shape (C, H, W) with values in [0, 1].
            - If Numpy: Expected shape (H, W, C) with values in [0, 255].
        holistic_model (mp.solutions.holistic.Holistic): Initialized MediaPipe model instance.

    Returns:
        np.ndarray: A flattened feature vector of shape (258,).
            - 0-132: Pose landmarks (x, y, z, visibility)
            - 132-195: Left Hand landmarks (x, y, z)
            - 195-258: Right Hand landmarks (x, y, z)
    """
    # 1. Prepare Image: Convert to Numpy (H, W, C) [0-255] if necessary
    if isinstance(frame_tensor, torch.Tensor):
        frame_np = (frame_tensor.permute(1, 2, 0).numpy() * 255).astype(np.uint8)
    else:
        frame_np = np.array(frame_tensor)
    
    # 2. Inference
    # MediaPipe expects RGB input (IsharahDataset loads as RGB by default)
    results = holistic_model.process(frame_np)
    
    # 3. Helper to flatten specific landmark groups
    def _to_flat(landmarks, count: int, dims: int = 3) -> np.ndarray:
        if not landmarks:
            return np.zeros(count * dims)
        data = []
        for lm in landmarks.landmark:
            data.extend([lm.x, lm.y, lm.z])
            if dims == 4:
                data.append(lm.visibility)
        return np.array(data)

    # 4. Concatenate all features
    # Pose: 33 * 4 = 132 features
    pose_features = _to_flat(results.pose_landmarks, 33, dims=4)
    # Left Hand: 21 * 3 = 63 features
    lh_features = _to_flat(results.left_hand_landmarks, 21, dims=3)
    # Right Hand: 21 * 3 = 63 features
    rh_features = _to_flat(results.right_hand_landmarks, 21, dims=3)

    return np.concatenate([pose_features, lh_features, rh_features])


def smart_interpolate(
    video_sequence: Union[List[np.ndarray], np.ndarray], 
    lh_start: int = LH_START, 
    lh_end: int = LH_END, 
    rh_start: int = RH_START, 
    rh_end: int = RH_END
) -> np.ndarray:
    """
    Applies linear interpolation to fill missing hand data caused by occlusion.
    
    If a hand is not detected in specific frames (values are 0), this function
    interpolates the missing values based on the nearest valid frames.

    Args:
        video_sequence (List | np.ndarray): Sequence of feature vectors. Shape (T, 258).
        lh_start (int): Start index for Left Hand features.
        lh_end (int): End index for Left Hand features.
        rh_start (int): Start index for Right Hand features.
        rh_end (int): End index for Right Hand features.

    Returns:
        np.ndarray: The processed sequence with interpolated values.
    """
    seq = np.array(video_sequence)
    seq_len = len(seq)
    
    # Iterate over both hands
    for start_idx, end_idx in [(lh_start, lh_end), (rh_start, rh_end)]:
        # Identify frames where hand data exists (sum of features != 0)
        has_data = np.array([np.sum(frame[start_idx:end_idx]) != 0 for frame in seq])
        valid_indices = np.where(has_data)[0]
        
        # Perform interpolation only if we have partial data
        # (If 0 valid frames, we can't interpolate. If all valid, no need.)
        if 0 < len(valid_indices) < seq_len:
            # Interpolate each feature dimension (x, y, z) independently
            for i in range(start_idx, end_idx):
                seq[:, i] = np.interp(
                    x=range(seq_len), 
                    xp=valid_indices, 
                    fp=seq[valid_indices, i]
                )
                
    return seq

