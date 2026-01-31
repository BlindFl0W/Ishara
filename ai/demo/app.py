"""
Ishara - Arabic Sign Language Recognition Demo
===============================================
A Streamlit app for recognizing Arabic Sign Language from video input.
"""

import streamlit as st
import torch
import numpy as np
import cv2
import tempfile
import mediapipe as mp
import subprocess
import shutil
from pathlib import Path

# Import local modules
from models import SignLanguageConformer, GlossToTextTransformer, Vocabulary
from preprocessing import extract_landmarks_from_frame, smart_interpolate

# =============================================================================
# Configuration
# =============================================================================

ASSETS_DIR = Path(__file__).parent / "assets"
CONFORMER_PATH = ASSETS_DIR / "signlanguageconformer.pt"
TRANSLATOR_PATH = ASSETS_DIR / "glosstotexttransformer.pth"
TRAIN_DATA_PATH = ASSETS_DIR / "train.txt"

DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")

# Model hyperparameters (must match training)
INPUT_DIM = 130  # 65 landmarks * 2 (x, y)
D_MODEL = 256
NUM_HEADS = 8
NUM_LAYERS = 4


# =============================================================================
# Data Loading & Model Initialization
# =============================================================================

@st.cache_data
def load_vocabulary():
    """Load vocabularies from training data.
    
    Two separate vocabularies are built to match training notebooks:
    
    1. CONFORMER (CTC-style): Index 0=blank, 1-N=words (order of first appearance), N+1=<unk>
    2. TRANSFORMER: Uses Vocabulary class with <PAD>=0, <SOS>=1, <EOS>=2, <UNK>=3, words=4+
    
    Returns:
        tuple: (conformer_idx2word, conformer_vocab_size, gloss_vocab, text_vocab)
    """
    # =================================================================
    # CONFORMER Vocabulary (CTC-style, like in training notebook)
    # =================================================================
    # Build vocab in ORDER OF FIRST APPEARANCE (not sorted!)
    conformer_vocab_list = []
    
    with open(TRAIN_DATA_PATH, "r", encoding="utf-8") as f:
        lines = f.readlines()[1:]  # Skip header
        
    for line in lines:
        parts = line.strip().split("|")
        if len(parts) >= 3:
            gloss = parts[1]
            for word in gloss.split():
                if word not in conformer_vocab_list:
                    conformer_vocab_list.append(word)
    
    # Build vocab_dict exactly like notebook
    conformer_word2idx = {}
    for i, word in enumerate(conformer_vocab_list):
        conformer_word2idx[word] = i + 1  # Words get indices 1, 2, 3, ...
    conformer_word2idx["<unk>"] = len(conformer_vocab_list) + 1
    
    # Inverse mapping for CTC decoding
    conformer_idx2word = {v: k for k, v in conformer_word2idx.items()}
    conformer_idx2word[0] = "<blank>"  # CTC blank token
    
    conformer_vocab_size = len(conformer_vocab_list)
    
    # =================================================================
    # TRANSFORMER Vocabulary (like in gloss-to-text-translator notebook)
    # =================================================================
    gloss_vocab = Vocabulary("gloss")  # For translator encoder
    text_vocab = Vocabulary("text")    # For translator decoder
    
    with open(TRAIN_DATA_PATH, "r", encoding="utf-8") as f:
        lines = f.readlines()[1:]  # Skip header
        
    for line in lines:
        parts = line.strip().split("|")
        if len(parts) >= 3:
            gloss, text = parts[1], parts[2]
            gloss_vocab.add_sentence(gloss)
            text_vocab.add_sentence(text)
    
    return conformer_idx2word, conformer_vocab_size, gloss_vocab, text_vocab


