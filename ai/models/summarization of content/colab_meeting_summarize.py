# ============================================================
# Meeting Summarization — Google Colab Script
# Steps: Normalization (ASR only) → SLR Injection → Merge → Summarization
#
# STARTING POINT:
#   Data is already retrieved from the database.
#   Each entry has: start_time, speaker_id, source ("asr" | "slr"), text.
#
# PIPELINE:
#   CELL 6 → Normalize ONLY the ASR (dialect) entries → normalized_asr_entries
#   CELL 7 → AFTER normalization: inject SLR entries (already MSA) into the
#             normalized list, then sort everything by timestamp → merged_entries
#   CELL 8 → Build unified MSA transcript text
#   CELL 9 → Chunk for map-reduce
#   CELL 10 → Phase A: summarize each chunk
#   CELL 11 → Phase B: merge into final summary
#   CELL 12 → Save & download
#
# HOW TO USE:
#  1. Replace the sample data in CELL 2 with your real DB query output.
#  2. Run each cell in order in Google Colab (Runtime > Run all).
# ============================================================


# ── CELL 1: Install dependencies ─────────────────────────────────────────────
# Run this cell first. Installs llama-cpp-python with CUDA GPU support.

"""
!pip install -q huggingface_hub
!CMAKE_ARGS="-DGGML_CUDA=on" pip install llama-cpp-python --upgrade --force-reinstall --no-cache-dir -q
"""


# ── CELL 2: ✅ CHECKPOINT — Pre-retrieved meeting data ───────────────────────
# This is where you paste / inject the data already fetched from your database.
# Each dict in the list represents one captioned segment from the meeting.
#
# Schema per entry:
#   start_time  (float)  — seconds from meeting start (used for ordering)
#   end_time    (float)  — seconds from meeting start
#   speaker_id  (str)    — unique participant identifier
#   speaker_name(str)    — human-readable name (shown in transcript)
#   source      (str)    — "asr"  → speech (Egyptian dialect, needs normalization)
#                          "slr"  → sign language (already MSA, skip normalization)
#   text        (str)    — the raw caption / SLR output text

"""
meeting_entries = [
    # ── Replace the sample rows below with your real DB data ──
    {
        "start_time":  3.0,
        "end_time":    9.5,
        "speaker_id":  "user_001",
        "speaker_name": "Ahmed",
        "source":      "asr",
        "text":        "إيه رأيك في الموضوع ده؟ أنا شايف إننا محتاجين نبدأ بسرعة",
    },
    {
        "start_time": 12.0,
        "end_time":   20.0,
        "speaker_id":  "user_002",
        "speaker_name": "Sara (deaf)",
        "source":      "slr",       # ← sign language → already MSA, no normalization
        "text":        "أعتقد أن هذا الاقتراح مناسب جداً ويجب أن نبدأ في التنفيذ فوراً",
    },
    {
        "start_time": 22.5,
        "end_time":   31.0,
        "speaker_id":  "user_001",
        "speaker_name": "Ahmed",
        "source":      "asr",
        "text":        "تمام، هنبدأ بالجزء الأول من المشروع الأسبوع الجاي",
    },
    {
        "start_time": 34.0,
        "end_time":   45.0,
        "speaker_id":  "user_003",
        "speaker_name": "Mohamed",
        "source":      "asr",
        "text":        "أنا موافق، بس لازم نتأكد من الميزانية الأول عشان متنضربش في السكة",
    },
    {
        "start_time": 47.0,
        "end_time":   58.0,
        "speaker_id":  "user_002",
        "speaker_name": "Sara (deaf)",
        "source":      "slr",
        "text":        "الميزانية المخصصة كافية إذا قمنا بتحديد الأولويات بشكل صحيح",
    },
]

# ── Validate & preview ──
print(f"✓ Loaded {len(meeting_entries)} meeting segment(s) from DB.")
print()

asr_count = sum(1 for e in meeting_entries if e["source"] == "asr")
slr_count = sum(1 for e in meeting_entries if e["source"] == "slr")
print(f"  🗣️  ASR (dialect, needs normalization) : {asr_count}")
print(f"  🤟  SLR (already MSA, skip normalize)  : {slr_count}")
print()

print("── Segments preview (sorted by time) ──")
for e in sorted(meeting_entries, key=lambda x: x["start_time"]):
    mm = int(e["start_time"] // 60)
    ss = int(e["start_time"] %  60)
    badge = "🗣️ ASR" if e["source"] == "asr" else "🤟 SLR"
    print(f"  [{mm:02d}:{ss:02d}]  {badge}  {e['speaker_name']}: {e['text'][:80]}...")
"""


