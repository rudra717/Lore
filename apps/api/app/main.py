from fastapi import FastAPI

from app.config import settings  # noqa: F401  -- ensures env loads
from app.routers import places

app = FastAPI(title="Lore API", version="0.0.1")
app.include_router(places.router)


@app.get("/healthz")
async def healthz() -> dict[str, str]:
    return {"status": "ok"}
