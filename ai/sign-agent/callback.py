import asyncio
import logging
from datetime import datetime, timezone

import httpx

from config import Config

logger = logging.getLogger("sign-agent.callback")

_BATCH_SIZE = 10
_FLUSH_INTERVAL = 2.0


class SignCallback:
    """Batches finalized sign-translation results and POSTs them to the Spring persistence endpoint.

    Decoupled from the live display path: failures are logged and dropped, never raised into the
    translation loop, so a backend hiccup cannot stall or break live sign output.
    One instance per job (meeting); call ``start()`` after connect and ``aclose()`` on shutdown.
    """

    def __init__(self, config: Config, meeting_code: str):
        self._url = f"{config.spring_url}/internal/meetings/{meeting_code}/sign-translations"
        self._headers = {"X-Worker-Secret": config.worker_secret}
        self._queue: asyncio.Queue[dict] = asyncio.Queue()
        self._client = httpx.AsyncClient(timeout=10.0)
        self._task: asyncio.Task | None = None

    def start(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self._run())

    def enqueue(self, signer_user_id: int | None, text: str) -> None:
        """Queue one finalized translation result (non-blocking)."""
        if signer_user_id is None or not text.strip():
            return
        self._queue.put_nowait(
            {
                "signerUserId": signer_user_id,
                "text": text,
                "producedAt": datetime.now(timezone.utc).isoformat(),
            }
        )

    async def _run(self) -> None:
        while True:
            batch = [await self._queue.get()]
            deadline = asyncio.get_event_loop().time() + _FLUSH_INTERVAL
            while len(batch) < _BATCH_SIZE:
                timeout = deadline - asyncio.get_event_loop().time()
                if timeout <= 0:
                    break
                try:
                    batch.append(await asyncio.wait_for(self._queue.get(), timeout=timeout))
                except asyncio.TimeoutError:
                    break
            await self._post(batch)

    async def _post(self, batch: list[dict]) -> None:
        try:
            response = await self._client.post(self._url, json=batch, headers=self._headers)
            if response.status_code >= 400:
                logger.warning(
                    "sign persist failed: %s %s",
                    response.status_code, response.text[:200],
                )
        except Exception:  # noqa: BLE001 — persistence is best-effort; never break sign output
            logger.exception("sign persist POST errored (dropping %d results)", len(batch))

    async def aclose(self) -> None:
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        await self._client.aclose()
