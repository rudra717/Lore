import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app
from app.services.places_service import insert_place


@pytest.mark.asyncio
async def test_nearby_endpoint_returns_h3_filtered_results(session):
    await insert_place(
        session, name="Trevi", slug="trevi", lat=41.9009, lng=12.4833, importance=95
    )
    await insert_place(
        session, name="Colosseum", slug="colosseum", lat=41.8902, lng=12.4924, importance=99
    )
    await session.commit()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get(
            "/v1/places/nearby", params={"lat": 41.9009, "lng": 12.4833, "k": 10}
        )

    assert response.status_code == 200
    data = response.json()
    assert "places" in data
    slugs = {p["slug"] for p in data["places"]}
    assert "trevi" in slugs
    assert "colosseum" in slugs
    assert data["center_cell_r9"] > 0
    assert data["k"] == 10


@pytest.mark.asyncio
async def test_place_detail_404_for_unknown(session):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/v1/places/00000000-0000-0000-0000-000000000000")
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_place_detail_returns_place(session):
    place = await insert_place(
        session, name="Trevi", slug="trevi-detail", lat=41.9009, lng=12.4833, importance=95
    )
    await session.commit()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get(f"/v1/places/{place.id}")
    assert response.status_code == 200
    body = response.json()
    assert body["slug"] == "trevi-detail"
    assert abs(body["lat"] - 41.9009) < 1e-4
    assert abs(body["lng"] - 12.4833) < 1e-4
