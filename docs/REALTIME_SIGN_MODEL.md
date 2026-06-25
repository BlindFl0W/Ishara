# Real-Time Sign Language — Real Model (current state)

**Status:** ✅ Server-side real model implemented and wired behind the
`Translator` protocol. `SIGN_BACKEND=model` runs the real Isharah-1000 Conformer
(sign→gloss) plus the Gloss→Text Transformer, with checkpoints provisioned from
Hugging Face. Transport, windowing, backpressure, fan-out and persistence are
unchanged from the skeleton.

> Companion to [`REALTIME_SIGN_SKELETON.md`](./REALTIME_SIGN_SKELETON.md), which
> documents the mock plumbing. This doc covers the model swap that replaced the
> `MockTranslator` "next slice". Supersedes the old `REALTIME_SIGN_MODEL_PLAN.md`.

> ⚠️ **Not yet end-to-end real.** The **frontend still publishes mock keypoints**
> (`useSignKeypointPublisher.ts` → `_buildMockFrame()`), so with real frames absent
> the model receives noise. The server side is ready; the frontend MediaPipe
> extraction is the remaining blocker for genuine output (see §6).

---

## 1. What runs with `SIGN_BACKEND=model`

```
Browser (signer)                 LiveKit SFU          sign-agent (server)
────────────────                 ───────────          ───────────────────
keypoints (still MOCK) ──data──► sign-keypoints ──►   per-signer KeypointBuffer
                                  (lossy)              5s window / 0.1s stride / drop-oldest
                                                       ConformerTranslator.translate(window)
                                                        → (1,T,172) tensor (already normalised)
                                                        → Conformer → CTC greedy → gloss
                                                        → KD-4 blank gate + stability debounce
                                                        → on FINAL: gloss→text, LOGGED (KD-3)
                                                                │ topic "sign-text", reliable,
                                                                │ payload carries the GLOSS
Browser (all, captions open) ◄──data───────────────────────────┘
 useLiveCaptions → "Name [ArSL]"                      SignCallback → Spring POST (best-effort)
```

Model weights are **provisioned at agent startup** (download-if-missing), not on
the first meeting join.

---

## 2. Design decisions (the "why", as built)

These are referenced by the `KD-n` tags in `translator.py` / `config.py` comments.

