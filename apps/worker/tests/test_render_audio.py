import pytest
import pytest_asyncio
from geoalchemy2.shape import from_shape
from shapely.geometry import Point
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from shared.h3util import cells_for_point_multi_res
from shared.models import Base, Place, Tour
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


async def _seed_tour(session, persona="historian"):
    cells = cells_for_point_multi_res(41.9, 12.5)
    place = Place(
        name="T", slug="t",
        location=from_shape(Point(12.5, 41.9), srid=4326),
        h3_r7=cells[7], h3_r8=cells[8], h3_r9=cells[9],
    )
    session.add(place)
    await session.flush()
    tour = Tour(
        place_id=place.id, persona=persona, language="en", length_seconds=60,
        text="Hello.", source_refs=[], cache_key=f"{place.id}:{persona}:en:60",
    )
    session.add(tour)
    await session.commit()
    return tour


@pytest.mark.asyncio
async def test_render_audio_sets_audio_url(session, monkeypatch):
    tour = await _seed_tour(session)

    async def fake_synth(*, text, voice_id, api_key):
        return b"audio-bytes"

    def fake_upload(audio, *, key, bucket, public_url):
        return f"{public_url}/{key}"

    monkeypatch.setattr(tour_mod, "synthesize", fake_synth)
    monkeypatch.setattr(tour_mod, "upload_to_r2", fake_upload)
    monkeypatch.setenv("ELEVENLABS_VOICE_ID_HISTORIAN", "voice_h")
    monkeypatch.setenv("CLOUDFLARE_R2_BUCKET", "lore-audio")
    monkeypatch.setenv("CLOUDFLARE_R2_PUBLIC_URL", "https://cdn.lore.app")

    updated = await tour_mod.render_tour_audio_async(
        session, tour_id=tour.id, elevenlabs_key="k"
    )
    await session.commit()
    assert updated.audio_url == f"https://cdn.lore.app/tours/{tour.id}.mp3"


@pytest.mark.asyncio
async def test_render_audio_raises_when_voice_env_missing(session, monkeypatch):
    tour = await _seed_tour(session, persona="historian")
    monkeypatch.delenv("ELEVENLABS_VOICE_ID_HISTORIAN", raising=False)

    with pytest.raises(RuntimeError, match="Missing voice id env var"):
        await tour_mod.render_tour_audio_async(
            session, tour_id=tour.id, elevenlabs_key="k"
        )


def test_render_tour_audio_task_is_registered():
    from worker.generation.tour import render_tour_audio_task
    assert render_tour_audio_task.name == "render_tour_audio"
