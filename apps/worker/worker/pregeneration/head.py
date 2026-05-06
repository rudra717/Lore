"""Pre-generate the most important POIs so cache hits dominate user traffic.

Each (place, persona, language, length) combination becomes a Celery
chain: generate_tour → render_tour_audio. Without the chain, pre-generation
would warm only text and the audio cache would still cold-miss on first user.
"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.models import Place
from worker.celery_app import celery_app

DEFAULT_PERSONAS = ["historian"]
DEFAULT_LANGUAGES = ["en"]
DEFAULT_LENGTHS = [60, 90]


async def enumerate_jobs(
    session: AsyncSession,
    *,
    top_n: int,
    personas: list[str],
    languages: list[str],
    lengths: list[int],
) -> list[dict]:
    stmt = select(Place).order_by(Place.importance.desc()).limit(top_n)
    places = (await session.execute(stmt)).scalars().all()
    jobs: list[dict] = []
    for place in places:
        for persona in personas:
            for language in languages:
                for length in lengths:
                    jobs.append(
                        {
                            "place_id": str(place.id),
                            "place_slug": place.slug,
                            "persona": persona,
                            "language": language,
                            "length_seconds": length,
                        }
                    )
    return jobs


@celery_app.task(name="pregenerate_head")
def pregenerate_head_task(
    top_n: int = 100,
    personas: list[str] | None = None,
    languages: list[str] | None = None,
    lengths: list[int] | None = None,
) -> int:
    import asyncio
    import os

    from celery import chain
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    from worker.generation.tour import generate_tour_task, render_tour_audio_task

    db_url = os.environ["DATABASE_URL"].replace(
        "postgresql+psycopg", "postgresql+asyncpg"
    )

    async def runner() -> list[dict]:
        engine = create_async_engine(db_url)
        Session = async_sessionmaker(engine, expire_on_commit=False)
        async with Session() as session:
            jobs = await enumerate_jobs(
                session,
                top_n=top_n,
                personas=personas or DEFAULT_PERSONAS,
                languages=languages or DEFAULT_LANGUAGES,
                lengths=lengths or DEFAULT_LENGTHS,
            )
        await engine.dispose()
        return jobs

    jobs = asyncio.run(runner())
    for job in jobs:
        chain(
            generate_tour_task.s(
                job["place_id"],
                job["persona"],
                job["language"],
                job["length_seconds"],
            ),
            render_tour_audio_task.s(),
        ).apply_async()
    return len(jobs)
