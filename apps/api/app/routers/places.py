import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from geoalchemy2.shape import to_shape
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.schemas.place import NearbyResponse, PlaceOut
from app.services.places_service import nearby_places_cached
from shared.h3util import PROXIMITY_RES, cell_for_point
from shared.models import Place

router = APIRouter(prefix="/v1/places", tags=["places"])


def _to_out(p: Place) -> PlaceOut:
    point = to_shape(p.location)
    return PlaceOut(
        id=p.id,
        name=p.name,
        slug=p.slug,
        category=p.category,
        importance=p.importance,
        hero_image_url=p.hero_image_url,
        h3_r9=p.h3_r9,
        lat=point.y,
        lng=point.x,
    )


@router.get("/nearby", response_model=NearbyResponse)
async def get_nearby(
    lat: float = Query(..., ge=-90, le=90),
    lng: float = Query(..., ge=-180, le=180),
    k: int = Query(5, ge=0, le=20),
    session: AsyncSession = Depends(get_session),
) -> NearbyResponse:
    places = await nearby_places_cached(session, lat=lat, lng=lng, k=k)
    center = cell_for_point(lat, lng, PROXIMITY_RES)
    return NearbyResponse(places=[_to_out(p) for p in places], center_cell_r9=center, k=k)


@router.get("/{place_id}", response_model=PlaceOut)
async def get_place(
    place_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
) -> PlaceOut:
    result = await session.execute(select(Place).where(Place.id == place_id))
    place = result.scalar_one_or_none()
    if place is None:
        raise HTTPException(status_code=404, detail="Place not found")
    return _to_out(place)