@st.cache_resource
def load_models():
    """Load the SignLanguageConformer and GlossToTextTransformer models."""
    conformer_idx2word, conformer_vocab_size, gloss_vocab, text_vocab = load_vocabulary()
    
    # Load Conformer (CTC-style vocab: vocab_size = number of words, model adds +2 for blank/unk)
    conformer = SignLanguageConformer(
        vocab_size=conformer_vocab_size,
        input_dim=INPUT_DIM,
        d_model=D_MODEL,
        num_heads=NUM_HEADS,
        num_layers=NUM_LAYERS
    ).to(DEVICE)
    
    conformer_state = torch.load(CONFORMER_PATH, map_location=DEVICE, weights_only=False)
    conformer.load_state_dict(conformer_state["model_state_dict"])
    conformer.eval()
    
    # Load Translator (uses Vocabulary class with <PAD>=0, <SOS>=1, <EOS>=2, <UNK>=3)
    translator = GlossToTextTransformer(
        gloss_vocab_size=gloss_vocab.n_words,
        text_vocab_size=text_vocab.n_words,
        d_model=256,
        nhead=4,
        num_layers=1
    ).to(DEVICE)
    
    translator_state = torch.load(TRANSLATOR_PATH, map_location=DEVICE, weights_only=False)
    translator.load_state_dict(translator_state)  # Direct state dict (no nested key)
    translator.eval()
    
    return conformer, translator, conformer_idx2word, gloss_vocab, text_vocab


# =============================================================================
# Video Processing
# =============================================================================

def extract_features_from_video(video_path: str, progress_callback=None) -> np.ndarray:
    """
    Extract pose landmarks from all frames of a video.
    
    Args:
        video_path: Path to the video file
        progress_callback: Optional callback for progress updates
        
    Returns:
        np.ndarray of shape (T, 130) with (x, y) coordinates for 65 landmarks
    """
    cap = cv2.VideoCapture(video_path)
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    
    mp_holistic = mp.solutions.holistic
    holistic = mp_holistic.Holistic(
        static_image_mode=False, 
        model_complexity=1, 
        smooth_landmarks=True, 
        min_detection_confidence=0.3, 
        min_tracking_confidence=0.4
    )
    
    all_landmarks = []
    frame_idx = 0
    
    while cap.isOpened():
        ret, frame = cap.read()
        if not ret:
            break
            
        # Convert BGR to RGB
        frame_rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        
        # Extract landmarks (258 features: pose + hands)
        landmarks = extract_landmarks_from_frame(frame_rgb, holistic)
        all_landmarks.append(landmarks)
        
        frame_idx += 1
        if progress_callback:
            progress_callback(frame_idx / total_frames)
    
    cap.release()
    holistic.close()
    
    # Apply smart interpolation for missing hand data (on 258-dim features)
    landmarks_array = smart_interpolate(np.array(all_landmarks))
    
    # Extract only the 65 key landmarks (x, y) = 130 features
    all_features = [extract_key_features(lm) for lm in landmarks_array]
    
    return np.array(all_features)


def extract_key_features(landmarks: np.ndarray) -> np.ndarray:
    """
    Extract 130 features (65 landmarks * 2 coords) from the full 258-dim vector.
    
    Selected landmarks:
    - Pose: 23 upper body landmarks (shoulders, elbows, wrists, etc.)
    - Left Hand: 21 landmarks
    - Right Hand: 21 landmarks
    Total: 65 landmarks * 2 (x, y) = 130 features
    """
    # Pose landmarks (33 * 4 = 132) - extract x, y for indices 0-22 (upper body)
    pose_full = landmarks[:132].reshape(33, 4)
    upper_body_indices = list(range(0, 23))  # 23 upper body landmarks
    pose_xy = pose_full[upper_body_indices, :2].flatten()  # 23 * 2 = 46
    
    # Left hand (63 features: 21 * 3) - extract x, y
    lh_full = landmarks[132:195].reshape(21, 3)
    lh_xy = lh_full[:, :2].flatten()  # 21 * 2 = 42
    
    # Right hand (63 features: 21 * 3) - extract x, y
    rh_full = landmarks[195:258].reshape(21, 3)
    rh_xy = rh_full[:, :2].flatten()  # 21 * 2 = 42
    
    # Total: 46 + 42 + 42 = 130
    return np.concatenate([pose_xy, lh_xy, rh_xy])


