from fastapi import FastAPI

from app.config import settings  # noqa: F401  -- ensures env loads
from app.observability import init_observability
from app.routers import places, search, tours

init_observability()

app = FastAPI(title="Lore API", version="0.0.1")
app.include_router(places.router)
app.include_router(tours.router)
app.include_router(search.router)


@app.get("/healthz")
async def healthz() -> dict[str, str]:
    return {"status": "ok"}
