"""Search ranks ILIKE matches with H3-based location bias."""
import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app
from app.services.places_service import insert_place


@pytest.mark.asyncio
async def test_search_with_location_bias_prefers_local(session):
    await insert_place(
        session, name="Trevi Fountain", slug="trevi", lat=41.9009, lng=12.4833
    )
    await insert_place(
        session, name="Trevi Square", slug="trevi-square", lat=37.7, lng=-122.4
    )
    await session.commit()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get(
            "/v1/search", params={"q": "trevi", "lat": 41.9, "lng": 12.5}
        )
    assert response.status_code == 200
    results = response.json()["results"]
    assert results[0]["slug"] == "trevi"


@pytest.mark.asyncio
async def test_search_without_lat_lng_falls_back_to_importance(session):
    await insert_place(
        session, name="Boring Place", slug="boring", lat=41.9, lng=12.5,
        importance=10,
    )
    await insert_place(
        session, name="Boring Hotspot", slug="hotspot", lat=41.9, lng=12.5,
        importance=99,
    )
    await session.commit()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/v1/search", params={"q": "boring"})
    assert response.status_code == 200
    results = response.json()["results"]
    assert results[0]["slug"] == "hotspot"


@pytest.mark.asyncio
async def test_search_returns_empty_for_no_match(session):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/v1/search", params={"q": "nonexistent-xyz"})
    assert response.status_code == 200
    assert response.json()["results"] == []
