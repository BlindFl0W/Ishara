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
        layout="wide"
    )
    
    # Load Font Awesome
    st.markdown('<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css">', unsafe_allow_html=True)
    
    # Custom CSS
    st.markdown("""
    <style>
    @import url('https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700&display=swap');
    
    .main {
        background: linear-gradient(135deg, #0f0f23 0%, #1a1a3e 50%, #0d1b2a 100%);
    }
    
    .stApp {
        background: linear-gradient(135deg, #0f0f23 0%, #1a1a3e 50%, #0d1b2a 100%);
    }
    
    h1, h2, h3 {
        font-family: 'Tajawal', sans-serif;
        background: linear-gradient(90deg, #00d4ff, #7c3aed, #f472b6);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        background-clip: text;
    }
    
    .title-container {
        text-align: center;
        padding: 2rem 0;
        animation: fadeIn 1s ease-out;
    }
    
    .title-container .main-title {
        display: inline-flex;
        align-items: center;
        gap: 0.75rem;
        font-size: 3.5rem;
        margin-bottom: 0.5rem;
        background: none;
        -webkit-text-fill-color: unset;
    }
    
    .title-container .main-title .icon {
        color: #6366f1;
        font-size: 3rem;
    }
    
    .title-container .main-title .text {
        background: linear-gradient(90deg, #6366f1, #818cf8);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        background-clip: text;
        font-weight: 700;
    }
    
    @keyframes fadeIn {
        from { opacity: 0; transform: translateY(-20px); }
        to { opacity: 1; transform: translateY(0); }
    }
    
    .result-box {
        background: rgba(124, 58, 237, 0.1);
        border: 1px solid rgba(124, 58, 237, 0.3);
        border-radius: 16px;
        padding: 1.5rem;
        margin: 1rem 0;
        backdrop-filter: blur(10px);
    }
    
    .arabic-text {
        font-family: 'Tajawal', sans-serif;
        font-size: 1.5rem;
        direction: rtl;
        text-align: right;
        color: #f8fafc;
        line-height: 2;
    }
    
    .gloss-text {
        font-family: 'Tajawal', sans-serif;
        font-size: 1.2rem;
        direction: rtl;
        text-align: right;
        color: #94a3b8;
        letter-spacing: 2px;
    }
    
    .upload-zone {
        border: 2px dashed rgba(124, 58, 237, 0.5);
        border-radius: 16px;
        padding: 2rem;
        text-align: center;
        transition: all 0.3s ease;
    }
    
    .upload-zone:hover {
        border-color: #7c3aed;
        background: rgba(124, 58, 237, 0.05);
    }
    
    .stButton > button {
        background: linear-gradient(90deg, #7c3aed, #00d4ff);
        color: white;
        border: none;
        border-radius: 12px;
        padding: 0.75rem 2rem;
        font-weight: 600;
        transition: all 0.3s ease;
    }
    
    .stButton > button:hover {
        transform: translateY(-2px);
        box-shadow: 0 10px 30px rgba(124, 58, 237, 0.3);
    }
    
    .stats-card {
        background: rgba(0, 212, 255, 0.1);
        border: 1px solid rgba(0, 212, 255, 0.2);
        border-radius: 12px;
        padding: 1rem;
        text-align: center;
    }
    </style>
    """, unsafe_allow_html=True)
    
    # Header
    st.markdown("""
    <div class="title-container">
        <div class="main-title">
            <i class="fa-solid fa-hands-asl-interpreting icon"></i>
            <span class="text">Ishara Demo</span>
        </div>
        <h2 style="font-size: 1.5rem; font-weight: 400;">Arabic Sign Language Recognition</h2>
    </div>
    """, unsafe_allow_html=True)
    
    # Load models
    with st.spinner("⏳ Loading AI models..."):
        try:
            conformer, translator, conformer_idx2word, gloss_vocab, text_vocab = load_models()
            st.success("✅ Models loaded successfully!")
        except Exception as e:
            st.error(f"❌ Error loading models: {e}")
            st.info("Make sure the model files are in the `assets/` folder.")
            return
    
    # Main layout
    col1, col2 = st.columns([1, 1], gap="large")
    
    with col1:
        st.markdown("### 📹 Upload Video")
        
        uploaded_file = st.file_uploader(
            "Upload a sign language video",
            type=["mp4", "avi", "mov", "webm"],
            help="Upload a video of Arabic Sign Language"
        )
        
        if uploaded_file:
            # Save to temp file
            with tempfile.NamedTemporaryFile(delete=False, suffix=".mp4") as tmp:
                tmp.write(uploaded_file.read())
                video_path = tmp.name
            
            # Display video
            st.video(uploaded_file)
            
            # Process button
            if st.button("🚀 Recognize Signs", use_container_width=True):
                with col2:
                    st.markdown("### 📊 Results")
                    
                    # Progress bar
                    progress_bar = st.progress(0)
                    status_text = st.empty()
                    
                    # Step 1: Extract features
                    status_text.text("🔍 Extracting pose landmarks...")
                    
                    def update_progress(p):
                        progress_bar.progress(int(p * 50))  # First 50%
                    
                    features = extract_features_from_video(video_path, update_progress)
                    
                    # Step 2: Run Conformer inference
                    status_text.text("🧠 Running sign recognition...")
                    progress_bar.progress(60)
                    
                    # Prepare input
                    features_tensor = torch.tensor(features, dtype=torch.float32).unsqueeze(0).to(DEVICE)
                    
                    with torch.no_grad():
                        logits = conformer(features_tensor)
                    
                    # Decode glosses
                    gloss_output = ctc_greedy_decode(logits, conformer_idx2word)
                    progress_bar.progress(80)
                    
                    # Step 3: Translate to text
                    status_text.text("📝 Translating to Arabic...")
                    
                    if gloss_output:
                        text_output = translate_gloss_to_text(
                            gloss_output, translator, gloss_vocab, text_vocab
                        )
                    else:
                        text_output = "لم يتم التعرف على أي إشارات"
                    
                    progress_bar.progress(100)
                    status_text.text("✅ Complete!")
                    
                    # Display results
                    st.markdown("---")
                    
                    # Gloss output
                    st.markdown("""
                    <div class="result-box">
                        <p style="color: #94a3b8; margin-bottom: 0.5rem;">Recognized Glosses:</p>
                        <p class="gloss-text">{}</p>
                    </div>
                    """.format(gloss_output or "—"), unsafe_allow_html=True)
                    
                    # Text output
                    st.markdown("""
                    <div class="result-box" style="border-color: rgba(0, 212, 255, 0.3); background: rgba(0, 212, 255, 0.1);">
                        <p style="color: #94a3b8; margin-bottom: 0.5rem;">Arabic Translation:</p>
                        <p class="arabic-text">{}</p>
                    </div>
                    """.format(text_output or "—"), unsafe_allow_html=True)
                    
                    # Stats
                    st.markdown("---")
                    stat1, stat2, stat3 = st.columns(3)
                    
                    with stat1:
                        st.markdown(f"""
                        <div class="stats-card">
                            <p style="color: #94a3b8; font-size: 0.9rem;">Frames</p>
                            <p style="color: #00d4ff; font-size: 1.5rem; font-weight: 700;">{len(features)}</p>
                        </div>
                        """, unsafe_allow_html=True)
                    
                    with stat2:
                        st.markdown(f"""
                        <div class="stats-card">
                            <p style="color: #94a3b8; font-size: 0.9rem;">Glosses</p>
                            <p style="color: #7c3aed; font-size: 1.5rem; font-weight: 700;">{len(gloss_output.split()) if gloss_output else 0}</p>
                        </div>
                        """, unsafe_allow_html=True)
                    
                    with stat3:
                        st.markdown(f"""
                        <div class="stats-card">
                            <p style="color: #94a3b8; font-size: 0.9rem;">Words</p>
                            <p style="color: #f472b6; font-size: 1.5rem; font-weight: 700;">{len(text_output.split()) if text_output else 0}</p>
                        </div>
                        """, unsafe_allow_html=True)
    
    # Sidebar info
    with st.sidebar:
        st.markdown("### ℹ️ About")
        st.markdown("""
        **Ishara** (إشارة) is an Arabic Sign Language recognition system that:
        
        1. 📹 **Captures** video of sign language
        2. 🦴 **Extracts** pose landmarks using MediaPipe
        3. 🧠 **Recognizes** signs using a Conformer model
        4. 📝 **Translates** glosses to natural Arabic text
        """)
        
        st.markdown("---")
        st.markdown("### 🛠️ Technical Details")
        st.markdown(f"""
        - **Device:** `{DEVICE}`
        - **Conformer Signs:** `{len(conformer_idx2word) - 2}` glosses
        - **Translator Vocab:** `{text_vocab.n_words}` words
        - **Model:** Conformer + Transformer
        """)
        
        st.markdown("---")
        st.markdown("### 📚 Supported Signs")
        st.markdown("The model is trained on the Ishara-500 dataset containing everyday Arabic phrases and sentences.")


if __name__ == "__main__":
    main()

