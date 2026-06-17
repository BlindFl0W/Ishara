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
from config import Config
from transcriber import build_transcriber
from vad import is_speech

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("caption-agent")

CONFIG = Config.from_env()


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


async def _caption_track(
    ctx: JobContext,
    participant: rtc.RemoteParticipant,
    track: rtc.Track,
) -> None:
    transcriber = build_transcriber(CONFIG)
    chunker = AudioChunker(chunk_samples=CONFIG.chunk_samples)
    language = _participant_language(participant)
    logger.info(
        "captioning track %s from %s (lang=%s)", track.sid, participant.identity, language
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
                if not is_speech(chunk, CONFIG.vad_threshold):
                    continue
                result = transcriber.transcribe(chunk, language=language)
                if result.text:
                    await _forward_caption(
                        ctx, participant, track, result.text, result.is_final
                    )
    except Exception:  # noqa: BLE001 - log and stop captioning this track
        logger.exception("captioning stopped for track %s", track.sid)
    finally:
        await audio_stream.aclose()


async def _forward_caption(
    ctx: JobContext,
    participant: rtc.RemoteParticipant,
    track: rtc.Track,
    text: str,
    is_final: bool,
) -> None:
    """Publish a transcription segment attributed to `participant` (lk.transcription)."""
    segment = rtc.TranscriptionSegment(
        id=uuid.uuid4().hex,
        text=text,
        start_time=0,
        end_time=0,
        language="",
        final=is_final,
    )
    transcription = rtc.Transcription(
        participant_identity=participant.identity,
        track_sid=track.sid,
        segments=[segment],
    )
    await ctx.room.local_participant.publish_transcription(transcription)


async def entrypoint(ctx: JobContext) -> None:
    await ctx.connect(auto_subscribe=AutoSubscribe.AUDIO_ONLY)
    logger.info(
        "caption agent joined room %s (backend=%s)", ctx.room.name, CONFIG.asr_backend
    )

    # track_sid -> running captioning task: dedupes starts and enables teardown.
    captioning: dict[str, asyncio.Task] = {}

    def start_captioning(track: rtc.Track, participant: rtc.RemoteParticipant) -> None:
        if track.kind != rtc.TrackKind.KIND_AUDIO or track.sid in captioning:
            return
        task = asyncio.create_task(_caption_track(ctx, participant, track))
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
    cli.run_app(
        WorkerOptions(
            entrypoint_fnc=entrypoint,
            # agent_name left empty => automatic dispatch to every room.
            # hidden=True keeps the agent out of the participant roster, so it is
            # not rendered as a tile and not counted. It still subscribes to audio
            # and publishes transcription segments.
            permissions=WorkerPermissions(
                can_publish=True,
                can_subscribe=True,
                can_publish_data=True,
                can_update_metadata=False,
                hidden=True,
            ),
            ws_url=CONFIG.livekit_url,
            api_key=CONFIG.livekit_api_key,
            api_secret=CONFIG.livekit_api_secret,
        )
    )
