"""Tour generation + detail endpoints.

Cache-aware: a hit on (place, persona, language, length) returns immediately;
a miss enqueues the worker task by name (no cross-package import) and returns
a polling task id to the client.
"""
from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.schemas.tour import TourGenerateRequest, TourGenerateResponse, TourOut
from shared.models import Place, Tour

router = APIRouter(prefix="/v1/tours", tags=["tours"])


def _enqueue_generate(
    place_id: uuid.UUID, persona: str, language: str, length_seconds: int
):
    """Dispatch generate_tour by name. API stays decoupled from worker code."""
    from celery import Celery

    from app.config import settings

    client = Celery("lore-api-client", broker=settings.redis_url)
    return client.send_task(
        "generate_tour",
        args=[str(place_id), persona, language, length_seconds],
    )


@router.post("/generate", response_model=TourGenerateResponse)
async def generate(
    body: TourGenerateRequest,
    session: AsyncSession = Depends(get_session),
) -> TourGenerateResponse:
    cache_key = (
        f"{body.place_id}:{body.persona}:{body.language}:{body.length_seconds}"
    )
    cached = (
        await session.execute(select(Tour).where(Tour.cache_key == cache_key))
    ).scalar_one_or_none()
    if cached is not None:
        return TourGenerateResponse(
            status="cached", tour=TourOut.model_validate(cached)
        )

    place_exists = (
        await session.execute(select(Place.id).where(Place.id == body.place_id))
    ).scalar_one_or_none()
    if place_exists is None:
        return TourGenerateResponse(status="failed", error="place not found")

    try:
        result = _enqueue_generate(
            body.place_id, body.persona, body.language, body.length_seconds
        )
    except Exception:
        return TourGenerateResponse(
            status="failed",
            error="tour worker unavailable. start the celery worker and retry",
        )
    return TourGenerateResponse(status="generating", task_id=result.id)


@router.get("/{tour_id}", response_model=TourOut)
async def get_tour(
    tour_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
) -> TourOut:
    result = await session.execute(select(Tour).where(Tour.id == tour_id))
    tour = result.scalar_one_or_none()
    if tour is None:
        raise HTTPException(status_code=404, detail="Tour not found")
    return TourOut.model_validate(tour)
