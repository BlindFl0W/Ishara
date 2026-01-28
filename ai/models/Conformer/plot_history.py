"""
Plotting utility for training history visualization.
Creates plots for loss, accuracy, and WER metrics for both training and validation sets.
"""
import matplotlib.pyplot as plt
import numpy as np
import os
from typing import Dict, List, Optional


def plot_history(history: Dict[str, List[float]], save_path: Optional[str] = None, show_plot: bool = True):
    """
    Plot training history with loss, accuracy, and WER metrics.
    
    Args:
        history: Dictionary containing training history with keys:
            - 'train_loss': List of training losses per epoch
            - 'train_acc': List of training accuracies per epoch
            - 'train_wer': List of training WER per epoch
            - 'val_loss': List of validation losses per epoch
            - 'val_acc': List of validation accuracies per epoch
            - 'val_wer': List of validation WER per epoch
        save_path: Optional path to save the plot. If None, plot is not saved.
        show_plot: Whether to display the plot (default: True)
    """
    epochs = range(1, len(history['train_loss']) + 1)
    
    # Create figure with subplots
    fig, axes = plt.subplots(1, 3, figsize=(18, 5))
    
    # Plot 1: Loss
    ax1 = axes[0]
    ax1.plot(epochs, history['train_loss'], 'b-', label='Train Loss', linewidth=2, marker='o', markersize=4)
    ax1.plot(epochs, history['val_loss'], 'r-', label='Val Loss', linewidth=2, marker='s', markersize=4)
    ax1.set_xlabel('Epoch', fontsize=12, fontweight='bold')
    ax1.set_ylabel('Loss', fontsize=12, fontweight='bold')
    ax1.set_title('Training and Validation Loss', fontsize=14, fontweight='bold')
    ax1.legend(fontsize=10)
    ax1.grid(True, alpha=0.3)
    ax1.set_xlim([1, len(epochs)])
    
    # Plot 2: Accuracy
    ax2 = axes[1]
    ax2.plot(epochs, history['train_acc'], 'b-', label='Train Acc', linewidth=2, marker='o', markersize=4)
    ax2.plot(epochs, history['val_acc'], 'r-', label='Val Acc', linewidth=2, marker='s', markersize=4)
    ax2.set_xlabel('Epoch', fontsize=12, fontweight='bold')
    ax2.set_ylabel('Accuracy (%)', fontsize=12, fontweight='bold')
    ax2.set_title('Training and Validation Accuracy', fontsize=14, fontweight='bold')
    ax2.legend(fontsize=10)
    ax2.grid(True, alpha=0.3)
    ax2.set_xlim([1, len(epochs)])
    
    # Plot 3: WER
    ax3 = axes[2]
    ax3.plot(epochs, history['train_wer'], 'b-', label='Train WER', linewidth=2, marker='o', markersize=4)
    ax3.plot(epochs, history['val_wer'], 'r-', label='Val WER', linewidth=2, marker='s', markersize=4)
    ax3.set_xlabel('Epoch', fontsize=12, fontweight='bold')
    ax3.set_ylabel('Word Error Rate', fontsize=12, fontweight='bold')
    ax3.set_title('Training and Validation WER', fontsize=14, fontweight='bold')
    ax3.legend(fontsize=10)
    ax3.grid(True, alpha=0.3)
    ax3.set_xlim([1, len(epochs)])
    
    plt.tight_layout()
    
    # Save plot if path is provided
    if save_path:
        os.makedirs(os.path.dirname(save_path) if os.path.dirname(save_path) else '.', exist_ok=True)
        plt.savefig(save_path, dpi=300, bbox_inches='tight')
        print(f"Plot saved to {save_path}")
    
    # Show plot
    if show_plot:
        plt.show()
    else:
        plt.close()