- **KD-1 — Provisioning mirrors the video-upload feature.** Weights come from the
  **public** repo [`A-m-r/GP_Ishara_models`](https://huggingface.co/A-m-r/GP_Ishara_models),
  folder **`video_upload/`** — the realtime feature **reuses the same checkpoints**
  as the upload worker (same Conformer + Gloss→Text models), so there is no separate
  folder. Locally: **download-if-missing** into `ai/sign-agent/assets/video_upload/`,
  reused with no network call afterwards. Docker: **baked at build time**. Revision
  pinned by `HF_REVISION` (floats on `main`; set a commit SHA to lock).
- **KD-2 — The window is already normalised.** The browser sends body-centric
  normalised `(T, 172)` frames, so `translate()` does **only** `tensor → Conformer →
  CTC decode` — no MediaPipe, no `normalise_sequence` server-side. (Double-normalising
  would silently wreck accuracy.)
- **KD-3 — Full pipeline, natural text in logs.** On a *finalized* gloss the
  Gloss→Text model runs and logs `sign full-pipeline: gloss=… → text=…` for
  validation. The **client stream still carries the gloss**; streaming natural text
  to clients is deferred (§6). Toggle with `SIGN_LOG_GLOSS2TEXT`.
- **KD-4 — Gating + debounce.** Windows whose CTC blank ratio exceeds
  `SIGN_BLANK_RATIO_MAX` are dropped (`is_final=False`); a gloss is only marked
  `final` after it repeats across `SIGN_STABILITY_WINDOWS` windows. This collapses the
  ~98%-overlap duplicate stream and suppresses low-confidence windows.
- **KD-5 — Out-of-distribution quality is a tuning task.** The Conformer was trained
  on segmented isolated clips; arbitrary sliding windows are out-of-distribution.
  Expect flicker/spurious glosses; the knobs above plus `SIGN_WINDOW_SECONDS` /
  `SIGN_STRIDE_SECONDS` are the levers. Not a one-shot config flip.
- **KD-6 — Lazy load + prewarm + lock.** The model loads on first `translate()` or
  `warmup()`; a `threading.Lock` serialises the shared model across the per-signer
  worker threads (`asyncio.to_thread`). `prewarm_fnc` warms each job subprocess.
- **KD-7 — Public repo, no token.** No `HF_TOKEN` is needed anywhere.

---

## 3. Files

### Ported from `ai/production` (verbatim — the proven offline model code)
| File | Role |
|---|---|
| `conformer_model.py` | `SignLanguageConformer`, `ctc_greedy_decode`, `run_inference_on_chunk` |
| `gloss_to_text_model.py` | `GlossToTextTransformer`, `Vocabulary`, `translate_glosses` |
| `model_loader.py` | `load_model`, `load_gloss2text_model` (checkpoint → eval-mode model) |

### New / changed in `ai/sign-agent/`
| File | Change |
|---|---|
| `provision.py` | **NEW** — `ensure_local(repo, rev, folder, file)` download-if-missing into `assets/<folder>/`; lazy `huggingface_hub` import; public repo, no token (KD-1/KD-7) |
| `translator.py` | **`ConformerTranslator`** behind the `Translator` protocol: `provision()` (download-only), `_ensure_model()` (load both models), `translate()` (KD-2/KD-3/KD-4), `warmup()`; `build_translator()` `"model"` branch wired |
| `config.py` | `sign_model_repo`/`revision`/`folder`/`file`/`gloss2text_file` + `blank_ratio_max`/`stability_windows`/`log_gloss2text` |
| `agent.py` | `prewarm_fnc=_prewarm` (warm load per subprocess); **startup provisioning** in `__main__` (`TRANSLATOR.provision()` before `cli.run_app` — downloads now, not on join) |
| `requirements-model.txt` | `torch`, `huggingface_hub`, `numpy` |
| `Dockerfile` | bake-at-build step (`INSTALL_MODELS=true`) pulling `video_upload/` weights at `HF_REVISION` |
| `.dockerignore` / `.gitignore` | ignore `assets/` (don't clobber baked weights / don't commit multi-GB `.pt`) |
| `tests/test_keypoint_buffer.py` | `Config` fixture extended with the new fields (15 tests still pass) |

---

## 4. Configuration

| Env var | Default | Meaning |
|---|---|---|
| `SIGN_BACKEND` | `model` | `mock` \| `model` |
| `SIGN_MODEL_REPO` | `A-m-r/GP_Ishara_models` | public HF repo |
| `HF_REVISION` | `main` | pin to a commit SHA to lock a version |
| `SIGN_MODEL_FOLDER` | `video_upload` | repo subfolder holding the checkpoints |
| `SIGN_MODEL_FILE` | `MODEL_CHECKPOINT.pt` | Conformer (sign→gloss) |
| `SIGN_GLOSS2TEXT_FILE` | `GLOSS2TEXT_CHECKPOINT.pt` | Gloss→Text |
| `SIGN_LOG_GLOSS2TEXT` | `1` | log gloss→text on finals (KD-3) |
| `SIGN_BLANK_RATIO_MAX` | `0.99` | drop windows above this blank ratio (KD-4) |
| `SIGN_STABILITY_WINDOWS` | `3` | repeats before a gloss is final (KD-4) |

No token is ever required (public repo). `.env.example` ships these defaults.

---

## 5. Run it

```powershell
cd ai\sign-agent
.venv\Scripts\python.exe -m pip install -r requirements-model.txt   # torch + hub
.venv\Scripts\python.exe agent.py dev
```

On startup the log shows `checking/provisioning sign models at startup…` and, if
the checkpoints aren't already cached, the download. On a finalized gloss you'll see
`sign full-pipeline: gloss=… → text=…`.

Tests (mock logic, no GPU/network):
```powershell
.venv\Scripts\python.exe -m pytest tests/ -q   # 15 passed
```

---

## 6. Known gaps / deferred (not bugs)

1. **Frontend still mock.** `useSignKeypointPublisher.ts` sends `_buildMockFrame()`
   noise. Real output requires MediaPipe Holistic (JS/WASM) at 24 FPS with body-centric
   normalisation matching `normalise_sequence()`. **This is the real blocker.**
2. **Natural text not streamed.** Gloss→text runs and is *logged* on finals; pushing it
   into the client stream (e.g. on the `signing-ctrl` stop event) is the next increment.
3. **Quality tuning (KD-5).** Out-of-distribution sliding-window decode needs
   blank-ratio / stability / window-stride tuning before it's usable.
4. **No `sign-agent` Docker service.** Runs as a host venv; containerize per the
   skeleton doc §5.1 (host LAN IP for ICE — `LIVEKIT_NODE_IP`).
5. **Spring persistence endpoint absent.** `SignCallback` POSTs to a handler that
   doesn't exist yet; persistence no-ops (best-effort by design).
6. **Manual segmentation mode.** As an alternative to the continuous sliding-window decode, a manual SPACE-key segment-then-infer mode is supported. For implementation and boundary protocol details, see the segmentation plan in [REALTIME_SIGN_SEGMENTATION_PLAN.md](./REALTIME_SIGN_SEGMENTATION_PLAN.md).
