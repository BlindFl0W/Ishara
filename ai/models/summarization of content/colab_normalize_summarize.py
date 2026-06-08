# ============================================================
# Egyptian Arabic Video Summarization — Google Colab Script
# Steps 4 & 5: Normalization + Summarization using Qwen3-4B
#
# HOW TO USE:
#  1. Run this on your local machine first:
#       python main.py --video "your_video.mp4" --transcribe-only
#  2. Upload the generated output/transcription_*.json file to Colab
#  3. Also upload your models/Qwen3-4B-Q6_K.gguf file to Colab (or download it)
#  4. Run each cell below in Google Colab (Runtime > Run all)
# ============================================================


# ── CELL 1: Install dependencies ─────────────────────────────────────────────
# Run this cell first. It installs llama-cpp-python with CUDA GPU support.

"""
!pip install -q huggingface_hub
!CMAKE_ARGS="-DGGML_CUDA=on" pip install llama-cpp-python --upgrade --force-reinstall --no-cache-dir -q
"""


# ── CELL 2: Upload your transcription JSON ────────────────────────────────────
# Upload the transcription JSON file saved by --transcribe-only mode.

"""
from google.colab import files
import json

print("Upload your transcription_*.json file now...")
uploaded = files.upload()

json_filename = list(uploaded.keys())[0]
with open(json_filename, "r", encoding="utf-8") as f:
    data = json.load(f)

dialect_chunks = data["chunks"]
video_name = data.get("video", "Unknown")

print(f"\\n✓ Loaded transcription for: {video_name}")
print(f"✓ Number of chunks: {len(dialect_chunks)}")
for i, chunk in enumerate(dialect_chunks):
    print(f"\\n[Chunk {i+1}]: {chunk[:120]}...")
"""


# ── CELL 3: Upload or download the Qwen3-4B GGUF model ───────────────────────
# Option A: Upload from your computer (slow for 4GB file).
# Option B: Download directly from HuggingFace (recommended — Colab has fast internet).

"""
# --- OPTION A: Upload from your computer ---
# from google.colab import files
# print("Upload your Qwen3-4B-Q6_K.gguf file...")
# uploaded_model = files.upload()
# MODEL_PATH = list(uploaded_model.keys())[0]
# print(f"Model uploaded: {MODEL_PATH}")

# --- OPTION B: Download from HuggingFace (RECOMMENDED) ---
from huggingface_hub import hf_hub_download
print("Downloading Qwen3-4B-Q6_K.gguf from HuggingFace...")
MODEL_PATH = hf_hub_download(
    repo_id="Qwen/Qwen3-4B-GGUF",
    filename="Qwen3-4B-Q6_K.gguf",
)
print(f"✓ Model ready at: {MODEL_PATH}")
"""


# ── CELL 4: Load the Qwen3-4B model ──────────────────────────────────────────

"""
from llama_cpp import Llama

print("Loading Qwen3-4B model with GPU acceleration...")
llm = Llama(
    model_path=MODEL_PATH,
    n_ctx=8192,           # Context window
    n_gpu_layers=-1,      # -1 = offload ALL layers to GPU
    verbose=False,
)
print("✓ Model loaded successfully!")
"""


# ── CELL 5: Helper — call LLM ─────────────────────────────────────────────────

"""
def call_llm(system_prompt: str, user_prompt: str, max_tokens: int = 2048) -> str:
    prompt = (
        "<|im_start|>system\\n"
        f"{system_prompt}<|im_end|>\\n"
        "<|im_start|>user\\n"
        f"{user_prompt} /no_think<|im_end|>\\n"
        "<|im_start|>assistant\\n"
        "<think>\\n\\n</think>\\n\\n"
    )
    output = llm(
        prompt,
        max_tokens=max_tokens,
        temperature=0.7,
        top_p=0.8,
        top_k=20,
        presence_penalty=1.5,
        stop=["<|im_end|>", "<|im_start|>"],
        echo=False,
    )
    return output["choices"][0]["text"].strip()
"""


# ── CELL 6: Step 4 — Normalize all chunks (Egyptian dialect → MSA) ───────────

"""
NORMALIZE_SYSTEM = (
    "أنت مساعد متخصص في اللغة العربية. "
    "مهمتك تحويل النصوص من اللهجة المصرية العامية إلى اللغة العربية الفصحى الحديثة (MSA). "
    "حافظ على المعنى الكامل ولا تحذف أي معلومة. "
    "لا تضف أي تعليق أو شرح، فقط أعط النص المحوّل مباشرة."
)

msa_chunks = []
print(f"Normalizing {len(dialect_chunks)} chunk(s)...")

for i, chunk in enumerate(dialect_chunks):
    print(f"  Normalizing chunk {i+1}/{len(dialect_chunks)}...", end=" ")
    if not chunk or not chunk.strip():
        msa_chunks.append("")
        print("(empty, skipped)")
        continue

    user_prompt = (
        "قم بتحويل النص التالي من اللهجة المصرية العامية إلى اللغة العربية الفصحى:\\n\\n"
        f"{chunk}\\n\\nالنص بالفصحى:"
    )
    result = call_llm(NORMALIZE_SYSTEM, user_prompt, max_tokens=2048)
    msa_chunks.append(result)
    print(f"done ✓ ({len(result)} chars)")

print("\\n✓ Normalization complete!")
print("\\n--- Preview of MSA chunks ---")
for i, text in enumerate(msa_chunks):
    print(f"\\n[Chunk {i+1}]: {text[:200]}...")
"""


