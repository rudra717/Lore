from __future__ import annotations

import json
from collections.abc import Sequence

from geoalchemy2.shape import from_shape
from shapely.geometry import Point
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.redis_client import redis as _redis
from shared.h3util import PROXIMITY_RES, cell_for_point, cells_for_point_multi_res, k_ring
from shared.models import Place

NEARBY_TTL_SECONDS = 60 * 30  # 30 minutes


async def insert_place(
    session: AsyncSession,
    *,
    name: str,
    slug: str,
    lat: float,
    lng: float,
    category: str | None = None,
    importance: int = 0,
    hero_image_url: str | None = None,
    source_refs: dict | None = None,
) -> Place:
    cells = cells_for_point_multi_res(lat, lng)
    place = Place(
        name=name,
        slug=slug,
        location=from_shape(Point(lng, lat), srid=4326),
        h3_r7=cells[7],
        h3_r8=cells[8],
        h3_r9=cells[9],
        category=category,
        importance=importance,
        hero_image_url=hero_image_url,
        source_refs=source_refs or {},
    )
    session.add(place)
    await session.flush()
    return place


async def nearby_places(
    session: AsyncSession,
    *,
    lat: float,
    lng: float,
    k: int = 5,
    limit: int = 30,
) -> Sequence[Place]:
    center = cell_for_point(lat, lng, PROXIMITY_RES)
    ring = list(k_ring(center, k))
    stmt = (
        select(Place)
        .where(Place.h3_r9.in_(ring))
        .order_by(Place.importance.desc())
        .limit(limit)
    )
    return (await session.execute(stmt)).scalars().all()


async def nearby_places_cached(
    session: AsyncSession,
    *,
    lat: float,
    lng: float,
    k: int = 5,
    limit: int = 30,
) -> Sequence[Place]:
    """Cache key: H3 r9 cell + k. Every user inside the same 174m hex shares it."""
    center = cell_for_point(lat, lng, PROXIMITY_RES)
    cache_key = f"nearby:r9:{center}:k{k}:l{limit}"
    cached = await _redis.get(cache_key)
    if cached:
        ids = json.loads(cached)
        result = await session.execute(select(Place).where(Place.id.in_(ids)))
        by_id = {str(p.id): p for p in result.scalars().all()}
        return [by_id[i] for i in ids if i in by_id]

    places = await nearby_places(session, lat=lat, lng=lng, k=k, limit=limit)
    await _redis.set(
        cache_key, json.dumps([str(p.id) for p in places]), ex=NEARBY_TTL_SECONDS
    )
    return places