def create_landmark_video(video_path: str, features: np.ndarray) -> str:
    """
    Create a video with skeleton landmarks overlay and replace the original.
    
    The 130 features are structured as:
    - Pose (23 upper body landmarks): indices 0-45 (x, y pairs)
    - Left Hand (21 landmarks): indices 46-87 (x, y pairs)
    - Right Hand (21 landmarks): indices 88-129 (x, y pairs)
    
    Args:
        video_path: Path to the original video file
        features: np.ndarray of shape (T, 130) with (x, y) coordinates
        
    Returns:
        Path to the new video with landmarks (browser-compatible H.264)
    """
    cap = cv2.VideoCapture(video_path)
    
    # Get video properties
    fps = cap.get(cv2.CAP_PROP_FPS)
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    
    # Create temporary output path for initial video
    temp_output = video_path.replace('.mp4', '_landmarks_temp.mp4')
    final_output = video_path.replace('.mp4', '_landmarks.mp4')
    
    # Write with mp4v first (then convert to H.264 for browser compatibility)
    fourcc = cv2.VideoWriter_fourcc(*'mp4v')
    out = cv2.VideoWriter(temp_output, fourcc, fps, (width, height))
    
    frame_idx = 0
    while cap.isOpened():
        ret, frame = cap.read()
        if not ret:
            break
        
        # Draw landmarks if we have features for this frame
        if frame_idx < len(features):
            feats = features[frame_idx]
            
            # Draw Pose landmarks (Blue) - 23 landmarks, indices 0-45 (pairs of x,y)
            for j in range(0, 46, 2):
                x, y = feats[j], feats[j + 1]
                if x > 0 and y > 0:
                    cv2.circle(frame, (int(x * width), int(y * height)), 2, (255, 0, 0), -1)
            
            # Draw Left Hand landmarks (Green) - 21 landmarks, indices 46-87
            for j in range(46, 88, 2):
                x, y = feats[j], feats[j + 1]
                if x > 0 and y > 0:
                    cv2.circle(frame, (int(x * width), int(y * height)), 1, (0, 255, 0), -1)
            
            # Draw Right Hand landmarks (Red) - 21 landmarks, indices 88-129
            for j in range(88, 130, 2):
                x, y = feats[j], feats[j + 1]
                if x > 0 and y > 0:
                    cv2.circle(frame, (int(x * width), int(y * height)), 1, (0, 0, 255), -1)
        
        out.write(frame)
        frame_idx += 1
    
    cap.release()
    out.release()
    
    # Convert to H.264 for browser compatibility using ffmpeg
    try:
        # Check if ffmpeg is available
        ffmpeg_path = shutil.which('ffmpeg')
        if ffmpeg_path:
            subprocess.run([
                'ffmpeg', '-y',
                '-i', temp_output,
                '-c:v', 'libx264',
                '-preset', 'fast',
                '-crf', '23',
                '-pix_fmt', 'yuv420p',  # Required for browser compatibility
                '-movflags', '+faststart',  # Enable progressive loading
                final_output
            ], check=True, capture_output=True)
            
            # Remove temp file and replace original
            Path(temp_output).unlink(missing_ok=True)
            
            # Replace original video with landmark video
            Path(video_path).unlink(missing_ok=True)
            shutil.move(final_output, video_path)
        else:
            # ffmpeg not available, just use the mp4v version
            Path(video_path).unlink(missing_ok=True)
            shutil.move(temp_output, video_path)
    except Exception as e:
        # If ffmpeg fails, fall back to the mp4v version
        print(f"Warning: H.264 encoding failed ({e}), using mp4v fallback")
        Path(final_output).unlink(missing_ok=True)
        Path(video_path).unlink(missing_ok=True)
        shutil.move(temp_output, video_path)
    
    return video_path


# =============================================================================
# Inference
# =============================================================================

def ctc_greedy_decode(logits: torch.Tensor, idx2word: dict) -> str:
    """
    Perform CTC greedy decoding on model output.
    
    Args:
        logits: Model output of shape (1, T, vocab_size)
        idx2word: Dictionary mapping indices to words (CTC-style: 0=blank, 1-N=words, N+1=unk)
        
    Returns:
        Decoded gloss string
    """
    # Get most likely tokens
    predictions = logits.argmax(dim=-1).squeeze(0)  # (T,)
    
    # CTC decoding: remove blanks (index 0) and consecutive duplicates
    decoded_indices = []
    prev_token = 0  # Blank token
    
    for token in predictions.tolist():
        if token != prev_token and token != 0:  # Not blank and not duplicate
            decoded_indices.append(token)
        prev_token = token
    
    # Convert indices to words using CTC vocabulary
    words = []
    for idx in decoded_indices:
        word = idx2word.get(idx, "<unk>")
        if word not in ["<blank>", "<unk>"]:
            words.append(word)
    
    return " ".join(words)


