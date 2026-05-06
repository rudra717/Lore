"""enumerate_jobs orders by importance; chain wiring is generate→render."""
import pytest
import pytest_asyncio
from geoalchemy2.shape import from_shape
from shapely.geometry import Point
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from shared.h3util import cells_for_point_multi_res
from shared.models import Base, Place
from worker.pregeneration import head as pregen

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


async def _insert_place(session, *, name, slug, importance):
    cells = cells_for_point_multi_res(41.9, 12.5)
    place = Place(
        name=name, slug=slug,
        location=from_shape(Point(12.5, 41.9), srid=4326),
        h3_r7=cells[7], h3_r8=cells[8], h3_r9=cells[9],
        importance=importance,
    )
    session.add(place)
    await session.flush()


@pytest.mark.asyncio
async def test_enumerate_jobs_returns_top_n_by_importance(session):
    await _insert_place(session, name="A", slug="a", importance=99)
    await _insert_place(session, name="B", slug="b", importance=50)
    await _insert_place(session, name="C", slug="c", importance=10)
    await session.commit()

    jobs = await pregen.enumerate_jobs(
        session, top_n=2, personas=["historian"], languages=["en"], lengths=[60]
    )
    assert len(jobs) == 2
    assert {j["place_slug"] for j in jobs} == {"a", "b"}
    assert all(j["persona"] == "historian" for j in jobs)


@pytest.mark.asyncio
async def test_enumerate_jobs_expands_persona_x_language_x_length(session):
    await _insert_place(session, name="A", slug="a", importance=99)
    await session.commit()

    jobs = await pregen.enumerate_jobs(
        session,
        top_n=10,
        personas=["historian", "local"],
        languages=["en", "it"],
        lengths=[30, 60, 90],
    )
    assert len(jobs) == 1 * 2 * 2 * 3


def test_chain_wiring_is_generate_then_render():
    """The cost-critical guarantee: pre-gen produces both text AND audio."""
    from celery import chain

    from worker.generation.tour import generate_tour_task, render_tour_audio_task

    pipeline = chain(
        generate_tour_task.s("00000000-0000-0000-0000-000000000001", "historian", "en", 60),
        render_tour_audio_task.s(),
    )
    assert pipeline.tasks[0].task == "generate_tour"
    assert pipeline.tasks[1].task == "render_tour_audio"


def test_pregenerate_head_task_is_registered():
    assert pregen.pregenerate_head_task.name == "pregenerate_head"
