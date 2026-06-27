import asyncio
import json
import logging
import uuid

import numpy as np
from livekit import rtc
from livekit.agents import (
    AutoSubscribe,
    JobContext,
    WorkerOptions,
    WorkerPermissions,
    cli,
)

from audio_buffer import AudioChunker
from callback import CaptionCallback
from config import Config
from transcriber import RoutingTranscriber, Transcriber, build_transcriber
from vad import is_speech

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("caption-agent")

CONFIG = Config.from_env()

# Build the transcriber once per worker process (not per job). Weights load lazily on first use,
# so a process that handles several meetings keeps each model warm across them instead of paying
# a cold reload every meeting. Construction is cheap; nothing loads until transcribe()/warmup().
TRANSCRIBER = build_transcriber(CONFIG)


def _prewarm(_proc) -> None:
    """Load ASR models into memory before the first job runs in this subprocess.

    Files are already on disk (provisioned at startup); this only does torch.load.
    No-op in mock mode.
    """
    _warm(TRANSCRIBER, "en")    # loads faster-whisper (files already on disk from startup)
    _warm(TRANSCRIBER, "EGY")   # loads NeMo (files already on disk from startup)


def _warm(transcriber: Transcriber, language: str) -> None:
    """Best-effort background model preload; the lazy path still covers first use on failure."""
    try:
        transcriber.warmup(language)
    except Exception:  # noqa: BLE001 - warmup must never break captioning
        logger.exception("model warmup failed for lang=%s", language)


def _participant_language(participant: rtc.RemoteParticipant) -> str:
    """Read spokenLanguageCode from existing participant metadata; default 'en'"""
    try:
        meta = json.loads(participant.metadata or "{}")
        return meta.get("spokenLanguageCode") or "en"
    except (json.JSONDecodeError, TypeError):
        return "en"


def _captions_active(room: rtc.Room) -> bool:
    """Demand gate: the backend sets room.metadata.captionsActive while someone is watching.

    Read live (not cached) so the gate reflects subscribe/unsubscribe within one chunk. When
    inactive we keep draining audio but skip ASR — no captions are produced until a client asks.
    """
    try:
        meta = json.loads(room.metadata or "{}")
        return bool(meta.get("captionsActive"))
    except (json.JSONDecodeError, TypeError):
        return False


def _speaker_user_id(participant: rtc.RemoteParticipant) -> int | None:
    """Participant identity == backend user id; None if it is not numeric (e.g. an agent)."""
    try:
        return int(participant.identity)
    except (TypeError, ValueError):
        return None


def _caption_watchers(room: rtc.Room) -> list[str]:
    """Identities of participants who currently have their captions panel open.

    Each client sets ``captionsOpen`` in its LiveKit metadata while watching; we deliver caption
    data only to these identities so users with captions closed never receive the stream.
    """
    watchers: list[str] = []
    for participant in room.remote_participants.values():
        try:
            meta = json.loads(participant.metadata or "{}")
        except (json.JSONDecodeError, TypeError):
            meta = {}
        if meta.get("captionsOpen"):
            watchers.append(participant.identity)
    return watchers


async def _caption_track(
    ctx: JobContext,
    transcriber: Transcriber,
    participant: rtc.RemoteParticipant,
    track: rtc.Track,
    callback: CaptionCallback,
) -> None:
    chunker = AudioChunker(chunk_samples=CONFIG.chunk_samples)
    speaker_user_id = _speaker_user_id(participant)
    # Track which language we've kicked off a background warmup for, so we preload the model once
    # per language (and again if the speaker switches), not on every chunk.
    warmed_lang: str | None = None
    warm_tasks: set[asyncio.Task] = set()
    logger.info(
        "captioning track %s from %s (lang=%s)",
        track.sid, participant.identity, _participant_language(participant),
    )

    # AudioStream resamples + downmixes to 16kHz mono for us.
    audio_stream = rtc.AudioStream(
        track, sample_rate=CONFIG.sample_rate, num_channels=1
    )
    try:
        async for event in audio_stream:
            frame = event.frame
            samples = (
                np.frombuffer(bytes(frame.data), dtype=np.int16).astype(np.float32) / 32768.0
            )
            for chunk in chunker.push(samples):
                if not _captions_active(ctx.room):
                    continue
                # Re-read per chunk so a mid-meeting spoken-language change (updated in the
                # participant's LiveKit metadata) re-routes ASR to the right model immediately.
                language = _participant_language(participant)
                # As soon as captions are active for this track — even during silence — start
                # loading this language's model in the background so the first caption isn't
                # blocked by a cold model load. Fires once per language (re-fires on a switch).
                if language != warmed_lang:
                    warmed_lang = language
                    wt = asyncio.create_task(asyncio.to_thread(_warm, transcriber, language))
                    warm_tasks.add(wt)
                    wt.add_done_callback(warm_tasks.discard)
                if not is_speech(chunk, CONFIG.vad_threshold):
                    continue
                # Offload ASR to a thread: real models are blocking CPU work and would
                # otherwise stall the event loop (and every other track + the LiveKit conn).
                result = await asyncio.to_thread(transcriber.transcribe, chunk, language)
                if result.text:
                    await _forward_caption(
                        ctx, participant, result.text, result.is_final, language
                    )
                    # Persist finalized utterances (best-effort; off the display path).
                    if result.is_final:
                        callback.enqueue(speaker_user_id, language, result.text)
    except Exception:  # noqa: BLE001 - log and stop captioning this track
        logger.exception("captioning stopped for track %s", track.sid)
    finally:
        await audio_stream.aclose()


