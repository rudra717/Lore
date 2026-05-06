from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings  # noqa: F401  -- ensures env loads
from app.observability import init_observability
from app.routers import ingest, meta, places, search, tours

init_observability()

app = FastAPI(title="Lore API", version="0.0.1")

# Dev-only CORS: web at :5173, smoke scripts at :3000. Tighten for prod.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(places.router)
app.include_router(tours.router)
app.include_router(search.router)
app.include_router(ingest.router)
app.include_router(meta.router)


@app.get("/healthz")
async def healthz() -> dict[str, str]:
    return {"status": "ok"}
