from __future__ import annotations

import uuid

from pydantic import BaseModel, Field


class PlaceOut(BaseModel):
    id: uuid.UUID
    name: str
    slug: str
    category: str | None = None
    importance: int = 0
    hero_image_url: str | None = None
    h3_r9: int
    lat: float
    lng: float

    model_config = {"from_attributes": True}


class NearbyResponse(BaseModel):
    places: list[PlaceOut]
    center_cell_r9: int
    k: int = Field(ge=0, le=50)
