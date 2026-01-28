import torch
from torch.utils.data import Dataset
from torch.nn.utils.rnn import pad_sequence
import numpy as np

class BasicPoseDataset(Dataset):
    def __init__(self, landmarks: list[np.ndarray], glosses: list[str], vocab_dict: dict, max_frames: int = 256):
        """
        Args:
            landmarks: List of np.arrays, each shape [Frames, Joints, 2]
            glosses: List of strings (e.g., "HELLO WORLD")
            vocab_dict: Dictionary mapping gloss strings to int IDs
            max_frames: Fixed temporal length for all samples
        """
        self.landmarks = landmarks
        self.glosses = glosses
        self.vocab = vocab_dict
        self.max_frames = max_frames

    def __len__(self):
        return len(self.landmarks)

    def __getitem__(self, idx):
        # 1. Get a single sequence [T, J, 2] or [T, features]
        x = self.landmarks[idx]
        
        # 2. Basic Temporal Processing (Truncate or Pad)
        T = x.shape[0]
        if T > self.max_frames:
            x = x[:self.max_frames] # Truncate
        elif T < self.max_frames:
            # Pad with zeros to reach max_frames
            # Handle both 2D [T, features] and 3D [T, J, 2] arrays
            if len(x.shape) == 3:
                # 3D array: [T, J, 2]
                pad_width = ((0, self.max_frames - T), (0, 0), (0, 0))
            elif len(x.shape) == 2:
                # 2D array: [T, features]
                pad_width = ((0, self.max_frames - T), (0, 0))
            else:
                raise ValueError(f"Unexpected array shape: {x.shape}, expected 2D or 3D")
            x = np.pad(x, pad_width, mode='constant')

        # 3. Flatten joints and convert to Float32 Tensor
        # Shape change: [max_frames, J, 2] -> [max_frames, J*2] for 3D arrays
        # For 2D arrays: [max_frames, features] remains unchanged
        x = torch.from_numpy(x).float()
        if len(x.shape) == 3:
            x = x.flatten(start_dim=1)  # [max_frames, J, 2] -> [max_frames, J*2]

        # 4. Convert Gloss string to Long Tensor indices
        gloss_str = self.glosses[idx]
        label = [self.vocab.get(word, self.vocab.get('<unk>')) for word in gloss_str.split()]
        y = torch.tensor(label, dtype=torch.long)

        return x, y

def basic_collate_fn(batch):
    """
    Collate function for BasicPoseDataset to be used with a DataLoader.

    This function takes a batch of samples (as produced by __getitem__)
    and prepares them for input into a model. It handles stacking pose tensors,
    padding label tensors (for sentence targets), and computing label lengths.

    Args:
        batch: List of tuples (x, y), where:
            - x: Tensor of shape [max_frames, features]
            - y: 1D tensor of gloss indices (variable length, not padded)

    Returns:
        poses_batched: Tensor of shape [batch_size, max_frames, features]
        labels_padded: LongTensor of shape [batch_size, max_seq_len] (padded with 0)
        label_lengths: LongTensor of original label lengths per sample (for CTC loss)
    """
    # batch is a list of (x, y) tuples
    poses, labels = zip(*batch)
    
    # Since we padded x in the dataset, we can use torch.stack
    # Shape: [Batch, max_frames, Features]
    poses_batched = torch.stack(poses)
    
    # Labels have different sentence lengths, so we must pad them
    # Shape: [Batch, Max_Label_Length]
    labels_padded = pad_sequence(labels, batch_first=True, padding_value=0)
    
    # Calculate label lengths for CTC Loss
    label_lengths = torch.tensor([len(l) for l in labels], dtype=torch.long)
    
    return poses_batched, labels_padded, label_lengths