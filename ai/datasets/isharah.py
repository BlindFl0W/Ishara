from torch.utils.data import Dataset
from typing import Literal, Optional, Callable
import random
import os
from glob import glob
from PIL import Image
import torch
from torchvision import transforms


class IsharahDataset(Dataset):

    def __init__(self, path: str = "/kaggle/input/isharah500", mode: Literal['train', 'val', 'test'] = 'train', test_type: Literal['general', 'SI', 'US'] = 'SI', random_split: bool = False, seed: int = 0, transform: Optional[Callable] = None):

        self.path = path
        self.mode = mode
        self.test_type = test_type
        self.random_split = random_split
        if self.random_split:
            self.seed = seed
        else: self.seed = 0
        
        # Transform to apply to each frame (default: ToTensor)
        # If None, defaults to ToTensor. If provided, should include ToTensor if needed.
        self.transform = transform if transform is not None else transforms.ToTensor()

        self._load_annotations()
        self._set_signers_and_sentances()
        self._set_target_records()

    def _load_annotations(self):
        self.annotations = []
        for file in os.listdir(os.path.join(self.path, 'Annotations', 'Annotations', 'SI')):
            with open(os.path.join(self.path, 'Annotations', 'Annotations', 'SI', file), 'r') as f:
                # skip line
                next(f)
                for line in f:
                    _id, gloss, text = line.strip().split('|')
                    signer_id, sentance_id = _id.split('_')
                    self.annotations.append(tuple([signer_id, sentance_id, gloss, text]))
        self.annotations = sorted(self.annotations)

    
    def _set_signers_and_sentances(self):
        all_signers = [f'{i:02d}' for i in range(15)]
        all_sentances = [f'{i:04d}' for i in range(1, 501)]
        
        if self.test_type == 'SI':
            self.train_sentances = self.val_sentances = self.test_sentances = all_sentances
            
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
                self.train_sentances = all_sentances[:400]
                self.val_sentances = all_sentances[400:451]
                self.test_sentances = all_sentances[451:]
            else:
                random.seed(self.seed)
                shuffled_sentances = all_sentances.copy()
                random.shuffle(shuffled_sentances)
                self.train_sentances = shuffled_sentances[:400]
                self.val_sentances = shuffled_sentances[400:451]
                self.test_sentances = shuffled_sentances[451:]

        elif self.test_type == 'general':
            # TODO
            raise NotImplementedError("'general' test_type is not yet implemented")

    def _set_target_records(self):
        self.target_records = []
        if self.mode == 'train':
            for record in self.annotations:
                signer_id, sentance_id, _, _ = record
                if signer_id in self.train_signers and sentance_id in self.train_sentances:
                    self.target_records.append(record)
        elif self.mode == 'val':
            for record in self.annotations:
                signer_id, sentance_id, _, _ = record
                if signer_id in self.val_signers and sentance_id in self.val_sentances:
                    self.target_records.append(record)
        elif self.mode == 'test':
            for record in self.annotations:
                signer_id, sentance_id, _, _ = record
                if signer_id in self.test_signers and sentance_id in self.test_sentances:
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
        return len(self.target_records)
        
    def __getitem__(self, idx: int):
        record = self.target_records[idx]
        signer_id, sentance_id, gloss, text = record
        video_path = os.path.join(self.path, signer_id, signer_id, signer_id + '_' + sentance_id)
        frames = self._load_video(video_path)
        return frames, gloss, text