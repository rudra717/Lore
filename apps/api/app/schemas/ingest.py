from pydantic import BaseModel, Field


class IngestRequest(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    radius_m: int = Field(3000, ge=200, le=20000)


class IngestResponse(BaseModel):
    status: str  # "ready" | "ingesting" | "queued"
    task_id: str | None = None
    cell_r7: int
    nearby_count: int
