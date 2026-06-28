# Handoff — Meeting Summarization

Branch: `ISH-25-MEETING-SUMMARY`. Status: **feature-complete, builds green, not yet run end-to-end.**

## Goal

Let a host generate an AI summary of a meeting:
- Host toggles **Generate AI summary** (off by default, host-only) **and picks AR or EN**.
- All participants see a "capturing for summary" indicator (consent signal).
- After the meeting ends, the captured transcript is summarized by an LLM in the chosen language.
- Every attendee is emailed a link; they view it on the site and can download a PDF.

**Decisions that shape everything:** the summarizer is **text-only** — it consumes the persisted
transcript (speech captions `ASR` + sign captions `SLR` + chat), **not** audio/video. So there is
**no video recording / LiveKit Egress** (out of scope). The worker has a `SUMMARY_BACKEND=mock|model`
toggle (mirrors `ASR_BACKEND`); `mock` is the default demo path, `model` runs the real Qwen pipeline.
PDF is **client-side** (jspdf + html2canvas). See `docs/` plan and the memory note for rationale.

## Architecture / flow

```
Host enables (HostControlsSidebar, picks AR/EN) → confirm dialog → indicator for everyone
   backend: CaptionDemandService.holdForSummary (pins room captionsActive → ASR runs + persists,
            WITHOUT touching per-participant captionsOpen, so captions are NOT broadcast to non-watchers)
          + LiveKitService.setRoomSummaryActive (room flag → "Capturing for summary" badge)
Meeting ENDED (host end OR room_finished webhook) → SummaryDispatchService.onMeetingEnded:
   assemble segments from captions(ASR+SLR ordered by spokenAt) + chat → create Summary(QUEUED)
   → publish SummaryMessage to summary.queue (after-commit)
ai/summary-agent consumes → summarize (mock | model=Qwen, per-segment language conversion)
   → POST /internal/meetings/{code}/summary  (X-Worker-Secret)
backend SummaryCallbackService → Summary(COMPLETED|FAILED) → email every attendee
Frontend: dashboard "View Summary" (ended meetings) → /meetings/{code}/summary
   → useSummaryPolling → render (RTL for Arabic) → Download PDF
```

Capture vs. broadcast is decoupled **by design**: room `captionsActive` makes the agent *run* ASR;
per-participant `captionsOpen` controls who *receives* captions. Summary only holds the former.

## Current state of the code

All three layers build clean:
- Backend `./mvnw -DskipTests compile` → **OK**
- `ai/summary-agent` `python -m py_compile` → **OK**
- Frontend `npm run build` (tsc -b + vite) → **OK** (jspdf/html2canvas code-split into lazy chunks)
- `graphify update .` ran clean (4130 nodes / 7019 edges)

**Schema:** Hibernate `ddl-auto: update` adds the new columns/tables. New: `captions.source`
(default `'ASR'`), `summaries.status` + `summaries.language` + `summaries.error_message`,
`meetings.summary_enabled` + `meetings.summary_language`. A fresh DB (`docker compose down -v`) is the
clean path if a `summary.queue` arg mismatch (PRECONDITION_FAILED) ever appears.

### Files created
- Backend
  - `model/enums/CaptionSource.java`, `model/enums/SummaryStatus.java`, `model/enums/SummaryLanguage.java`
  - `dto/caption/SignTranslationCallbackRequest.java`
  - `dto/summary/SummaryEnableRequest.java`, `SummaryCallbackRequest.java`, `SummaryMessage.java`, `SummarySegment.java`
  - `mapper/SummaryMapper.java`
  - `service/summary/{SummaryService,SummaryDispatchService,SummaryProducer,SummaryCallbackService}.java`
  - `controller/SummaryController.java`, `controller/SummaryCallbackController.java`
- Worker: `ai/summary-agent/{settings,callback,summarizer,agent}.py`, `requirements.txt`,
  `requirements-model.txt`, `Dockerfile`, `README.md`
- Frontend
  - `hooks/useSummaryPolling.ts`
  - `pages/meeting-summary/MeetingSummary.tsx` + `.module.css`

