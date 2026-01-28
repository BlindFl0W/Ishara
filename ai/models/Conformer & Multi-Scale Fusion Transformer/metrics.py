"""
Word Error Rate (WER) metric for sign language recognition.
WER is calculated using the Levenshtein distance between predicted and reference sequences.

FIX: Updated to use label_lengths instead of filtering by pad_id
     This properly handles the case where blank_id (0) and pad value (0) are the same
"""
import torch


def ctc_greedy_decode(predictions: torch.Tensor, blank_id: int = 0):
    """
    Greedy CTC decoding: argmax -> remove duplicates -> remove blanks.
    
    Args:
        predictions: Tensor of shape (Batch, Time, Classes) with logits or probabilities
        blank_id: ID of the blank token (default: 0)
    
    Returns:
        List of decoded sequences, each as a list of token IDs
    """
    # Get argmax predictions: (Batch, Time)
    preds = torch.argmax(predictions, dim=2)
    
    decoded_sequences = []
    for i in range(preds.size(0)):
        # Remove consecutive duplicates
        p = preds[i].unique_consecutive()
        # Remove blank tokens (CTC blank = 0)
        decoded = p[p != blank_id].tolist()
        decoded_sequences.append(decoded)
    
    return decoded_sequences


def levenshtein_distance(ref: list, hyp: list) -> tuple[int, int, int]:
    """
    Calculate Levenshtein distance between reference and hypothesis sequences.
    Returns (substitutions, insertions, deletions).
    
    Args:
        ref: Reference sequence (list of tokens)
        hyp: Hypothesis sequence (list of tokens)
    
    Returns:
        Tuple of (substitutions, insertions, deletions)
    """
    if len(ref) == 0:
        return (0, len(hyp), 0)
    if len(hyp) == 0:
        return (0, 0, len(ref))
    
    # Create DP table
    dp = [[0] * (len(hyp) + 1) for _ in range(len(ref) + 1)]
    
    # Initialize first row and column
    for i in range(len(ref) + 1):
        dp[i][0] = i
    for j in range(len(hyp) + 1):
        dp[0][j] = j
    
    # Fill DP table
    for i in range(1, len(ref) + 1):
        for j in range(1, len(hyp) + 1):
            if ref[i-1] == hyp[j-1]:
                dp[i][j] = dp[i-1][j-1]
            else:
                dp[i][j] = min(
                    dp[i-1][j] + 1,      # deletion
                    dp[i][j-1] + 1,      # insertion
                    dp[i-1][j-1] + 1     # substitution
                )
    
    # Backtrack to count operations
    i, j = len(ref), len(hyp)
    substitutions = 0
    insertions = 0
    deletions = 0
    
    while i > 0 or j > 0:
        if i > 0 and j > 0 and ref[i-1] == hyp[j-1]:
            i -= 1
            j -= 1
        elif i > 0 and j > 0 and dp[i][j] == dp[i-1][j-1] + 1:
            substitutions += 1
            i -= 1
            j -= 1
        elif j > 0 and dp[i][j] == dp[i][j-1] + 1:
            insertions += 1
            j -= 1
        else:
            deletions += 1
            i -= 1
    
    return (substitutions, insertions, deletions)


def calculate_wer(predictions: torch.Tensor, labels: torch.Tensor, label_lengths: torch.Tensor, blank_id: int = 0) -> dict:
    """
    Calculate Word Error Rate (WER) for a batch of predictions.
    
    FIX: Now uses label_lengths to extract true labels instead of filtering by pad_id.
         This correctly handles the vocabulary where words start at index 1.
    
    Args:
        predictions: Tensor of shape (Batch, Time, Classes) with logits
        labels: Tensor of shape (Batch, MaxSeqLen) with padded label sequences
        label_lengths: Tensor of shape (Batch,) with actual length of each label
        blank_id: ID of the CTC blank token (default: 0)
    
    Returns:
        Dictionary with WER metrics:
        - wer: Word Error Rate (0-1, lower is better)
        - total_words: Total number of words in references
        - total_errors: Total number of errors (substitutions + insertions + deletions)
        - total_substitutions: Total substitutions
        - total_insertions: Total insertions
        - total_deletions: Total deletions
    """
    # Decode predictions using CTC greedy decoding
    decoded_preds = ctc_greedy_decode(predictions, blank_id=blank_id)
    
    # FIX: Extract true labels using label_lengths (not by filtering pad values)
    # This is the correct way since we know exactly how long each label is
    decoded_labels = []
    for i in range(labels.size(0)):
        length = label_lengths[i].item()
        label = labels[i][:length].tolist()  # Get only the actual label, ignore padding
        decoded_labels.append(label)
    
    # Calculate WER for each sequence
    total_words = 0
    total_errors = 0
    total_substitutions = 0
    total_insertions = 0
    total_deletions = 0
    
    for ref, hyp in zip(decoded_labels, decoded_preds):
        if len(ref) == 0:
            # Empty reference: all hypothesis words are insertions
            total_insertions += len(hyp)
            total_errors += len(hyp)
        else:
            total_words += len(ref)
            subs, ins, dels = levenshtein_distance(ref, hyp)
            total_substitutions += subs
            total_insertions += ins
            total_deletions += dels
            total_errors += (subs + ins + dels)
    
    # Calculate WER
    wer = total_errors / total_words if total_words > 0 else 1.0
    
    return {
        'wer': wer,
        'total_words': total_words,
        'total_errors': total_errors,
        'total_substitutions': total_substitutions,
        'total_insertions': total_insertions,
        'total_deletions': total_deletions
    }

