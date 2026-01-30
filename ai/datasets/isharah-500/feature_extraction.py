import mediapipe as mp
import numpy as np
import torch
from tqdm import tqdm
from typing import List, Tuple, Union, Optional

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


def process_dataset(dataset_instance) -> Tuple[np.ndarray, np.ndarray]:
    """
    Iterates through an entire Dataset, extracts features, applies interpolation,
    and returns the compiled X (features) and y (labels).

    Args:
        dataset_instance (torch.utils.data.Dataset): The dataset yielding (frames, gloss, text).

    Returns:
        Tuple[np.ndarray, np.ndarray]:
            - X: Array of shape (N_videos,), where each element is an array of shape (T_frames, 258).
            - y: Array of shape (N_videos,) containing gloss labels.
    """
    print(f"🚀 Starting Feature Extraction for {len(dataset_instance)} videos...")
    
    all_X = []
    all_y = []
    
    # Initialize MediaPipe Context Manager
    # model_complexity=1: Balanced accuracy/speed
    # smooth_landmarks=True: Reduces jitter
    with mp.solutions.holistic.Holistic(
        static_image_mode=False, 
        model_complexity=1, 
        smooth_landmarks=True, 
        min_detection_confidence=0.3, 
        min_tracking_confidence=0.4
    ) as holistic:
        
        for i in tqdm(range(len(dataset_instance)), desc="Processing Dataset"):
            # Reset tracker for each new video to prevent history leakage
            holistic.reset()
            
            try:
                # Load raw data
                frames, gloss, _ = dataset_instance[i]
                
                # Skip empty videos
                if len(frames) == 0:
                    continue
                
                # 1. Extract Features per frame
                vid_seq = [extract_landmarks_from_frame(f, holistic) for f in frames]
                
                # 2. Interpolate missing data
                vid_seq = smart_interpolate(vid_seq)
                
                all_X.append(vid_seq)
                all_y.append(gloss)
                
            except Exception as e:
                print(f"[Warning] Failed to process index {i}: {e}")
                continue
            
    return np.array(all_X, dtype=object), np.array(all_y)