### Files modified
- Backend: `model/Caption.java` (+source), `model/Summary.java` (+status/language/errorMessage),
  `model/Meeting.java` (+summaryEnabled/summaryLanguage), `dto/summary/SummaryResponse.java`,
  `service/meeting/CaptionService.java` (recordSignTranslations + source=ASR),
  `service/meeting/CaptionDemandService.java` (summary hold), `service/LiveKitService.java`
  (setRoomSummaryActive), `service/meeting/MeetingLifecycleService.java` (hook end paths),
  `service/email/EmailService.java` (sendSummaryReady),
  `controller/CaptionCallbackController.java` (+ /sign-translations),
  `config/RabbitMQConfig.java` (summary topology),
  `repository/{CaptionRepository,SummaryRepository,MeetingParticipantRepository}.java`,
  `resources/application.yml` (`app.frontend.base-url`)
- Frontend: `types/meeting.types.ts`, `utils/livekitMetadata.ts`, `services/meeting.service.ts`,
  `App.tsx`, `pages/dashboard/components/meeting-card/MeetingCard.tsx`,
  `pages/MeetingRoom/MeetingRoom.tsx`,
  `pages/MeetingRoom/components/HostControlsSidebar/HostControlsSidebar.tsx`,
  `pages/MeetingRoom/components/MeetingTopBar/MeetingTopBar.tsx`,
  `package.json` (+ jspdf, html2canvas)
- Infra/docs: `docker-compose.yml` (`summary-agent`, `summary` profile), `.env.example`

### Files likely to still need touching (active edit surface)
- `model/Summary.java` + `mapper/SummaryMapper.java` — `summaryFilePath` was **removed** here
  (unused; PDF is client-side). **Dead leftover:** `dto/summary/SummaryResponse.java` and the frontend
  `SummaryResponse` type still declare `summaryFilePath` (now always null). Remove for cleanliness.

## What was tried that failed / caveats

- **No build or integration failures** occurred — every backend compile, the Python compile, and the
  frontend build passed once written. The list below is minor self-corrections + genuine unknowns.
- **Plan was rejected twice** before approval: first revision added the language matrix + decoupling;
  the second clarified ASR/SLR terms. Not a code issue — captured here so the reasoning is traceable.
- **Edit-before-Read tooling slip:** first edit to `LiveKitService.java` was rejected because the file
  hadn't been Read in-session; fixed by reading then editing.
- **Top-bar indicator animation:** initially used an inline `animation: summaryPulse` referencing a
  keyframe that doesn't exist (inline styles can't define keyframes, and CSS-module keyframes get
  renamed). Removed it — the indicator is a static red dot. A pulse would need a global `@keyframes`.
- **NOT verified at runtime:** the backend context-load test was **not** run (needs a live
  DB/Rabbit/Redis), and the full docker E2E has **not** been executed. So: bean wiring is reasoned
  (no circular deps) but unproven; the real `model` backend path (Qwen import via `sys.path` into
  `ai/models/summarization of content/`, ~1.2 GB download) is **untested**.
- **Known rough edge:** "View Summary" shows on *all* ended meetings; ones that never enabled summary
  land on a friendly "Summary unavailable" state (404) rather than hiding the button — chosen to avoid
  an extra `hasSummary` query.
- **Sign capture dependency:** sign captions only persist when the signer is actually signing (the
  client sends keypoints). Step 0 added the missing backend handler; client keypoint-send logic was
  left untouched.

## Next step I would take

1. **Run the E2E** to convert "reasoned" into "verified":
   ```bash
   docker compose down -v
   docker compose --profile summary up -d --build   # SUMMARY_BACKEND defaults to mock
   ```
   Host a meeting → Host Controls → enable summary (pick EN) → confirm. Check a **second**
   participant who didn't open captions sees the badge but **no captions**. Chat, let captions run,
   end the meeting. Verify in Adminer (`:8081`): `captions.source` has both `ASR` and `SLR` rows;
   `summaries` row goes `QUEUED → COMPLETED`. Verify the attendee email (Mailtrap) and that
   `/meetings/{code}/summary` renders + **Download PDF** works.
2. If green, smoke-test `SUMMARY_BACKEND=model` on the host (not Docker) per
   `ai/summary-agent/README.md`.
3. Small cleanups: remove the dead `summaryFilePath` from `SummaryResponse` (DTO + FE type).
4. Optional (asked of the user, pending): live in-app toast on completion (mirror translation
   notification); tighten "View Summary" to only show when a summary exists.
5. Commit — **user-driven** (do not commit unprompted).