def translate_gloss_to_text(
    gloss: str, 
    model: GlossToTextTransformer, 
    gloss_vocab: Vocabulary, 
    text_vocab: Vocabulary,
    max_len: int = 50
) -> str:
    """
    Translate gloss sequence to natural text using the transformer.
    
    Args:
        gloss: Space-separated gloss string
        model: GlossToTextTransformer model
        gloss_vocab: Source vocabulary
        text_vocab: Target vocabulary
        max_len: Maximum output length
        
    Returns:
        Translated Arabic text
    """
    # Tokenize input gloss
    src_tokens = gloss_vocab.tokenize_encoder(gloss)
    src_tensor = torch.tensor([src_tokens], device=DEVICE)
    
    # Start with SOS token
    tgt_tokens = [text_vocab.word2index["<SOS>"]]
    
    for _ in range(max_len):
        tgt_tensor = torch.tensor([tgt_tokens], device=DEVICE)
        
        with torch.no_grad():
            output = model(src_tensor, tgt_tensor)
        
        # Get next token prediction
        next_token = output[0, -1, :].argmax().item()
        tgt_tokens.append(next_token)
        
        # Stop if EOS
        if next_token == text_vocab.word2index["<EOS>"]:
            break
    
    # Decode tokens to text
    words = []
    for idx in tgt_tokens[1:]:  # Skip SOS
        word = text_vocab.index2word.get(idx, "")
        if word and word not in ["<PAD>", "<SOS>", "<EOS>", "<UNK>"]:
            words.append(word)
    
    return " ".join(words)


# =============================================================================
# Streamlit UI
# =============================================================================

