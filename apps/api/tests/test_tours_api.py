"""Tours endpoints — cache hit returns inline, miss enqueues task."""
import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app
from app.services.places_service import insert_place
from shared.models import Tour


async def _seed_place_with_cached_tour(session):
    place = await insert_place(
        session, name="Trevi", slug="trevi", lat=41.9009, lng=12.4833
    )
    tour = Tour(
        place_id=place.id,
        persona="historian",
        language="en",
        length_seconds=90,
        text="Cached narration.",
        source_refs=[],
        cache_key=f"{place.id}:historian:en:90",
        audio_url="https://cdn.lore.app/tours/x.mp3",
    )
    session.add(tour)
    await session.commit()
    return place.id, tour.id


@pytest.mark.asyncio
async def test_generate_returns_cached_immediately(session):
    place_id, tour_id = await _seed_place_with_cached_tour(session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post(
            "/v1/tours/generate",
            json={
                "place_id": str(place_id),
                "persona": "historian",
                "language": "en",
                "length_seconds": 90,
            },
        )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "cached"
    assert body["tour"]["id"] == str(tour_id)
    assert body["tour"]["text"] == "Cached narration."


@pytest.mark.asyncio
async def test_generate_returns_generating_for_miss(session, monkeypatch):
    place_id, _ = await _seed_place_with_cached_tour(session)

    enqueued: dict = {}

    def fake_enqueue(place_id, persona, language, length_seconds):
        enqueued.update({
            "place_id": place_id,
            "persona": persona,
            "language": language,
            "length_seconds": length_seconds,
        })

        class Result:
            id = "task-123"

        return Result()

    from app.routers import tours as tours_router
    monkeypatch.setattr(tours_router, "_enqueue_generate", fake_enqueue)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post(
            "/v1/tours/generate",
            json={
                "place_id": str(place_id),
                "persona": "historian",
                "language": "en",
                "length_seconds": 30,
            },
        )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "generating"
    assert body["task_id"] == "task-123"
    assert enqueued["length_seconds"] == 30


@pytest.mark.asyncio
async def test_get_tour_404_for_unknown(session):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/v1/tours/00000000-0000-0000-0000-000000000000")
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_get_tour_returns_tour(session):
    _, tour_id = await _seed_place_with_cached_tour(session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get(f"/v1/tours/{tour_id}")
    assert response.status_code == 200
    body = response.json()
    assert body["id"] == str(tour_id)
    assert body["audio_url"].endswith(".mp3")
