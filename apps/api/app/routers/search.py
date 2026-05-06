"""Place search with H3 location bias.

Score = importance + 100 if user is in the same r8 cluster cell, +50 if in
the same r7 tile cell, +0 otherwise. Cheap integer index lookup, no PostGIS
distance math required.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from geoalchemy2.shape import to_shape
from sqlalchemy import case, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.schemas.place import PlaceOut
from shared.h3util import CLUSTER_RES, TILE_RES, cell_for_point
from shared.models import Place

router = APIRouter(prefix="/v1/search", tags=["search"])

R8_BOOST = 100
R7_BOOST = 50


@router.get("")
async def search(
    q: str = Query(..., min_length=1, max_length=120),
    lat: float | None = None,
    lng: float | None = None,
    limit: int = Query(20, ge=1, le=50),
    session: AsyncSession = Depends(get_session),
) -> dict:
    pattern = f"%{q}%"
    if lat is not None and lng is not None:
        bias_r8 = cell_for_point(lat, lng, CLUSTER_RES)
        bias_r7 = cell_for_point(lat, lng, TILE_RES)
        score = (
            case(
                (Place.h3_r8 == bias_r8, R8_BOOST),
                (Place.h3_r7 == bias_r7, R7_BOOST),
                else_=0,
            )
            + Place.importance
        )
    else:
        score = Place.importance

    stmt = (
        select(Place, score.label("score"))
        .where(Place.name.ilike(pattern))
        .order_by(score.desc())
        .limit(limit)
    )
    rows = (await session.execute(stmt)).all()
    out = []
    for place, _ in rows:
        point = to_shape(place.location)
        out.append(
            PlaceOut(
                id=place.id,
                name=place.name,
                slug=place.slug,
                category=place.category,
                importance=place.importance,
                hero_image_url=place.hero_image_url,
                h3_r9=place.h3_r9,
                lat=point.y,
                lng=point.x,
            ).model_dump(mode="json")
        )
    return {"results": out}
