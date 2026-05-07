"""End-to-end ingestion: Wikipedia → Place rows + embedded ContentChunks.

The async function does the real work and is testable with mocked HTTP.
The Celery task wraps it: spins up an async session per task, runs the
async pipeline via asyncio.run, commits, and returns a summary dict.
"""
from __future__ import annotations

import os
import re
from typing import Any

from geoalchemy2.shape import from_shape
from shapely.geometry import Point
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.h3util import cells_for_point_multi_res
from shared.models import ContentChunk, Place
from worker.celery_app import celery_app
from worker.ingestion.chunker import chunk_text
from worker.ingestion.embed import embed_texts
from worker.ingestion.wikipedia import fetch_geo_articles, parse_geo_article

SLUG_RE = re.compile(r"[^a-z0-9]+")
MAX_PLACES_PER_INGEST = 80
COMMIT_EVERY_N_PLACES = 6


def _slugify(name: str) -> str:
    return SLUG_RE.sub("-", name.lower()).strip("-")


async def ingest_city_async(
    session: AsyncSession,
    *,
    center_lat: float,
    center_lng: float,
    radius_m: int,
    openai_key: str,
) -> dict[str, int]:
    geo = await fetch_geo_articles(center_lat, center_lng, radius_m)
    inserted_places = 0
    inserted_chunks = 0
    pending_since_commit = 0

    for article in geo:
        if inserted_places >= MAX_PLACES_PER_INGEST:
            break
        slug = _slugify(article["title"])
        existing = await session.execute(select(Place).where(Place.slug == slug))
        if existing.scalar_one_or_none() is not None:
            continue

        try:
            details = await parse_geo_article(article["title"])
        except Exception:
            continue
        cells = cells_for_point_multi_res(article["lat"], article["lon"])
        place = Place(
            name=article["title"],
            slug=slug,
            location=from_shape(Point(article["lon"], article["lat"]), srid=4326),
            h3_r7=cells[7],
            h3_r8=cells[8],
            h3_r9=cells[9],
            hero_image_url=details["hero_image_url"],
            source_refs={
                "wikipedia_pageid": article["pageid"],
                "wikipedia_url": details["source_url"],
            },
        )
        session.add(place)
        await session.flush()
        inserted_places += 1
        pending_since_commit += 1

        chunks = chunk_text(details["text"])
        if chunks:
            try:
                vectors = await embed_texts(chunks, api_key=openai_key)
            except Exception:
                vectors = []
            for text_chunk, vector in zip(chunks, vectors, strict=True):
                session.add(
                    ContentChunk(
                        place_id=place.id,
                        source="wikipedia",
                        source_url=details["source_url"],
                        text=text_chunk,
                        embedding=vector,
                    )
                )
                inserted_chunks += 1

        if pending_since_commit >= COMMIT_EVERY_N_PLACES:
            await session.commit()
            pending_since_commit = 0

    if pending_since_commit:
        await session.commit()

    return {"places_inserted": inserted_places, "chunks_inserted": inserted_chunks}


@celery_app.task(name="ingest_city", bind=True, max_retries=2)
def ingest_city_task(
    self, center_lat: float, center_lng: float, radius_m: int = 10000
) -> dict[str, Any]:
    import asyncio

    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    db_url = os.environ["DATABASE_URL"].replace(
        "postgresql+psycopg", "postgresql+asyncpg"
    )
    openai_key = os.environ["OPENAI_API_KEY"]

    async def runner() -> dict[str, int]:
        engine = create_async_engine(db_url)
        Session = async_sessionmaker(engine, expire_on_commit=False)
        async with Session() as session:
            summary = await ingest_city_async(
                session,
                center_lat=center_lat,
                center_lng=center_lng,
                radius_m=radius_m,
                openai_key=openai_key,
            )
            await session.commit()
        await engine.dispose()
        return summary

    return asyncio.run(runner())
