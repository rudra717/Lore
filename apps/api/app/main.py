from fastapi import FastAPI

from app.config import settings  # noqa: F401  -- ensures env loads
from app.routers import places, tours

app = FastAPI(title="Lore API", version="0.0.1")
app.include_router(places.router)
app.include_router(tours.router)


@app.get("/healthz")
async def healthz() -> dict[str, str]:
    return {"status": "ok"}
