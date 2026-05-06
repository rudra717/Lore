"""Tour generation: retrieve chunks, prompt Claude (mocked), persist Tour row.

Place creation is inlined (instead of importing from `app`) to keep the worker
independent of the API package.
"""
from __future__ import annotations

import pytest
import pytest_asyncio
from geoalchemy2.shape import from_shape
from shapely.geometry import Point
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from shared.h3util import cells_for_point_multi_res
from shared.models import Base, ContentChunk, Place, Tour
from worker.generation import tour as tour_mod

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


async def _insert_place(session, *, name, slug, lat, lng):
    cells = cells_for_point_multi_res(lat, lng)
    place = Place(
        name=name,
        slug=slug,
        location=from_shape(Point(lng, lat), srid=4326),
        h3_r7=cells[7],
        h3_r8=cells[8],
        h3_r9=cells[9],
    )
    session.add(place)
    await session.flush()
    return place


@pytest.mark.asyncio
async def test_generate_tour_writes_tour_row(session, monkeypatch):
    place = await _insert_place(
        session, name="Trevi", slug="trevi", lat=41.9009, lng=12.4833
    )
    session.add(
        ContentChunk(
            place_id=place.id,
            source="wikipedia",
            source_url="https://en.wikipedia.org/wiki/Trevi_Fountain",
            text="The Trevi Fountain was completed in 1762.",
            embedding=[0.1] * 1536,
        )
    )
    await session.commit()

    async def fake_embed(texts, api_key):
        return [[0.1] * 1536]

    async def fake_claude(system_prompt, user_message, *, api_key):
        assert isinstance(system_prompt, str) and isinstance(user_message, str)
        assert api_key
        return "The Trevi Fountain was completed in 1762 [1]. It still flows today."

    monkeypatch.setattr(tour_mod, "embed_texts", fake_embed)
    monkeypatch.setattr(tour_mod, "_call_claude", fake_claude)

    result = await tour_mod.generate_tour_async(
        session,
        place_id=place.id,
        persona="historian",
        language="en",
        length_seconds=90,
        anthropic_key="x",
        openai_key="x",
    )
    await session.commit()

    assert result.text.startswith("The Trevi Fountain")
    assert result.cache_key == f"{place.id}:historian:en:90"
    assert result.source_refs[0]["url"].endswith("Trevi_Fountain")


@pytest.mark.asyncio
async def test_generate_tour_idempotent_on_cache_key(session, monkeypatch):
    """Second call with same (place, persona, lang, length) returns existing row."""
    place = await _insert_place(
        session, name="Trevi", slug="trevi", lat=41.9009, lng=12.4833
    )
    session.add(
        ContentChunk(
            place_id=place.id,
            source="wikipedia",
            source_url="https://en.wikipedia.org/wiki/Trevi_Fountain",
            text="Some chunk.",
            embedding=[0.1] * 1536,
        )
    )
    await session.commit()

    call_count = {"n": 0}

    async def fake_embed(texts, api_key):
        return [[0.1] * 1536]

    async def fake_claude(system_prompt, user_message, *, api_key):
        call_count["n"] += 1
        return f"narration {call_count['n']}"

    monkeypatch.setattr(tour_mod, "embed_texts", fake_embed)
    monkeypatch.setattr(tour_mod, "_call_claude", fake_claude)

    first = await tour_mod.generate_tour_async(
        session,
        place_id=place.id,
        persona="historian",
        language="en",
        length_seconds=90,
        anthropic_key="x",
        openai_key="x",
    )
    await session.commit()

    second = await tour_mod.generate_tour_async(
        session,
        place_id=place.id,
        persona="historian",
        language="en",
        length_seconds=90,
        anthropic_key="x",
        openai_key="x",
    )

    assert first.id == second.id
    assert call_count["n"] == 1, "second call must not invoke Claude"

    rows = (await session.execute(select(Tour))).scalars().all()
    assert len(rows) == 1


@pytest.mark.asyncio
async def test_generate_tour_raises_when_no_chunks(session, monkeypatch):
    place = await _insert_place(
        session, name="Empty", slug="empty", lat=41.9, lng=12.4
    )
    await session.commit()

    async def fake_embed(texts, api_key):
        return [[0.1] * 1536]

    monkeypatch.setattr(tour_mod, "embed_texts", fake_embed)

    with pytest.raises(ValueError, match="No content chunks"):
        await tour_mod.generate_tour_async(
            session,
            place_id=place.id,
            persona="historian",
            language="en",
            length_seconds=90,
            anthropic_key="x",
            openai_key="x",
        )
