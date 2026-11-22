"""Publicação no hub realtime (Phoenix) via /api/ingest — fire-and-forget:
falha ou config ausente nunca quebra o fluxo principal da Maria."""

import httpx

from ..config import get_settings


async def publicar(topico: str, evento: str, payload: dict) -> None:
    s = get_settings()
    if not s.realtime_url or not s.ingest_token:
        return
    try:
        async with httpx.AsyncClient(timeout=3.0) as cli:
            await cli.post(
                f"{s.realtime_url.rstrip('/')}/api/ingest",
                json={"topic": topico, "event": evento, "payload": payload},
                headers={"X-Ingest-Token": s.ingest_token},
            )
    except Exception:
        pass
