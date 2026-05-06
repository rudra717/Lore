"""On-demand city ingestion.

When a user opens the app from a region we haven't indexed yet, fire off
ingest_city for their h3-r7 tile. We dedupe by tile in Redis so concurrent
viewers in the same area don't pile up duplicate jobs.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.redis_client import get_redis
from app.schemas.ingest import IngestRequest, IngestResponse
from shared.h3util import cell_for_point
from shared.models import Place

router = APIRouter(prefix="/v1/ingest", tags=["ingest"])

CITY_TILE_RES = 7
INFLIGHT_TTL = 60 * 30  # 30 min — covers typical ingest run


def _enqueue_ingest(lat: float, lng: float, radius_m: int) -> str:
    from celery import Celery

    from app.config import settings

    client = Celery("lore-api-client", broker=settings.redis_url)
    result = client.send_task("ingest_city", args=[lat, lng, radius_m])
    return result.id


@router.post("", response_model=IngestResponse)
async def trigger_ingest(
    body: IngestRequest,
    session: AsyncSession = Depends(get_session),
) -> IngestResponse:
    cell_r7 = cell_for_point(body.lat, body.lng, CITY_TILE_RES)
    nearby_count = (
        await session.execute(
            select(func.count(Place.id)).where(Place.h3_r7 == cell_r7)
        )
    ).scalar_one()

    if nearby_count > 0:
        return IngestResponse(status="ready", cell_r7=cell_r7, nearby_count=nearby_count)

    redis = await get_redis()
    inflight_key = f"ingest:r7:{cell_r7}"
    existing = await redis.get(inflight_key)
    if existing:
        return IngestResponse(
            status="ingesting",
            task_id=existing if isinstance(existing, str) else existing.decode(),
            cell_r7=cell_r7,
            nearby_count=0,
        )

    task_id = _enqueue_ingest(body.lat, body.lng, body.radius_m)
    await redis.set(inflight_key, task_id, ex=INFLIGHT_TTL)
    return IngestResponse(
        status="queued", task_id=task_id, cell_r7=cell_r7, nearby_count=0
    )
