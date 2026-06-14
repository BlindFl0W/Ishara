import asyncio
import json
import logging
import uuid

import numpy as np
from livekit import rtc
from livekit.agents import AutoSubscribe, JobContext, WorkerOptions, cli

from audio_buffer import AudioChunker
from config import Config
from transcriber import build_transcriber
from vad import is_speech

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("caption-agent")

CONFIG = Config.from_env()


def _participant_language(participant: rtc.RemoteParticipant) -> str:
    """Read captionLanguageCode from existing participant metadata; default 'en'.

    (spokenLanguageCode-based routing arrives in the language-fields plan.)
    """
    try:
        meta = json.loads(participant.metadata or "{}")
        return meta.get("captionLanguageCode") or "en"
    except (json.JSONDecodeError, TypeError):
        return "en"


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
        aclose = getattr(audio_stream, "aclose", None)
        if aclose is not None:
            await aclose()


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

    @ctx.room.on("track_subscribed")
    def on_track_subscribed(track, publication, participant):  # noqa: ANN001
        if track.kind == rtc.TrackKind.KIND_AUDIO:
            asyncio.create_task(_caption_track(ctx, participant, track))

    # Cover audio tracks already subscribed before the handler attached.
    for participant in ctx.room.remote_participants.values():
        for pub in participant.track_publications.values():
            if pub.track is not None and pub.kind == rtc.TrackKind.KIND_AUDIO:
                asyncio.create_task(_caption_track(ctx, participant, pub.track))


if __name__ == "__main__":
    cli.run_app(
        WorkerOptions(
            entrypoint_fnc=entrypoint,
            # agent_name left empty => automatic dispatch to every room.
            ws_url=CONFIG.livekit_url,
            api_key=CONFIG.livekit_api_key,
            api_secret=CONFIG.livekit_api_secret,
        )
    )
