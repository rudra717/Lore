"""Shared test fixtures for API tests.

Critical (review fix H2): the API uses `Depends(get_session)` which reads
`settings.database_url` at import time. Tests must redirect that dependency
to `lore_test`. We do both:

1. Force `DATABASE_URL` BEFORE importing the app, so config caches the right value.
2. Build a dedicated engine on `lore_test` and install
   `app.dependency_overrides[get_session]` so router-level requests share the
   same fixture-built session as service-level tests.
"""
from __future__ import annotations

import os
from collections.abc import AsyncIterator

import pytest_asyncio
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

TEST_DB_URL = "postgresql+asyncpg://lore:lore@localhost:5432/lore_test"
TEST_REDIS_URL = "redis://localhost:6379/15"
os.environ["DATABASE_URL"] = TEST_DB_URL.replace("postgresql+asyncpg", "postgresql+psycopg")
os.environ["REDIS_URL"] = TEST_REDIS_URL

from app.db import get_session  # noqa: E402
from app.main import app  # noqa: E402
from app.services import places_service  # noqa: E402
from shared.models import Base  # noqa: E402


@pytest_asyncio.fixture
async def session() -> AsyncIterator[AsyncSession]:
    engine = create_async_engine(TEST_DB_URL)
    async with engine.begin() as conn:
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(engine, expire_on_commit=False)

    redis = Redis.from_url(TEST_REDIS_URL, decode_responses=True)
    await redis.flushdb()
    original_redis = places_service._redis
    places_service._redis = redis

    async with Session() as s:
        async def _override() -> AsyncIterator[AsyncSession]:
            yield s

        app.dependency_overrides[get_session] = _override
        try:
            yield s
        finally:
            app.dependency_overrides.pop(get_session, None)

    places_service._redis = original_redis
    await redis.aclose()
    await engine.dispose()
