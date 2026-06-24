# Real-Time Sign Language — Real Model Implementation Plan

**Status:** 📋 Plan. Implements the "Model" half of the swap described in
[`REALTIME_SIGN_SKELETON.md`](./REALTIME_SIGN_SKELETON.md) §6.

**Goal:** Replace `MockTranslator` with a real Isharah-1000 Conformer that loads
its checkpoint from Hugging Face (mirroring `ai/caption-agent`), so the
sign-agent emits real ArSL glosses instead of random words — **behind the
existing `Translator` protocol, with no change to transport, windowing,
backpressure, fan-out, or persistence.**

> Scope note: this plan covers the **server-side** swap only (`SIGN_BACKEND=model`).
> Real end-to-end output **also** requires the frontend to send real MediaPipe
> keypoints instead of mock frames — tracked separately in §6. Wiring the model
> while the browser still sends noise produces noise; the two tracks are
> independent but the frontend is the true critical path.

---

## 1. Current state (what we're changing)

- `translator.py` → `build_translator()` raises `NotImplementedError` on the
  `"model"` branch. That branch is the only slot we fill.
- The agent already calls `translator.translate(window)` via `asyncio.to_thread`
  with per-signer workers + single-in-flight backpressure. **`agent.py`,
  `keypoint_buffer.py`, and `constants.py` are not touched.**
- The real model code already exists, proven, in `ai/production`
  (`conformer_model.py`, `gloss_to_text_model.py`, `model_loader.py`) and in the
  self-contained demo `ai/demo/realtime_conformer/test_video_inference(window_test).py`.