# ── CELL 3: Download / load Qwen3-4B GGUF model ──────────────────────────────

"""
from huggingface_hub import hf_hub_download

print("Downloading Qwen3-4B-Q6_K.gguf from HuggingFace...")
MODEL_PATH = hf_hub_download(
    repo_id="Qwen/Qwen3-4B-GGUF",
    filename="Qwen3-4B-Q6_K.gguf",
)
print(f"✓ Model ready at: {MODEL_PATH}")
"""


# ── CELL 4: Load Qwen3-4B model ──────────────────────────────────────────────

"""
from llama_cpp import Llama

print("Loading Qwen3-4B model (GPU)...")
llm = Llama(
    model_path=MODEL_PATH,
    n_ctx=8192,
    n_gpu_layers=-1,   # offload all layers to GPU
    verbose=False,
)
print("✓ Model loaded!")
"""


# ── CELL 5: Helper functions ──────────────────────────────────────────────────

"""
def call_llm(system_prompt: str, user_prompt: str, max_tokens: int = 2048) -> str:
    prompt = (
        "<|im_start|>system\n"
        f"{system_prompt}<|im_end|>\n"
        "<|im_start|>user\n"
        f"{user_prompt} /no_think<|im_end|>\n"
        "<|im_start|>assistant\n"
        "<think>\n\n</think>\n\n"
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


def fmt_time(seconds: float) -> str:
    \"\"\"Convert float seconds → MM:SS string for transcript labels.\"\"\"
    mm = int(seconds // 60)
    ss = int(seconds % 60)
    return f"{mm:02d}:{ss:02d}"
"""


# ── CELL 6: Normalize ONLY the ASR (dialect) entries ────────────────────────
# SLR entries are NOT processed here — they come in AFTER this step.
# Output: normalized_asr_entries  (list of dicts, each now has "msa_text")

"""
NORMALIZE_SYSTEM = (
    "أنت مساعد متخصص في اللغة العربية. "
    "مهمتك تحويل النصوص من اللهجة المصرية العامية إلى اللغة العربية الفصحى الحديثة (MSA). "
    "حافظ على المعنى الكامل ولا تحذف أي معلومة. "
    "لا تضف أي تعليق أو شرح، فقط أعط النص المحوّل مباشرة."
)

# Separate ASR entries from SLR entries
asr_entries = [e for e in meeting_entries if e["source"] == "asr"]
slr_entries = [e for e in meeting_entries if e["source"] == "slr"]

print(f"Found {len(asr_entries)} ASR segment(s) to normalize.")
print(f"Found {len(slr_entries)} SLR segment(s) — will be added after this step.")
print()

normalized_asr_entries = []

for i, entry in enumerate(asr_entries):
    processed = dict(entry)  # shallow copy to keep original clean
    print(f"  [{fmt_time(entry['start_time'])}] 🗣️  Normalizing ASR {i+1}/{len(asr_entries)} "
          f"({entry['speaker_name']})...", end=" ")

    if not entry["text"] or not entry["text"].strip():
        processed["msa_text"] = ""
        print("(empty, skipped)")
    else:
        user_prompt = (
            "قم بتحويل النص التالي من اللهجة المصرية العامية إلى اللغة العربية الفصحى:\n\n"
            f"{entry['text']}\n\nالنص بالفصحى:"
        )
        processed["msa_text"] = call_llm(NORMALIZE_SYSTEM, user_prompt, max_tokens=2048)
        print(f"done ✓  ({len(processed['msa_text'])} chars)")

    normalized_asr_entries.append(processed)

print(f"\n✓ Normalization complete — {len(normalized_asr_entries)} ASR segment(s) normalized.")
print("  Next: run CELL 7 to inject SLR entries and build the unified transcript.")
"""