async def _forward_caption(
    ctx: JobContext,
    participant: rtc.RemoteParticipant,
    text: str,
    is_final: bool,
    language: str,
) -> None:
    """Send one caption segment to only the participants watching captions.

    Published as a JSON data message on the "captions" topic, targeted via
    ``destination_identities`` so users with captions closed never receive it. The speaker
    identity and spoken language travel in the payload because the data sender is the agent
    (not the speaker). Skips entirely when nobody is watching.
    """
    watchers = _caption_watchers(ctx.room)
    if not watchers:
        return
    payload = json.dumps(
        {
            "id": uuid.uuid4().hex,
            "text": text,
            "speakerIdentity": participant.identity,
            "final": is_final,
            "spokenLanguageCode": language or None,
        }
    ).encode("utf-8")
    await ctx.room.local_participant.publish_data(
        payload, reliable=True, destination_identities=watchers, topic="captions"
    )


async def entrypoint(ctx: JobContext) -> None:
    await ctx.connect(auto_subscribe=AutoSubscribe.AUDIO_ONLY)
    logger.info(
        "caption agent joined room %s (backend=%s)", ctx.room.name, CONFIG.asr_backend
    )

    # Persistence callback (one per meeting); closed when the job shuts down.
    callback = CaptionCallback(CONFIG, ctx.room.name)
    callback.start()
    ctx.add_shutdown_callback(callback.aclose)

    # Reuse the process-level transcriber so any model loaded for an earlier meeting in this
    # worker stays warm for this one (shared across all speaker tracks; lazy per language).
    transcriber = TRANSCRIBER

    # track_sid -> running captioning task: dedupes starts and enables teardown.
    captioning: dict[str, asyncio.Task] = {}

    def start_captioning(track: rtc.Track, participant: rtc.RemoteParticipant) -> None:
        if track.kind != rtc.TrackKind.KIND_AUDIO or track.sid in captioning:
            return
        task = asyncio.create_task(_caption_track(ctx, transcriber, participant, track, callback))
        captioning[track.sid] = task
        task.add_done_callback(lambda _t, sid=track.sid: captioning.pop(sid, None))

    def stop_captioning(track_sid: str) -> None:
        task = captioning.get(track_sid)
        if task is not None:
            task.cancel()

    @ctx.room.on("track_subscribed")
    def on_track_subscribed(track, publication, participant):  # noqa: ANN001
        start_captioning(track, participant)

    @ctx.room.on("track_unsubscribed")
    def on_track_unsubscribed(track, publication, participant):  # noqa: ANN001
        stop_captioning(track.sid)

    @ctx.room.on("participant_disconnected")
    def on_participant_disconnected(participant):  # noqa: ANN001
        for pub in participant.track_publications.values():
            stop_captioning(pub.sid)

    # Cover audio tracks already subscribed before the handlers attached
    # (start_captioning dedupes against any track_subscribed events for the same sid).
    for participant in ctx.room.remote_participants.values():
        for pub in participant.track_publications.values():
            if pub.track is not None:
                start_captioning(pub.track, participant)


if __name__ == "__main__":
    # Provision model weights at agent startup (download-if-missing), so the slow
    # download happens now — not on the first meeting join. Download only; the
    # actual model load stays in _prewarm (per job subprocess). No-op for mock.
    if isinstance(TRANSCRIBER, RoutingTranscriber):
        logger.info("checking/provisioning ASR models at startup…")
        TRANSCRIBER.provision()
        logger.info("ASR models present — ready to start")

    cli.run_app(
        WorkerOptions(
            entrypoint_fnc=entrypoint,
            prewarm_fnc=_prewarm,
            agent_name="caption-agent",
            # NOTE: hidden=False. A hidden participant's published transcriptions are not
            # delivered to other participants (hidden makes it invisible to the SFU's relay to
            # peers), so with hidden=True the browser never receives any caption. The agent
            # publishes no camera/mic track, so being visible only adds it to the roster; the
            # frontend filters it out of the video grid by its non-numeric identity.
            permissions=WorkerPermissions(
                can_publish=True,
                can_subscribe=True,
                can_publish_data=True,
                can_update_metadata=False,
                hidden=False,
            ),
            ws_url=CONFIG.livekit_url,
            api_key=CONFIG.livekit_api_key,
            api_secret=CONFIG.livekit_api_secret,
        )
    )
