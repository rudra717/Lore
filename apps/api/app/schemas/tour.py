from __future__ import annotations

import uuid
from typing import Literal

from pydantic import BaseModel, Field


class TourGenerateRequest(BaseModel):
    place_id: uuid.UUID
    persona: str = "historian"
    language: str = "en"
    length_seconds: int = Field(90, ge=15, le=600)


class TourOut(BaseModel):
    id: uuid.UUID
    place_id: uuid.UUID
    persona: str
    language: str
    length_seconds: int
    text: str
    audio_url: str | None = None
    source_refs: list[dict]

    model_config = {"from_attributes": True}


class TourGenerateResponse(BaseModel):
    status: Literal["cached", "generating", "failed"]
    tour: TourOut | None = None
    task_id: str | None = None
    error: str | None = None