# ── CELL 7: Inject SLR entries (already MSA) → merge by timestamp ────────────
# This runs AFTER normalization is done.
# SLR text is already in MSA so we take it directly, then merge both lists
# chronologically to produce one unified, time-ordered transcript.
# Output: merged_entries, full_msa_transcript

"""
# Tag each SLR entry — msa_text == text (no conversion needed)
slr_ready = []
for entry in slr_entries:
    processed = dict(entry)
    processed["msa_text"] = entry["text"]   # already MSA from SLR model
    slr_ready.append(processed)
    print(f"  [{fmt_time(entry['start_time'])}] 🤟  SLR ({entry['speaker_name']}) "
          f"injected as MSA ✓")

if slr_ready:
    print()

# Merge normalized ASR + SLR, sort by start_time
merged_entries = sorted(
    normalized_asr_entries + slr_ready,
    key=lambda x: x["start_time"]
)

# Build the unified MSA transcript string
transcript_lines = []
for entry in merged_entries:
    badge = "🗣️" if entry["source"] == "asr" else "🤟"
    line = f"[{fmt_time(entry['start_time'])}] {badge} {entry['speaker_name']}: {entry['msa_text']}"
    transcript_lines.append(line)

full_msa_transcript = "\n".join(transcript_lines)

print("── Unified MSA Transcript (chronological) ──\n")
print(full_msa_transcript)
print(f"\n✓ Merged {len(normalized_asr_entries)} ASR + {len(slr_ready)} SLR = "
      f"{len(merged_entries)} total segment(s).")
print(f"  Total characters: {len(full_msa_transcript)}")
"""


# ── CELL 8: Chunk the transcript for map-reduce summarization ─────────────────
# Split merged_entries into time-window chunks (e.g. every 10 segments)
# to keep each LLM call within the context window.

"""
CHUNK_SIZE = 10   # number of segments per summarization chunk (adjust as needed)

transcript_chunks = [
    merged_entries[i : i + CHUNK_SIZE]
    for i in range(0, len(merged_entries), CHUNK_SIZE)
]

print(f"Split into {len(transcript_chunks)} chunk(s) of up to {CHUNK_SIZE} segments each.")
"""


# ── CELL 9: Phase A — Summarize each chunk individually ──────────────────────

"""
SUMMARIZE_SYSTEM = (
    "أنت مساعد متخصص في تلخيص محاضر الاجتماعات العربية. "
    "مهمتك استخلاص النقاط الرئيسية والقرارات والأفكار المهمة بأسلوب واضح وموجز باللغة العربية الفصحى. "
    "لا تضف أي تعليق أو مقدمة، فقط قدّم الملخص مباشرة."
)

chunk_summaries = []
print(f"Phase A — Summarizing {len(transcript_chunks)} chunk(s) individually...")
print("  (Each chunk contains a mix of normalized ASR + SLR MSA text)\n")

for i, chunk in enumerate(transcript_chunks):
    print(f"  Summarizing chunk {i+1}/{len(transcript_chunks)}...", end=" ")

    # Build the text block for this chunk (both ASR and SLR already in MSA)
    chunk_text = "\n".join(
        f"[{fmt_time(e['start_time'])}] {e['speaker_name']}: {e['msa_text']}"
        for e in chunk
        if e.get("msa_text", "").strip()
    )

    if not chunk_text.strip():
        chunk_summaries.append("")
        print("(empty, skipped)")
        continue

    user_prompt = (
        "فيما يلي جزء من محضر اجتماع يتضمن نصوصاً من متحدثين عاديين ومن مستخدمي لغة الإشارة.\n"
        "لخّصه بإيجاز مع الحفاظ على النقاط الرئيسية والقرارات:\n\n"
        f"{chunk_text}\n\nالملخص:"
    )
    result = call_llm(SUMMARIZE_SYSTEM, user_prompt, max_tokens=512)
    chunk_summaries.append(result)
    print("done ✓")

print("\n✓ Phase A complete!")
"""





