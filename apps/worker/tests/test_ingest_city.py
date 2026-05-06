import pytest
import pytest_asyncio
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from shared.models import Base, ContentChunk, Place
from worker.ingestion import ingest_city as ic

TEST_DB_URL = "postgresql+asyncpg://lore:lore@localhost:5432/lore_test"


@pytest_asyncio.fixture
async def session():
    engine = create_async_engine(TEST_DB_URL)
    async with engine.begin() as conn:
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(engine, expire_on_commit=False)
    async with Session() as s:
        yield s
    await engine.dispose()


@pytest.mark.asyncio
async def test_ingest_city_inserts_places_and_chunks(session, monkeypatch):
    async def fake_geo(lat, lng, radius_m):
        return [
            {"pageid": 1, "title": "Trevi Fountain", "lat": 41.9009, "lon": 12.4833}
        ]

    async def fake_article(title):
        return {
            "text": "The Trevi Fountain is a fountain in Rome. " * 50,
            "hero_image_url": "https://example.com/trevi.jpg",
            "source_url": "https://en.wikipedia.org/wiki/Trevi_Fountain",
        }

    async def fake_embed(texts, api_key):
        return [[0.1] * 1536 for _ in texts]

    monkeypatch.setattr(ic, "fetch_geo_articles", fake_geo)
    monkeypatch.setattr(ic, "parse_geo_article", fake_article)
    monkeypatch.setattr(ic, "embed_texts", fake_embed)

    summary = await ic.ingest_city_async(
        session,
        center_lat=41.9,
        center_lng=12.49,
        radius_m=10000,
        openai_key="x",
    )
    await session.commit()

    places = (await session.execute(select(Place))).scalars().all()
    chunks = (await session.execute(select(ContentChunk))).scalars().all()
    assert len(places) == 1
    assert places[0].slug == "trevi-fountain"
    assert places[0].h3_r9 > 0
    assert len(chunks) >= 1
    assert summary == {"places_inserted": 1, "chunks_inserted": len(chunks)}


@pytest.mark.asyncio
async def test_ingest_city_skips_duplicate_slugs(session, monkeypatch):
    async def fake_geo(lat, lng, radius_m):
        return [
            {"pageid": 1, "title": "Trevi Fountain", "lat": 41.9009, "lon": 12.4833},
            {"pageid": 2, "title": "Trevi Fountain", "lat": 41.9010, "lon": 12.4834},
        ]

    async def fake_article(title):
        return {"text": "x" * 100, "hero_image_url": None, "source_url": ""}

    async def fake_embed(texts, api_key):
        return [[0.0] * 1536 for _ in texts]

    monkeypatch.setattr(ic, "fetch_geo_articles", fake_geo)
    monkeypatch.setattr(ic, "parse_geo_article", fake_article)
    monkeypatch.setattr(ic, "embed_texts", fake_embed)

    summary = await ic.ingest_city_async(
        session,
        center_lat=41.9,
        center_lng=12.49,
        radius_m=10000,
        openai_key="x",
    )
    assert summary["places_inserted"] == 1