def main():
    # Page config
    st.set_page_config(
        page_title="Ishara Demo",
        page_icon=str(ASSETS_DIR / "favicon.svg"),
        layout="wide",
        initial_sidebar_state="collapsed"
    )
    
    # Load fonts and icons
    st.markdown('''
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800&family=Tajawal:wght@400;500;700;800&display=swap" rel="stylesheet">
    ''', unsafe_allow_html=True)
    
    # Clean CSS
    st.markdown("""
    <style>
    :root {
        --bg-primary: #0a0a0f;
        --bg-card: rgba(20, 20, 30, 0.8);
        --accent: #6366f1;
        --accent-light: #818cf8;
        --text-primary: #f1f5f9;
        --text-secondary: #94a3b8;
        --text-muted: #64748b;
        --border: rgba(100, 116, 139, 0.2);
    }
    
    /* Base */
    .main, .stApp, [data-testid="stAppViewContainer"] {
        background: var(--bg-primary);
    }
    
    [data-testid="stHeader"] {
        background: transparent;
    }
    
    [data-testid="stSidebar"] {
        background: var(--bg-primary);
        border-right: 1px solid var(--border);
    }
    
    [data-testid="stSidebar"] [data-testid="stMarkdownContainer"] {
        color: var(--text-secondary);
    }
    
    /* Typography */
    * {
        font-family: 'Outfit', -apple-system, BlinkMacSystemFont, sans-serif;
    }
    
    h1, h2, h3, h4 {
        font-family: 'Outfit', sans-serif;
        font-weight: 600;
        color: var(--text-primary);
    }
    
    p, span, div {
        color: var(--text-secondary);
    }
    
    /* Hero Section */
    .hero-section {
        text-align: center;
        padding: 2.5rem 1rem 1.5rem;
    }
    
    .brand-container {
        display: inline-flex;
        align-items: center;
        gap: 0.75rem;
        margin-bottom: 0.5rem;
    }
    
    .brand-icon {
        width: 56px;
        height: 56px;
        background: var(--accent);
        border-radius: 14px;
        display: flex;
        align-items: center;
        justify-content: center;
    }
    
    .brand-icon i {
        font-size: 1.5rem;
        color: white;
    }
    
    .brand-title {
        font-size: 2.5rem;
        font-weight: 700;
        color: var(--text-primary);
    }
    
    .hero-subtitle {
        font-size: 1rem;
        color: var(--text-muted);
        font-weight: 400;
    }
    
    /* Card */
    .glass-card {
        background: var(--bg-card);
        border: 1px solid var(--border);
        border-radius: 16px;
        padding: 1.5rem;
    }
    
    /* Card Header */
    .card-header {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        margin-bottom: 1.25rem;
    }
    
    .card-header-icon {
        width: 40px;
        height: 40px;
        background: var(--accent);
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
    }
    
    .card-header-icon i {
        color: white;
        font-size: 1rem;
    }
    
    .card-header-icon.secondary {
        background: #10b981;
    }
    
    .card-header h3 {
        font-size: 1.1rem;
        font-weight: 600;
        color: var(--text-primary);
        margin: 0;
    }
    
    .card-header p {
        font-size: 0.8rem;
        color: var(--text-muted);
        margin: 0;
    }
    
    /* Upload Icon */
    .upload-icon {
        width: 64px;
        height: 64px;
        background: rgba(99, 102, 241, 0.1);
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        margin: 0 auto 1rem;
    }
    
    .upload-icon i {
        font-size: 1.5rem;
        color: var(--accent);
    }
    
    /* Result Card */
    .result-card {
        background: rgba(30, 30, 40, 0.5);
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 1.25rem;
        margin-bottom: 0.75rem;
    }
    
    .result-label {
        font-size: 0.75rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-muted);
        margin-bottom: 0.5rem;
    }
    
    .gloss-output {
        font-family: 'Tajawal', sans-serif;
        font-size: 1.2rem;
        font-weight: 500;
        direction: rtl;
        text-align: right;
        color: var(--text-primary);
        line-height: 1.6;
    }
    
    .arabic-output {
        font-family: 'Tajawal', sans-serif;
        font-size: 1.4rem;
        font-weight: 600;
        direction: rtl;
        text-align: right;
        color: var(--accent-light);
        line-height: 1.8;
    }
    
    /* Stats */
    .stats-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 0.75rem;
        margin-top: 1rem;
    }
    
    .stat-item {
        background: rgba(30, 30, 40, 0.5);
        border: 1px solid var(--border);
        border-radius: 10px;
        padding: 1rem;
        text-align: center;
    }
    
    .stat-value {
        font-size: 1.5rem;
        font-weight: 700;
        color: var(--accent-light);
        margin-bottom: 0.25rem;
    }
    
    .stat-label {
        font-size: 0.7rem;
        font-weight: 500;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--text-muted);
    }
    
    /* Button */
    .stButton > button {
        background: var(--accent) !important;
        color: #ffffff !important;
        border: none !important;
        border-radius: 10px;
        padding: 0.75rem 1.5rem;
        font-family: 'Outfit', sans-serif !important;
        font-size: 1rem !important;
        font-weight: 600 !important;
        letter-spacing: 0.02em;
        cursor: pointer;
        transition: background 0.2s ease, transform 0.1s ease, box-shadow 0.2s ease;
        text-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
    }
    
    .stButton > button p, .stButton > button span {
        color: #ffffff !important;
        font-weight: 600 !important;
    }
    
    .stButton > button:hover {
        background: var(--accent-light) !important;
        border: none !important;
        box-shadow: 0 4px 12px rgba(99, 102, 241, 0.3);
        color: #ffffff !important;
    }
    
    .stButton > button:focus {
        outline: none;
        border: none !important;
        box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.4);
        color: #ffffff !important;
    }
    
    .stButton > button:active {
        transform: scale(0.98);
        background: var(--accent) !important;
        color: #ffffff !important;
    }
    
    .stButton > button:disabled {
        background: var(--text-muted) !important;
        cursor: not-allowed;
        opacity: 0.6;
    }
    
    /* File Uploader */
    [data-testid="stFileUploader"] > div {
        background: rgba(99, 102, 241, 0.05);
        border: 1px dashed var(--border);
        border-radius: 12px;
    }
    
    [data-testid="stFileUploaderDropzone"] {
        background: transparent !important;
    }
    
    /* File Uploader Button */
    [data-testid="stFileUploader"] button {
        background: rgba(99, 102, 241, 0.15);
        color: var(--accent-light);
        border: 1px solid var(--accent);
        border-radius: 8px;
        cursor: pointer;
        transition: background 0.2s ease, transform 0.1s ease;
    }
    
    [data-testid="stFileUploader"] button:hover {
        background: rgba(99, 102, 241, 0.25);
        border: 1px solid var(--accent-light);
    }
    
    [data-testid="stFileUploader"] button:active {
        transform: scale(0.98);
    }
    
    /* File Uploader Cancel/Remove Button */
    [data-testid="stFileUploader"] [data-testid="stBaseButton-minimal"] {
        width: 32px !important;
        height: 32px !important;
        min-width: 32px !important;
        min-height: 32px !important;
        padding: 0 !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        background: rgba(239, 68, 68, 0.15) !important;
        border: 1px solid rgba(239, 68, 68, 0.5) !important;
        border-radius: 6px !important;
    }
    
    [data-testid="stFileUploader"] [data-testid="stBaseButton-minimal"]:hover {
        background: rgba(239, 68, 68, 0.3) !important;
        border-color: rgba(239, 68, 68, 0.8) !important;
    }
    
    [data-testid="stFileUploader"] [data-testid="stBaseButton-minimal"] svg {
        width: 16px !important;
        height: 16px !important;
        color: #ef4444 !important;
    }
    
    /* Progress */
    .stProgress > div > div {
        background: var(--accent);
        border-radius: 6px;
    }
    
    .stProgress > div {
        background: rgba(99, 102, 241, 0.1);
        border-radius: 6px;
    }
    
    /* Video */
    [data-testid="stVideo"] {
        border-radius: 12px;
        overflow: hidden;
        border: 1px solid var(--border);
    }
    
    /* Alerts */
    .stSuccess, .stInfo, .stWarning, .stError {
        background: var(--bg-card);
        border-radius: 10px;
        border: 1px solid var(--border);
    }
    
    /* Sidebar */
    [data-testid="stSidebarContent"] {
        padding: 1.5rem 1rem;
    }
    
    .sidebar-section {
        background: var(--bg-card);
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 1.25rem;
        margin-bottom: 0.75rem;
    }
    
    .sidebar-title {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        font-size: 0.85rem;
        font-weight: 600;
        color: var(--text-primary);
        margin-bottom: 0.75rem;
    }
    
    .sidebar-title i {
        color: var(--accent);
    }
    
    /* Pipeline Steps */
    .pipeline-step {
        display: flex;
        align-items: flex-start;
        gap: 0.6rem;
        padding: 0.5rem 0;
    }
    
    .step-number {
        width: 24px;
        height: 24px;
        background: var(--accent);
        border-radius: 6px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 0.75rem;
        font-weight: 600;
        color: white;
        flex-shrink: 0;
    }
    
    .step-content h4 {
        font-size: 0.85rem;
        font-weight: 500;
        color: var(--text-primary);
        margin: 0;
    }
    
    .step-content p {
        font-size: 0.75rem;
        color: var(--text-muted);
        margin: 0;
    }
    
    /* Tech Badge */
    .tech-badge {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        background: rgba(99, 102, 241, 0.1);
        border-radius: 6px;
        padding: 0.35rem 0.6rem;
        font-size: 0.7rem;
        font-weight: 500;
        color: var(--text-secondary);
        margin: 0.2rem;
    }
    
    .tech-badge i {
        color: var(--accent);
        font-size: 0.7rem;
    }
    
    /* Processing */
    .processing-status {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        padding: 0.75rem;
        background: rgba(99, 102, 241, 0.08);
        border-radius: 8px;
        margin-bottom: 0.75rem;
    }
    
    .processing-spinner {
        width: 20px;
        height: 20px;
        border: 2px solid rgba(99, 102, 241, 0.2);
        border-top-color: var(--accent);
        border-radius: 50%;
        animation: spin 1s linear infinite;
    }
    
    @keyframes spin {
        to { transform: rotate(360deg); }
    }
    
    .processing-text {
        font-size: 0.85rem;
        color: var(--text-secondary);
    }
    
    /* Hide Streamlit Elements */
    #MainMenu, footer, header {
        visibility: hidden;
    }
    
    .block-container {
        padding-top: 1rem;
        padding-bottom: 1rem;
    }
    </style>
    """, unsafe_allow_html=True)
    
    # Hero Section
    st.markdown("""
    <div class="hero-section">
        <div class="brand-container">
            <div class="brand-icon">
                <i class="fa-solid fa-hands-asl-interpreting"></i>
            </div>
            <span class="brand-title">Ishara Demo</span>
        </div>
        <p class="hero-subtitle">Arabic Sign Language Recognition</p>
    </div>
    """, unsafe_allow_html=True)
    
    # Load models
    with st.spinner(""):
        try:
            conformer, translator, conformer_idx2word, gloss_vocab, text_vocab = load_models()
            models_loaded = True
        except Exception as e:
            st.error(f"❌ Error loading models: {e}")
            st.info("Make sure the model files are in the `assets/` folder.")
            models_loaded = False
            return
    
    # Main layout
    col1, col2 = st.columns([1, 1], gap="large")
    
    with col1:
        st.markdown("""
        <div class="glass-card">
            <div class="card-header">
                <div class="card-header-icon">
                    <i class="fa-solid fa-video"></i>
                </div>
                <div>
                    <h3>Upload Video</h3>
                    <p>MP4, AVI, MOV, or WebM format</p>
                </div>
            </div>
        """, unsafe_allow_html=True)
        
        uploaded_file = st.file_uploader(
            "Upload a sign language video",
            type=["mp4", "avi", "mov", "webm"],
            help="Upload a video of Arabic Sign Language",
            label_visibility="collapsed"
        )
        
        if uploaded_file:
            # Save to temp file
            with tempfile.NamedTemporaryFile(delete=False, suffix=".mp4") as tmp:
                tmp.write(uploaded_file.read())
                video_path = tmp.name
            
            # Display video
            st.video(uploaded_file)
            
            st.markdown("<div style='height: 1rem'></div>", unsafe_allow_html=True)
            
            # Process button
            if st.button("Recognize Signs", use_container_width=True):
                with col2:
                    st.markdown("""
                    <div class="glass-card">
                        <div class="card-header">
                            <div class="card-header-icon secondary">
                                <i class="fa-solid fa-check"></i>
                            </div>
                            <div>
                                <h3>Results</h3>
                            </div>
                        </div>
                    """, unsafe_allow_html=True)
                    
                    # Progress bar
                    progress_bar = st.progress(0)
                    status_text = st.empty()
                    
                    # Step 1: Extract features
                    status_text.markdown("""
                    <div class="processing-status">
                        <div class="processing-spinner"></div>
                        <span class="processing-text">Extracting landmarks...</span>
                    </div>
                    """, unsafe_allow_html=True)
                    
                    def update_progress(p):
                        progress_bar.progress(int(p * 40))
                    
                    features = extract_features_from_video(video_path, update_progress)
                    
                    # Step 1.5: Create video with landmarks overlay
                    status_text.markdown("""
                    <div class="processing-status">
                        <div class="processing-spinner"></div>
                        <span class="processing-text">Rendering landmarks...</span>
                    </div>
                    """, unsafe_allow_html=True)
                    progress_bar.progress(50)
                    
                    create_landmark_video(video_path, features)
                    
                    # Step 2: Run Conformer inference
                    status_text.markdown("""
                    <div class="processing-status">
                        <div class="processing-spinner"></div>
                        <span class="processing-text">Recognizing signs...</span>
                    </div>
                    """, unsafe_allow_html=True)
                    progress_bar.progress(60)
                    
                    # Prepare input
                    features_tensor = torch.tensor(features, dtype=torch.float32).unsqueeze(0).to(DEVICE)
                    
                    with torch.no_grad():
                        logits = conformer(features_tensor)
                    
                    # Decode glosses
                    gloss_output = ctc_greedy_decode(logits, conformer_idx2word)
                    progress_bar.progress(80)
                    
                    # Step 3: Translate to text
                    status_text.markdown("""
                    <div class="processing-status">
                        <div class="processing-spinner"></div>
                        <span class="processing-text">Translating...</span>
                    </div>
                    """, unsafe_allow_html=True)
                    
                    if gloss_output:
                        text_output = translate_gloss_to_text(
                            gloss_output, translator, gloss_vocab, text_vocab
                        )
                    else:
                        text_output = "لم يتم التعرف على أي إشارات"
                    
                    progress_bar.progress(100)
                    status_text.empty()
                    
                    # Display the video with landmarks
                    st.markdown("""
                    <div class="result-card">
                        <div class="result-label">Video with Landmarks</div>
                    </div>
                    """, unsafe_allow_html=True)
                    st.video(video_path)
                    
                    # Display results
                    st.markdown("""
                    <div class="result-card">
                        <div class="result-label">Glosses</div>
                        <p class="gloss-output">{}</p>
                    </div>
                    """.format(gloss_output or "—"), unsafe_allow_html=True)
                    
                    st.markdown("""
                    <div class="result-card">
                        <div class="result-label">Arabic Translation</div>
                        <p class="arabic-output">{}</p>
                    </div>
                    """.format(text_output or "—"), unsafe_allow_html=True)
                    
                    # Stats
                    st.markdown("""
                    <div class="stats-grid">
                        <div class="stat-item">
                            <div class="stat-value">{}</div>
                            <div class="stat-label">Frames</div>
                        </div>
                        <div class="stat-item">
                            <div class="stat-value">{}</div>
                            <div class="stat-label">Glosses</div>
                        </div>
                        <div class="stat-item">
                            <div class="stat-value">{}</div>
                            <div class="stat-label">Words</div>
                        </div>
                    </div>
                    """.format(
                        len(features),
                        len(gloss_output.split()) if gloss_output else 0,
                        len(text_output.split()) if text_output else 0
                    ), unsafe_allow_html=True)
                    
                    st.markdown("</div>", unsafe_allow_html=True)
        
        st.markdown("</div>", unsafe_allow_html=True)
    
    # Right column placeholder when no results
    with col2:
        if not uploaded_file:
            st.markdown("""
            <div class="glass-card" style="min-height: 350px; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center;">
                <div class="upload-icon">
                    <i class="fa-solid fa-hand"></i>
                </div>
                <h3 style="color: var(--text-primary); margin-bottom: 0.5rem;">No Video</h3>
                <p style="color: var(--text-muted); max-width: 260px;">Upload a sign language video to get started.</p>
            </div>
            """, unsafe_allow_html=True)
    
    # Sidebar
    with st.sidebar:
        st.markdown("""
        <div class="sidebar-section">
            <div class="sidebar-title">
                <i class="fa-solid fa-list"></i>
                <span>How It Works</span>
            </div>
            <div class="pipeline-step">
                <div class="step-number">1</div>
                <div class="step-content">
                    <h4>Upload</h4>
                    <p>Sign language video</p>
                </div>
            </div>
            <div class="pipeline-step">
                <div class="step-number">2</div>
                <div class="step-content">
                    <h4>Extract</h4>
                    <p>Pose landmarks</p>
                </div>
            </div>
            <div class="pipeline-step">
                <div class="step-number">3</div>
                <div class="step-content">
                    <h4>Recognize</h4>
                    <p>Sign glosses</p>
                </div>
            </div>
            <div class="pipeline-step">
                <div class="step-number">4</div>
                <div class="step-content">
                    <h4>Translate</h4>
                    <p>Arabic text</p>
                </div>
            </div>
        </div>
        """, unsafe_allow_html=True)
        
        st.markdown(f"""
        <div class="sidebar-section">
            <div class="sidebar-title">
                <i class="fa-solid fa-info-circle"></i>
                <span>Info</span>
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 0.2rem;">
                <span class="tech-badge">{DEVICE}</span>
                <span class="tech-badge">{len(conformer_idx2word) - 2} signs</span>
                <span class="tech-badge">{text_vocab.n_words} words</span>
            </div>
        </div>
        """, unsafe_allow_html=True)


if __name__ == "__main__":
    main()