# ── CELL 11: Phase B — Merge all chunk summaries into one final summary ───────

"""
print("Phase B — Merging into final meeting summary...\n")

if len(chunk_summaries) == 1:
    final_summary = chunk_summaries[0]
    print("Only one chunk — no merge needed.")
else:
    numbered = "\n\n".join(
        f"الجزء {i+1}:\n{s}"
        for i, s in enumerate(chunk_summaries)
        if s.strip()
    )
    user_prompt = (
        "فيما يلي ملخصات لأجزاء متعددة من اجتماع واحد يضم متحدثين عاديين ومستخدمي لغة الإشارة.\n"
        "قم بدمجها في ملخص واحد متكامل ومتسق يشمل جميع النقاط الرئيسية والقرارات:\n\n"
        f"{numbered}\n\nالملخص النهائي:"
    )
    final_summary = call_llm(SUMMARIZE_SYSTEM, user_prompt, max_tokens=1024)

print("\n" + "=" * 60)
print("  FINAL MEETING SUMMARY")
print("=" * 60)
print(final_summary)
print("=" * 60)
"""


# ── CELL 12: Save and download results ───────────────────────────────────────

"""
import json
from datetime import datetime
from google.colab import files

timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
meeting_id = meeting_entries[0].get("meeting_id", "meeting") if meeting_entries else "meeting"

asr_count_final = sum(1 for e in merged_entries if e["source"] == "asr")
slr_count_final = sum(1 for e in merged_entries if e["source"] == "slr")

# ── JSON output ──
result_json = {
    "meeting_id":          meeting_id,
    "created_at":          timestamp,
    "total_segments":      len(merged_entries),
    "asr_segments_count":  asr_count_final,
    "slr_segments_count":  slr_count_final,
    "normalized_asr":      normalized_asr_entries,
    "slr_injected":        slr_ready,
    "full_msa_transcript": full_msa_transcript,
    "chunk_summaries":     chunk_summaries,
    "final_summary":       final_summary,
}
json_out = f"meeting_results_{timestamp}.json"
with open(json_out, "w", encoding="utf-8") as f:
    json.dump(result_json, f, ensure_ascii=False, indent=2)

# ── Human-readable text report ──
sep = "=" * 70
report_lines = [
    sep,
    "  Meeting Summarization — Results",
    sep,
    f"  Meeting ID : {meeting_id}",
    f"  Date       : {timestamp}",
    f"  Segments   : {len(merged_entries)} total  "
    f"({asr_count_final} ASR normalized  |  {slr_count_final} SLR injected as MSA)",
    sep, "",
    "━" * 70,
    "  SECTION 1 — Unified MSA Transcript (ASR normalized + SLR injected)",
    "━" * 70,
    "",
    full_msa_transcript,
    "",
    "━" * 70,
    "  SECTION 2 — Chunk Summaries (Phase A)",
    "━" * 70,
]
for i, s in enumerate(chunk_summaries):
    report_lines += [f"\n[Chunk {i+1}/{len(chunk_summaries)}]", s or "(empty)"]

report_lines += [
    "",
    "━" * 70,
    "  SECTION 3 — FINAL GLOBAL SUMMARY",
    "━" * 70,
    "",
    final_summary or "(none)",
    "",
    sep,
]

txt_out = f"meeting_results_{timestamp}.txt"
with open(txt_out, "w", encoding="utf-8") as f:
    f.write("\n".join(report_lines))

print(f"\n✓ Results saved!")
print(f"  Downloading {json_out}...")
files.download(json_out)
print(f"  Downloading {txt_out}...")
files.download(txt_out)
"""