def plot_history_separate(history: Dict[str, List[float]], save_dir: Optional[str] = None, show_plot: bool = True):
    """
    Plot training history with separate figures for each metric.
    
    Args:
        history: Dictionary containing training history
        save_dir: Optional directory to save the plots. If None, plots are not saved.
        show_plot: Whether to display the plots (default: True)
    """
    epochs = range(1, len(history['train_loss']) + 1)
    
    # Create separate figures for each metric
    metrics = [
        ('loss', 'Loss', 'Loss', history['train_loss'], history['val_loss']),
        ('acc', 'Accuracy', 'Accuracy (%)', history['train_acc'], history['val_acc']),
        ('wer', 'WER', 'Word Error Rate', history['train_wer'], history['val_wer'])
    ]
    
    for metric_key, title, ylabel, train_values, val_values in metrics:
        fig, ax = plt.subplots(1, 1, figsize=(8, 6))
        
        ax.plot(epochs, train_values, 'b-', label=f'Train {title}', linewidth=2, marker='o', markersize=5)
        ax.plot(epochs, val_values, 'r-', label=f'Val {title}', linewidth=2, marker='s', markersize=5)
        ax.set_xlabel('Epoch', fontsize=12, fontweight='bold')
        ax.set_ylabel(ylabel, fontsize=12, fontweight='bold')
        ax.set_title(f'Training and Validation {title}', fontsize=14, fontweight='bold')
        ax.legend(fontsize=11)
        ax.grid(True, alpha=0.3)
        ax.set_xlim([1, len(epochs)])
        
        plt.tight_layout()
        
        # Save plot if directory is provided
        if save_dir:
            os.makedirs(save_dir, exist_ok=True)
            save_path = os.path.join(save_dir, f'{metric_key}_history.png')
            plt.savefig(save_path, dpi=300, bbox_inches='tight')
            print(f"Plot saved to {save_path}")
        
        # Show plot
        if show_plot:
            plt.show()
        else:
            plt.close()


def plot_history_from_checkpoint(checkpoint_path: str, save_path: Optional[str] = None, show_plot: bool = True):
    """
    Load history from a checkpoint file and plot it.
    
    Args:
        checkpoint_path: Path to the checkpoint file (.pt file)
        save_path: Optional path to save the plot. If None, plot is not saved.
        show_plot: Whether to display the plot (default: True)
    """
    import torch
    
    checkpoint = torch.load(checkpoint_path, map_location='cpu')
    
    if 'history' in checkpoint:
        history = checkpoint['history']
        plot_history(history, save_path=save_path, show_plot=show_plot)
    else:
        print(f"Warning: No 'history' key found in checkpoint {checkpoint_path}")
        print(f"Available keys: {checkpoint.keys()}")


def print_history_summary(history: Dict[str, List[float]]):
    """
    Print a summary of the training history.
    
    Args:
        history: Dictionary containing training history
    """
    print("\n" + "="*60)
    print("TRAINING HISTORY SUMMARY")
    print("="*60)
    
    num_epochs = len(history['train_loss'])
    print(f"\nTotal Epochs: {num_epochs}\n")
    
    # Find best epochs
    best_train_loss_epoch = np.argmin(history['train_loss']) + 1
    best_val_loss_epoch = np.argmin(history['val_loss']) + 1
    best_train_acc_epoch = np.argmax(history['train_acc']) + 1
    best_val_acc_epoch = np.argmax(history['val_acc']) + 1
    best_train_wer_epoch = np.argmin(history['train_wer']) + 1
    best_val_wer_epoch = np.argmin(history['val_wer']) + 1
    
    print("Training Metrics:")
    print(f"  Loss:   {history['train_loss'][-1]:.4f} (best: {history['train_loss'][best_train_loss_epoch-1]:.4f} at epoch {best_train_loss_epoch})")
    print(f"  Acc:    {history['train_acc'][-1]:.2f}% (best: {history['train_acc'][best_train_acc_epoch-1]:.2f}% at epoch {best_train_acc_epoch})")
    print(f"  WER:    {history['train_wer'][-1]:.4f} (best: {history['train_wer'][best_train_wer_epoch-1]:.4f} at epoch {best_train_wer_epoch})")
    
    print("\nValidation Metrics:")
    print(f"  Loss:   {history['val_loss'][-1]:.4f} (best: {history['val_loss'][best_val_loss_epoch-1]:.4f} at epoch {best_val_loss_epoch})")
    print(f"  Acc:    {history['val_acc'][-1]:.2f}% (best: {history['val_acc'][best_val_acc_epoch-1]:.2f}% at epoch {best_val_acc_epoch})")
    print(f"  WER:    {history['val_wer'][-1]:.4f} (best: {history['val_wer'][best_val_wer_epoch-1]:.4f} at epoch {best_val_wer_epoch})")
    
    print("\n" + "="*60 + "\n")



