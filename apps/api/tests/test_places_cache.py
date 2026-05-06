"""nearby_places_cached must hit Redis on the second call.

Conftest already redirects places_service._redis to db 15 and flushes per test,
so we just need to verify the cache key gets written and that subsequent calls
short-circuit the DB lookup.
"""
from __future__ import annotations

import pytest

from app.services import places_service
from app.services.places_service import insert_place, nearby_places_cached


@pytest.mark.asyncio
async def test_nearby_cache_hit_uses_cached_ids(session):
    await insert_place(
        session, name="Trevi", slug="trevi", lat=41.9009, lng=12.4833, importance=95
    )
    await session.commit()

    first = await nearby_places_cached(session, lat=41.9009, lng=12.4833, k=2)
    assert len(first) == 1
    first_ids = [str(p.id) for p in first]

    keys = await places_service._redis.keys("nearby:r9:*")
    assert len(keys) == 1

    second = await nearby_places_cached(session, lat=41.9009, lng=12.4833, k=2)
    assert [str(p.id) for p in second] == first_ids


@pytest.mark.asyncio
async def test_nearby_cache_key_shape(session):
    await insert_place(
        session, name="Pantheon", slug="pantheon", lat=41.8986, lng=12.4769, importance=90
    )
    await session.commit()

    await nearby_places_cached(session, lat=41.8986, lng=12.4769, k=3, limit=30)
    keys = await places_service._redis.keys("nearby:r9:*")
    assert len(keys) == 1
    key = keys[0]
    assert key.startswith("nearby:r9:")
    assert key.endswith(":k3:l30")

    ttl = await places_service._redis.ttl(key)
    assert 0 < ttl <= 60 * 30