# ── CELL 7: Step 5A — Summarize each MSA chunk individually ──────────────────

"""
SUMMARIZE_SYSTEM = (
    "أنت مساعد متخصص في تلخيص النصوص العربية. "
    "مهمتك استخلاص النقاط الرئيسية بأسلوب واضح وموجز باللغة العربية الفصحى. "
    "لا تضف أي تعليق أو مقدمة، فقط قدّم الملخص مباشرة."
)

chunk_summaries = []
print(f"Summarizing {len(msa_chunks)} chunk(s) individually (Phase A)...")

for i, msa_text in enumerate(msa_chunks):
    print(f"  Summarizing chunk {i+1}/{len(msa_chunks)}...", end=" ")
    if not msa_text or not msa_text.strip():
        chunk_summaries.append("")
        print("(empty, skipped)")
        continue

    user_prompt = (
        "لخّص النص التالي بإيجاز مع الحفاظ على النقاط الرئيسية:\\n\\n"
        f"{msa_text}\\n\\nالملخص:"
    )
    result = call_llm(SUMMARIZE_SYSTEM, user_prompt, max_tokens=512)
    chunk_summaries.append(result)
    print(f"done ✓")

print("\\n✓ Phase A complete!")
"""


# ── CELL 8: Step 5B — Merge all summaries into one final summary ──────────────

"""
print("Merging chunk summaries into final global summary (Phase B)...")

if len(chunk_summaries) == 1:
    final_summary = chunk_summaries[0]
    print("Only one chunk — no merge needed.")
else:
    numbered = "\\n\\n".join(
        f"الجزء {i+1}:\\n{s}"
        for i, s in enumerate(chunk_summaries) if s.strip()
    )
    user_prompt = (
        "فيما يلي ملخصات لأجزاء متعددة من مقطع فيديو واحد.\\n"
        f"قم بدمجها في ملخص واحد متكامل ومتسق:\\n\\n{numbered}\\n\\nالملخص النهائي:"
    )
    final_summary = call_llm(SUMMARIZE_SYSTEM, user_prompt, max_tokens=1024)

print("\\n" + "="*60)
print("  FINAL ARABIC SUMMARY")
print("="*60)
print(final_summary)
print("="*60)
"""


# ── CELL 9: Save and download the full results ────────────────────────────────

"""
import json
from datetime import datetime
from google.colab import files

timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")

# Save a structured JSON with all outputs
result_json = {
    "video": video_name,
    "created_at": timestamp,
    "dialect_chunks": dialect_chunks,
    "msa_chunks": msa_chunks,
    "chunk_summaries": chunk_summaries,
    "final_summary": final_summary,
}
json_out = f"results_{timestamp}.json"
with open(json_out, "w", encoding="utf-8") as f:
    json.dump(result_json, f, ensure_ascii=False, indent=2)

# Save a human-readable text report
sep = "=" * 70
thin = "─" * 70
report_lines = [
    sep,
    "  Arabic Video Summarization — Results",
    sep,
    f"  Video   : {video_name}",
    f"  Date    : {timestamp}",
    f"  Chunks  : {len(dialect_chunks)}",
    sep, "",
    "━" * 70,
    "  SECTION 1 — Egyptian Dialect Transcript (Raw ASR Output)",
    "━" * 70,
]
for i, t in enumerate(dialect_chunks):
    report_lines += [f"\\n[Chunk {i+1}/{len(dialect_chunks)}]", t or "(empty)"]

report_lines += ["", "━"*70, "  SECTION 2 — Modern Standard Arabic (Normalized)", "━"*70]
for i, t in enumerate(msa_chunks):
    report_lines += [f"\\n[Chunk {i+1}/{len(msa_chunks)}]", t or "(empty)"]

report_lines += ["", "━"*70, "  SECTION 3 — Chunk Summaries", "━"*70]
for i, t in enumerate(chunk_summaries):
    report_lines += [f"\\n[Chunk {i+1}/{len(chunk_summaries)}]", t or "(empty)"]

report_lines += ["", "━"*70, "  SECTION 4 — FINAL GLOBAL SUMMARY", "━"*70, "", final_summary or "(none)", "", sep]

txt_out = f"results_{timestamp}.txt"
with open(txt_out, "w", encoding="utf-8") as f:
    f.write("\\n".join(report_lines))

print(f"\\n✓ Results saved!")
print(f"  Downloading {json_out}...")
files.download(json_out)
print(f"  Downloading {txt_out}...")
files.download(txt_out)
"""