- A Hugging-Face provisioning pattern is already established for the **video-upload**
  feature (see `README.md`): public repo
  [`A-m-r/GP_Ishara_models`](https://huggingface.co/A-m-r/GP_Ishara_models),
  per-feature folders, **download-if-missing** locally + **bake-at-build** in Docker,
  `HF_REVISION` pinning. The sign-agent follows the same convention (KD-1).

So this is an **assembly** job: combine code that already works in two sibling
features, behind an interface that already exists.

---

## 2. Key decisions (read this first)

These are the decisions that shape the work. They are called out because each one
is a place where the "obvious" choice is wrong.

### KD-1 — Mirror the **video-upload** HF provisioning (download-if-missing + bake-at-build), not a bare local path
The video-upload feature provisions weights from the **public** repo
[`A-m-r/GP_Ishara_models`](https://huggingface.co/A-m-r/GP_Ishara_models) using a
**download-only-if-missing** check into a per-feature assets folder locally, and
**bakes them into the image at Docker build time** (`RUN huggingface_hub …`), with
the revision pinned by `HF_REVISION` (floats on `main`; lock to a commit SHA via env
or `--build-arg`). See `README.md`. **Decision: the sign-agent reuses
this exact convention** — a `realtime_sign/` folder in the same repo holding the
Conformer (`MODEL_CHECKPOINT.pt`) and the gloss→text model
(`GLOSS2TEXT_CHECKPOINT.pt`); download-if-missing into
`ai/sign-agent/assets/realtime_sign/` at warmup, baked into the container image for
production. This beats the caption-agent's "lazy, rely on the global HF cache" style
because it gives a **deterministic asset location, self-contained images (no
first-run network), and explicit version pinning** — matching how the rest of the
project ships models.

> **Caveat / prerequisite:** this mechanism currently lives in the README, not yet in
> the committed `ai/production/config.py` (which still reads a local path). We mirror
> the *documented* design. It also requires the realtime checkpoints to be **uploaded
> to the public repo** under `realtime_sign/` before `SIGN_BACKEND=model` works
> end-to-end.

### KD-2 — The window arriving at `translate()` is **already normalised** → no MediaPipe / no `normalise_sequence` server-side
The frozen wire contract says the browser sends **body-centric-normalised**
86-keypoint × (x,y) = 172-float frames (`constants.py`, values ≈ `[-2, 2]`). The
offline upload pipeline does extraction + normalisation itself because it starts
from raw video; **the realtime agent must not repeat it.** `translate()` does
only `tensor → model → CTC decode`. This is the single biggest correctness trap:
double-normalising would silently wreck accuracy.

### KD-3 — Wire the **full** pipeline (Conformer → gloss → gloss→text); surface natural text in **logs** for validation, stream glosses live
We want the complete pipeline exercised end-to-end now, to validate the gloss→text
stage (`gloss_to_text_model.translate_glosses`) in the realtime setting — not just
the Conformer. **Decision:** load **both** models; on every finalized gloss (the
stability point from KD-4) run gloss→text and **log** `gloss → text` so the natural
Arabic output is observable for evaluation. The **client data stream still carries
raw glosses** (what's reliable mid-utterance); **streaming the natural text to
clients is deferred** to the `final`/signer-stop event in a later increment.

> Why logs, not the live stream: gloss→text was built to translate a **complete**
> gloss sequence, so on partial mid-utterance windows it produces confidently-wrong
> sentences and adds a second model to the hot path. Logging gives us full visibility
> into its behaviour without putting unstable output in front of users. A
> `SIGN_LOG_GLOSS2TEXT` flag (default on) toggles this; a debug `SIGN_GLOSS2TEXT_EVERY_WINDOW`
> flag can run it per-window for stress-testing.

### KD-4 — Add a stability/debounce layer; overlapping windows duplicate output
Stride is ~2 frames against a 120-frame window → consecutive windows overlap
~98% and will re-decode the same gloss repeatedly. **Decision: gate on
`blank_ratio` (drop high-blank windows as `is_final=False`) and only surface a
gloss once it is stable across N consecutive windows.** Without this the captions
panel spams. This is tuning-heavy and expected to be the bulk of the real effort.

### KD-5 — Out-of-distribution inference is a known risk, owned explicitly
The Conformer was trained on **segmented isolated clips** decoded over the whole
clip. Feeding arbitrary 5s sliding windows is out-of-distribution; expect
flicker and spurious glosses out of the box. The demo's 4-mode `window_test`
script exists precisely to study this. **Decision: treat output quality as a
tuning task with explicit knobs (`SIGN_WINDOW_SECONDS`, `SIGN_STRIDE_SECONDS`,
blank-ratio threshold, stability N) — not a one-shot config flip.** Ship the
wiring; budget separately for quality.

### KD-6 — Lazy load + prewarm + per-model lock
Construction stays cheap (nothing loads at import). The model loads on first
`translate()` **or** an explicit `warmup()` wired to the worker's `prewarm_fnc`
so the first signer doesn't eat the cold-load. A `threading.Lock` guards the
model because `translate()` runs in a thread pool (`asyncio.to_thread`) and
multiple per-signer workers share one warm model instance.

### KD-7 — The HF repo is **public** → no token needed (corrected)
`A-m-r/GP_Ishara_models` is **public**, so provisioning needs **no `HF_TOKEN`** — the
download-if-missing / bake-at-build flow (KD-1) just works. *(This corrects an earlier
assumption based on a stale memory of an older gated repo; the public repo supersedes
it.)* **Decision: no auth token in the config or `.env`.** The only prerequisite is
that the realtime checkpoints actually exist in the repo under `realtime_sign/` (see
KD-1 caveat). If a future model is placed in a private repo, an `HF_TOKEN` would be
reintroduced then — not now.

---

## 3. Changes (server-side only)

| # | File | Change |
|---|---|---|
| 1 | `ai/sign-agent/requirements-model.txt` | Uncomment/pin `torch>=2.0.0`, `huggingface_hub>=0.23.0`, `numpy`. |
| 2 | `ai/sign-agent/` (new modules) | Bring in the self-contained **`SignLanguageConformer`, `ctc_greedy_decode`, `run_inference_on_chunk`** **and the gloss→text** `GlossToTextTransformer`, `Vocabulary`, `translate_glosses` + `load_model`/`load_gloss2text_model` from `ai/production`. Keep contract values identical. |
| 3 | `ai/sign-agent/provision.py` (new) | **Download-if-missing** helper (KD-1): `ensure_local(repo, revision, folder, file) → path` — checks `assets/realtime_sign/<file>`, else `hf_hub_download(...)` into it. No token (public repo, KD-7). |
| 4 | `ai/sign-agent/config.py` | Add `sign_model_repo` (`SIGN_MODEL_REPO`, default `A-m-r/GP_Ishara_models`), `sign_model_revision` (`HF_REVISION`, default `main`), `sign_model_file` + `sign_gloss2text_file`, device, and KD-4/KD-3 knobs. **No `HF_TOKEN`.** |
| 5 | `ai/sign-agent/translator.py` | Implement `ConformerTranslator(Translator)`: `_ensure_model()` provisions + loads **both** models; `translate()` (already-normalised window → `(1,T,172)` → CTC greedy → gloss) with KD-4 gating; on a finalized gloss run gloss→text and **log** it (KD-3); `warmup()`. |
| 6 | `ai/sign-agent/translator.py` | `build_translator()` `"model"` branch returns `ConformerTranslator(config)` (replaces `NotImplementedError`). |
| 7 | `ai/sign-agent/agent.py` | Add `prewarm_fnc=lambda *_: TRANSLATOR.warmup()` to `WorkerOptions` (only structural touch; see KD-6). |
| 8 | `ai/sign-agent/Dockerfile` | Add a build-time `RUN python -c "...hf_hub_download..."` (or `huggingface-cli download`) to **bake** `realtime_sign/` weights at the pinned `HF_REVISION` (KD-1), mirroring the video-upload Dockerfile. |

### `ConformerTranslator` sketch

```python
class ConformerTranslator:
    def __init__(self, config: Config):
        self._cfg = config
        self._blank_max = config.sign_blank_ratio_max     # KD-4
        self._stable_n = config.sign_stability_windows    # KD-4
        self._log_g2t = config.sign_log_gloss2text        # KD-3
        self._model = self._idx2word = None
        self._g2t = self._g_vocab = self._t_vocab = None
        self._lock = threading.Lock()
        self._last_gloss = None
        self._stable_count = 0

    def _ensure_model(self):                              # KD-1, KD-6, KD-7 (public repo, no token)
        if self._model is None:
            from provision import ensure_local           # download-if-missing → local path
            from model_loader import load_model, load_gloss2text_model
            conf_path = ensure_local(self._cfg.sign_model_repo, self._cfg.sign_model_revision,
                                     "realtime_sign", self._cfg.sign_model_file)
            g2t_path  = ensure_local(self._cfg.sign_model_repo, self._cfg.sign_model_revision,
                                     "realtime_sign", self._cfg.sign_gloss2text_file)
            self._model, self._idx2word = load_model(conf_path)          # eval(), on DEVICE
            self._g2t, self._g_vocab, self._t_vocab = load_gloss2text_model(g2t_path)

    def translate(self, window: np.ndarray) -> SignResult:  # window already (T,172)-normalised (KD-2)
        with self._lock:
            self._ensure_model()
            gloss, blank_ratio = run_inference_on_chunk(window, self._model, self._idx2word)
        if not gloss or blank_ratio > self._blank_max:       # KD-4 gate
            return SignResult(text="", is_final=False)
        # KD-4 stability debounce
        if gloss == self._last_gloss:
            self._stable_count += 1
        else:
            self._last_gloss, self._stable_count = gloss, 1
        if self._stable_count < self._stable_n:
            return SignResult(text=gloss, is_final=False)
        # KD-3: full pipeline — translate the finalized gloss and LOG it (not streamed yet)
        if self._log_g2t and self._g2t is not None:
            text = translate_glosses(gloss, self._g2t, self._g_vocab, self._t_vocab)
            logger.info("sign full-pipeline: gloss=%r → text=%r", gloss, text)
        return SignResult(text=gloss, is_final=True)         # stream stays gloss (KD-3)

    def warmup(self):                                        # KD-6
        with self._lock:
            self._ensure_model()
```

---

## 4. Configuration

New env vars (add to `.env.example`, default-safe):

```dotenv
SIGN_BACKEND=model                      # flip from "mock"

# Provisioning — public repo, NO token (KD-1 / KD-7)
SIGN_MODEL_REPO=A-m-r/GP_Ishara_models  # public; folder realtime_sign/
HF_REVISION=main                        # pin to a commit SHA to lock a version
SIGN_MODEL_FILE=MODEL_CHECKPOINT.pt     # Conformer (realtime_sign/)
SIGN_GLOSS2TEXT_FILE=GLOSS2TEXT_CHECKPOINT.pt

# Full-pipeline logging (KD-3)
SIGN_LOG_GLOSS2TEXT=1                    # log gloss→text on finals; 0 to disable
# SIGN_GLOSS2TEXT_EVERY_WINDOW=0        # debug: run g2t per window (stress test)

# quality knobs (KD-4 / KD-5) — expect heavy tuning
SIGN_BLANK_RATIO_MAX=0.85
SIGN_STABILITY_WINDOWS=3
# SIGN_WINDOW_SECONDS / SIGN_STRIDE_SECONDS already exist
```

Like the caption-agent, the **committed `.env.example` stays on `mock`** (no
download on first clone); `model` is opted into via the developer's own `.env` or
deployment config. No token is ever required (public repo).

---

## 5. Verification

1. **Unit (no GPU):** feed a synthetic `(120, 172)` window through
   `ConformerTranslator.translate()` with a tiny/stub checkpoint; assert it
   returns a `SignResult` and that the blank-ratio gate and stability debounce
   behave (mock the model to control outputs).
2. **Provisioning (KD-1/KD-7):** first `warmup()` downloads `realtime_sign/` weights
   from the **public** repo into `assets/realtime_sign/` (no token); a second run
   finds them on disk and makes **no network call**; the Docker image has them baked.
3. **Full-pipeline log (KD-3):** on a finalized gloss the log shows
   `sign full-pipeline: gloss=… → text=…`, proving both models load and gloss→text
   runs in the realtime path — even though the client stream still carries glosses.
4. **Parity smoke:** run the demo `window_test` script on a known clip and the
   agent on the **same** keypoints; the agent's per-window gloss must match the
   script's `overlapping` mode for the same window. This proves no
   double-normalisation (KD-2) and identical decode.
5. **End-to-end (needs frontend track, §6):** real MediaPipe browser frames →
   glosses appear as `"Name [ArSL]"`. Until then, drive with recorded/normalised
   keypoints.
6. **Backpressure unchanged:** with real latency, output stays fresh, surplus
   windows are dropped (counted), buffered frames never exceed the cap.

---

## 6. Out of scope here (but on the critical path)

- **Frontend MediaPipe extraction.** `useSignKeypointPublisher.ts` still sends
  `_buildMockFrame()` noise. Real output requires MediaPipe Holistic (JS/WASM) at
  24 FPS assembling the exact 86-keypoint layout with body-centric normalisation
  matching `normalise_sequence()`. **This, not the model swap, gates real
  end-to-end output.** Separate plan.
- **Streaming natural text to clients (KD-3).** The gloss→text stage now runs and is
  **logged** on finals; pushing that natural Arabic into the client data stream
  (e.g. replacing the gloss line on the `signing-ctrl` stop event) is the deferred
  increment.
- **`sign-agent` Docker service.** Still a host venv; containerize per the
  skeleton doc §5.1 (mirror `caption-agent`, profile `sign`, host LAN IP for ICE
  — see `LIVEKIT_NODE_IP` in `.env`).
- **Spring persistence endpoint.** `SignCallback` POSTs to a handler that does
  not exist yet; persistence no-ops (best-effort by design).

---

## 7. Effort & risk

| Track | Effort | Risk |
|---|---|---|
| Server-side model swap (§3) | ~1 afternoon | Low — assembly of proven code behind a stable interface |
| Quality: debounce + window/stride tuning (KD-4/KD-5) | Days, iterative | **High** — out-of-distribution segmentation is unsolved here |
| Frontend MediaPipe extraction (§6) | Substantial, separate | **High** — true blocker for real output |

**Recommendation:** land §3 as a clean milestone (it makes `SIGN_BACKEND=model`
real and testable), but scope quality and frontend as their own tracks. Do not
let the easy server swap imply the feature is "done" — KD-5 and §6 are where the
real work lives.
