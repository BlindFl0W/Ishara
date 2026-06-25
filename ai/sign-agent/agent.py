import asyncio
import dataclasses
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

from callback import SignCallback
from config import Config
from constants import (
    BATCH_HEADER_SIZE,
    KEYPOINT_TOPIC,
    MIN_SEGMENT_FRAMES,
    SEGMENT_ACTION_END,
    SEGMENT_ACTION_START,
    SIGN_SEGMENT_TOPIC,
    SIGN_TEXT_TOPIC,
    SIGNER_TAG,
)
from keypoint_buffer import KeypointBuffer
from translator import ConformerTranslator, Translator, build_translator

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("sign-agent")
logger.setLevel(logging.INFO)

CONFIG = Config.from_env()

# Build the translator once per worker process so any model loaded for an earlier
# meeting stays warm across meetings. Construction is cheap; nothing loads until
# translate()/warmup() is first called.
TRANSLATORS: dict[str, Translator] = {}

def _get_translator(backend: str) -> Translator:
    if backend not in TRANSLATORS:
        conf = dataclasses.replace(CONFIG, sign_backend=backend)
        TRANSLATORS[backend] = build_translator(conf)
    return TRANSLATORS[backend]

def _prewarm(_proc) -> None:
    """Load the model before the first job so the first signer doesn't eat the
    cold start (KD-6). No-op for the mock backend."""
    if CONFIG.sign_backend == "mock":
        _get_translator("mock").warmup()
    else:
        _get_translator("model").warmup()
        _get_translator("wlasl").warmup()


# ── Helpers ───────────────────────────────────────────────────────────────────

