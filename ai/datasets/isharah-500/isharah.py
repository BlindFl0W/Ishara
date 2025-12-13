"""
Utilities for loading the Isharah continuous sign language dataset.

Implements a PyTorch `Dataset` that follows the protocols described in
the Isharah paper: https://arxiv.org/abs/2506.03615.
"""

import os
import random
from glob import glob
from typing import Callable, Literal, Optional

import torch
from PIL import Image
from torch.utils.data import Dataset
from torchvision import transforms


class IsharahDataset(Dataset):
    """
    PyTorch dataset for the Isharah continuous sign language corpus
    introduced in the Isharah research paper: https://arxiv.org/abs/2506.03615
    """

    def __init__(
        self,
        path: str = "/kaggle/input/isharah500",
        mode: Literal['train', 'val', 'test'] = 'train',
        test_type: Literal['general', 'SI', 'US'] = 'SI',
        random_split: bool = False,
        seed: int = 0,
        transform: Optional[Callable] = None,
        load_video: bool = True
    ):
        """
        Args:
            path: Root directory of the Isharah dataset.
            mode: One of 'train', 'val', or 'test'.
            test_type: Evaluation protocol ('general', 'SI', 'US').
            random_split: Whether to shuffle signers/sentences.
            seed: Seed used when random_split is True.
            transform: Transform applied per frame. Defaults to ToTensor.
            load_video: Whether to load the video frames into memory. Defaults to True.
        """
        self.path = path
        self.mode = mode
        self.test_type = test_type
        self.random_split = random_split
        if self.random_split:
            self.seed = seed
        else:
            self.seed = 0

        # Transform to apply to each frame (default: ToTensor)
        # If None, defaults to ToTensor. If provided, should include ToTensor if needed.
        self.transform = transform if transform is not None else transforms.ToTensor()
        self.load_video = load_video
        self._load_annotations()
        self._set_signers_and_sentences()
        self._set_target_records()

    def _load_annotations(self):
        """Read the Isharah annotation files and cache them in memory."""
        self.annotations = []
        for file in os.listdir(os.path.join(self.path, 'Annotations', 'Annotations', 'SI')):
            with open(os.path.join(self.path, 'Annotations', 'Annotations', 'SI', file), 'r') as f:
                # skip line
                next(f)
                for line in f:
                    _id, gloss, text = line.strip().split('|')
                    signer_id, sentence_id = _id.split('_')
                    self.annotations.append(tuple([signer_id, sentence_id, gloss, text]))
        self.annotations = sorted(self.annotations)


    def _set_signers_and_sentences(self):
        """Configure signer/sentence splits according to the chosen protocol."""
        all_signers = [f'{i:02d}' for i in range(15)]
        all_sentences = [f'{i:04d}' for i in range(1, 501)]
        
        if self.test_type == 'SI':
            self.train_sentences = self.val_sentences = self.test_sentences = all_sentences
            
            if not self.random_split:
                self.train_signers = ['06', '07', '01', '00', '14', '09', '03', '05', '13', '04']
                self.val_signers = ['02']
                self.test_signers = ['12', '08', '11', '10']
            else:
                random.seed(self.seed)
                shuffled_signers = all_signers.copy()
                random.shuffle(shuffled_signers)
                self.train_signers = shuffled_signers[:10]
                self.val_signers = shuffled_signers[10:11]
                self.test_signers = shuffled_signers[11:15]
                
        elif self.test_type == 'US':
            self.train_signers = self.val_signers = self.test_signers = all_signers
            
            if not self.random_split:
                self.train_sentences = all_sentences[:400]
                self.val_sentences = all_sentences[400:450]
                self.test_sentences = all_sentences[450:]
            else:
                random.seed(self.seed)
                shuffled_sentences = all_sentences.copy()
                random.shuffle(shuffled_sentences)
                self.train_sentences = shuffled_sentences[:400]
                self.val_sentences = shuffled_sentences[400:450]
                self.test_sentences = shuffled_sentences[450:]

        elif self.test_type == 'general':
            # TODO
            raise NotImplementedError("'general' test_type is not yet implemented")

    def _set_target_records(self):
        """Filter annotations down to the records that belong to the active split."""
        self.target_records = []
        if self.mode == 'train':
            for record in self.annotations:
                signer_id, sentence_id, _, _ = record
                if signer_id in self.train_signers and sentence_id in self.train_sentences:
                    self.target_records.append(record)
        elif self.mode == 'val':
            for record in self.annotations:
                signer_id, sentence_id, _, _ = record
                if signer_id in self.val_signers and sentence_id in self.val_sentences:
                    self.target_records.append(record)
        elif self.mode == 'test':
            for record in self.annotations:
                signer_id, sentence_id, _, _ = record
                if signer_id in self.test_signers and sentence_id in self.test_sentences:
                    self.target_records.append(record)

    def _load_video(self, video_path: str) -> torch.Tensor:
        """
        Load video frames and return as tensor.
        Returns tensor of shape (T, C, H, W) where T is number of frames.
        Transforms are applied per-frame, then frames are stacked.
        """
        frames_paths = sorted(glob(os.path.join(video_path, "*.jpg")))
        # TODO: Implement Sampling
        frames = []
        for p in frames_paths:
            img = Image.open(p).convert('RGB')
            # Apply transform (e.g., ToTensor converts PIL to tensor)
            # Transform should output tensor of shape (C, H, W)
            frame_tensor = self.transform(img)
            frames.append(frame_tensor)
        # Stack frames: (T, C, H, W)
        return torch.stack(frames)
                
    def __len__(self):
        """Number of samples available in the selected split."""
        return len(self.target_records)

    def __getitem__(self, idx: int):
        """Retrieve frames, gloss, and text for a specific record index."""
        record = self.target_records[idx]
        signer_id, sentence_id, gloss, text = record
        video_path = os.path.join(self.path, signer_id, signer_id, signer_id + '_' + sentence_id)
        if self.load_video:
            frames = self._load_video(video_path)
        else:
            frames = None
        return frames, gloss, text