def _caption_watchers(room: rtc.Room) -> list[str]:
    """Identities of participants who have their captions panel open.

    Reuses the same ``captionsOpen`` metadata flag set by the frontend for
    speech captions.  When the signer broadcasts ``signing-ctrl {action:start}``,
    all clients set ``captionsOpen=true``, so they automatically appear here.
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


def _signer_user_id(identity: str) -> int | None:
    """Participant identity == backend user id; None if non-numeric (e.g. an agent)."""
    try:
        return int(identity)
    except (TypeError, ValueError):
        return None


def _decode_keypoint_batch(data: bytes) -> tuple[int, np.ndarray, int] | None:
    """Parse the binary Float32Array batch from the wire.

    Layout (little-endian float32):
        [0]           = seq         (monotonic batch counter)
        [1]           = frameCount  N
        [2 .. 2+N*feature_dim) = N × feature_dim floats, row-major

    Returns (seq, frames_array, feature_dim) where frames_array has shape (N, feature_dim),
    or None on any parse error.
    """
    floats_count = len(data) // 4
    if floats_count < BATCH_HEADER_SIZE:
        logger.warning("keypoint batch too short: %d bytes", len(data))
        return None

    all_floats = np.frombuffer(data, dtype="<f4")   # little-endian float32
    seq = int(all_floats[0])
    n_frames = int(all_floats[1])
    
    if n_frames <= 0:
        return seq, np.empty((0, 0), dtype="<f4"), CONFIG.feature_dim

    inferred_dim = (floats_count - BATCH_HEADER_SIZE) // n_frames
    from constants import FEATURE_DIM, WLASL_FEATURE_DIM
    if inferred_dim not in (FEATURE_DIM, WLASL_FEATURE_DIM):
        inferred_dim = CONFIG.feature_dim

    expected = BATCH_HEADER_SIZE + n_frames * inferred_dim
    if floats_count < expected:
        logger.warning(
            "keypoint batch truncated: header says %d frames but only %d floats present",
            n_frames, floats_count,
        )
        return None

    frames = all_floats[BATCH_HEADER_SIZE : expected].reshape(n_frames, inferred_dim).copy()
    return seq, frames, inferred_dim


async def _forward_sign_text(
    room: rtc.Room,
    signer_identity: str,
    text: str,
    seq: int,
    is_final: bool,
) -> None:
    """Publish one sign-text result to all participants who have captions open.

    The payload mirrors the ``CaptionDataMessage`` shape used by the caption agent
    so ``useLiveCaptions`` can merge it into the same panel.  ``signerTag`` tells
    the frontend to append ``[ArSL]`` to the signer's display name.
    """
    watchers = _caption_watchers(room)
    if not watchers:
        return

    payload = json.dumps(
        {
            "id": uuid.uuid4().hex,
            "text": text,
            "speakerIdentity": signer_identity,
            "signerTag": SIGNER_TAG,
            "final": is_final,
            "seq": seq,
        }
    ).encode("utf-8")

    await room.local_participant.publish_data(
        payload,
        reliable=True,
        destination_identities=watchers,
        topic=SIGN_TEXT_TOPIC,
    )
    logger.debug(
        "sign-text '%s' from %s → %d watcher(s)", text, signer_identity, len(watchers)
    )


# ── Per-signer worker ─────────────────────────────────────────────────────────

async def _signer_worker(
    ctx: JobContext,
    identity: str,
    buffer: KeypointBuffer,
    get_translator_fn,
    callback: SignCallback,
    new_batch_event: asyncio.Event,
    stop_event: asyncio.Event,
    manual: bool = False,
) -> None:
    """Coroutine that drains one signer's KeypointBuffer and runs inference.

    Single-in-flight rule: if a translation is already running for this signer,
    the new window is dropped (counted in logs) rather than queued.  This keeps
    the output fresh (always from the latest window) instead of falling behind.

    In **manual** mode the trigger is an utterance ``end`` marker: the worker takes
    the whole accumulated segment (``take_segment``) and runs one finalizing
    inference (``is_segment=True``) instead of the stride-based sliding window.
    """
    in_flight = False
    dropped_windows = 0
    seq = 0

    while not stop_event.is_set():
        # Wait until a new batch / segment-end arrives or the signer disconnects.
        try:
            await asyncio.wait_for(new_batch_event.wait(), timeout=1.0)
        except asyncio.TimeoutError:
            continue
        new_batch_event.clear()

        if manual:
            window = buffer.take_segment()
            if window is None:
                continue
            if window.shape[0] < MIN_SEGMENT_FRAMES:
                logger.info(
                    "signer %s: segment too short (%d < %d frames) — skipping inference",
                    identity, window.shape[0], MIN_SEGMENT_FRAMES,
                )
                continue
        else:
            window = buffer.ready_window()
            if window is None:
                continue

        if in_flight:
            dropped_windows += 1
            logger.debug(
                "signer %s: dropping window (inference in flight) — total dropped: %d",
                identity, dropped_windows,
            )
            continue

        in_flight = True
        seq += 1
        current_seq = seq
        current_window = window

        async def _run_inference(w: np.ndarray, s: int, is_seg: bool) -> None:
            nonlocal in_flight
            try:
                translator = get_translator_fn()
                result = await asyncio.to_thread(translator.translate, w, is_seg)
                if result.text:
                    await _forward_sign_text(
                        ctx.room, identity, result.text, s, result.is_final
                    )
                    if result.is_final:
                        callback.enqueue(_signer_user_id(identity), result.text)
            except Exception:  # noqa: BLE001 — never crash the worker loop
                logger.exception("sign inference failed for signer %s", identity)
            finally:
                in_flight = False

        asyncio.create_task(_run_inference(current_window, current_seq, manual))

    logger.info(
        "signer %s worker stopped (total dropped windows: %d)", identity, dropped_windows
    )


# ── Entrypoint ────────────────────────────────────────────────────────────────

async def entrypoint(ctx: JobContext) -> None:
    # No video/audio subscription — we only need data channel messages.
    await ctx.connect(auto_subscribe=AutoSubscribe.SUBSCRIBE_NONE)
    logger.info(
        "sign-agent joined room %s (backend=%s)", ctx.room.name, CONFIG.sign_backend
    )

    callback = SignCallback(CONFIG, ctx.room.name)
    callback.start()
    ctx.add_shutdown_callback(callback.aclose)

    # Per-signer state: buffer + asyncio coordination primitives + running task.
    signer_buffers: dict[str, KeypointBuffer] = {}
    signer_events: dict[str, asyncio.Event] = {}     # signals new batch to worker
    signer_stops: dict[str, asyncio.Event] = {}      # signals worker to exit
    signer_tasks: dict[str, asyncio.Task] = {}

    def _get_or_create_signer(identity: str, feature_dim: int | None = None) -> tuple[KeypointBuffer, asyncio.Event]:
        if identity not in signer_buffers:
            buf = KeypointBuffer(CONFIG, signer_identity=identity, feature_dim=feature_dim)
            new_batch = asyncio.Event()
            stop = asyncio.Event()
            signer_buffers[identity] = buf
            signer_events[identity] = new_batch
            signer_stops[identity] = stop
            
            def get_trans():
                from constants import WLASL_FEATURE_DIM
                if CONFIG.sign_backend == "mock":
                    return _get_translator("mock")
                backend = "wlasl" if buf._feature_dim == WLASL_FEATURE_DIM else "model"
                return _get_translator(backend)

            task = asyncio.create_task(
                _signer_worker(
                    ctx, identity, buf, get_trans, callback, new_batch, stop,
                    manual=CONFIG.sign_segmentation == "manual",
                )
            )
            signer_tasks[identity] = task
            logger.info("sign-agent: started worker for signer %s", identity)
        return signer_buffers[identity], signer_events[identity]

    def _teardown_signer(identity: str) -> None:
        if identity in signer_stops:
            signer_stops[identity].set()
            signer_stops.pop(identity, None)
        if identity in signer_tasks:
            signer_tasks[identity].cancel()
            signer_tasks.pop(identity, None)
        signer_buffers.pop(identity, None)
        signer_events.pop(identity, None)
        logger.info("sign-agent: torn down signer %s", identity)

    @ctx.room.on("data_received")
    def on_data_received(
        data: rtc.DataPacket,
    ) -> None:
        topic = data.topic
        participant = data.participant
        if participant is None:
            return

        # Utterance boundaries (manual SPACE-key segmentation) — reliable JSON.
        # Open/close the signer's segment so only in-segment frames accumulate.
        if topic == SIGN_SEGMENT_TOPIC:
            try:
                msg = json.loads(bytes(data.data))
            except (json.JSONDecodeError, TypeError, ValueError):
                return
            buf, new_batch_event = _get_or_create_signer(participant.identity)
            action = msg.get("action")
            if action == SEGMENT_ACTION_START:
                buf.mark_segment_start()
            elif action == SEGMENT_ACTION_END:
                buf.mark_segment_end()
                new_batch_event.set()   # wake the worker to run inference now
            return

        # Keypoint batches (lossy binary) — the only other topic we consume.
        # The signing-ctrl broadcast is handled browser-side only and ignored here.
        if topic != KEYPOINT_TOPIC:
            return

        identity = participant.identity
        result = _decode_keypoint_batch(bytes(data.data))
        if result is None:
            return

        seq, frames, feature_dim = result
        buf, new_batch_event = _get_or_create_signer(identity, feature_dim)
        if feature_dim is not None and buf._feature_dim != feature_dim:
            logger.info("Signer %s changed feature_dim from %s to %s", identity, buf._feature_dim, feature_dim)
            buf._feature_dim = feature_dim
            buf._buf.clear()
            buf._new_since_emit = 0
            
        buf.push(frames)
        new_batch_event.set()

    @ctx.room.on("participant_disconnected")
    def on_participant_disconnected(participant: rtc.RemoteParticipant) -> None:
        _teardown_signer(participant.identity)

    logger.info("sign-agent ready — listening for sign-keypoints")


if __name__ == "__main__":
    # Provision model weights at agent startup (download-if-missing), so the slow
    # download happens now — not on the first meeting join. Download only; the
    # actual model load stays in _prewarm (per job subprocess). No-op for mock.
    if CONFIG.sign_backend in ("model", "wlasl"):
        logger.info("checking/provisioning models at startup…")
        _get_translator("model").provision()
        _get_translator("wlasl").provision()
        logger.info("sign models present — ready to start")

    cli.run_app(
        WorkerOptions(
            entrypoint_fnc=entrypoint,
            prewarm_fnc=_prewarm,
            # agent_name left empty => automatic dispatch to every room.
            # NOTE: hidden=False is required.  A hidden participant's published data
            # is not delivered to other participants by the SFU relay to peers, so
            # with hidden=True no browser would ever receive sign-text messages.
            # (Same footgun documented in caption-agent/agent.py.)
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
