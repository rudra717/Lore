import pytest

from app.services.places_service import insert_place
from app.services.rag import assemble_rag_prompt, retrieve_chunks_for_place
from shared.models import ContentChunk


@pytest.mark.asyncio
async def test_retrieve_chunks_returns_top_k_for_place(session):
    place = await insert_place(
        session, name="Trevi", slug="trevi", lat=41.9009, lng=12.4833
    )
    for i in range(10):
        session.add(
            ContentChunk(
                place_id=place.id,
                source="wikipedia",
                source_url="https://en.wikipedia.org/wiki/Trevi_Fountain",
                text=f"chunk {i}",
                embedding=[0.01 * i] * 1536,
            )
        )
    await session.commit()

    query_vec = [0.05] * 1536
    chunks = await retrieve_chunks_for_place(
        session, place_id=place.id, query_embedding=query_vec, k=5
    )
    assert len(chunks) == 5
    assert all(c.place_id == place.id for c in chunks)


@pytest.mark.asyncio
async def test_retrieve_chunks_does_not_leak_other_places(session):
    a = await insert_place(session, name="A", slug="a", lat=41.9, lng=12.4)
    b = await insert_place(session, name="B", slug="b", lat=41.91, lng=12.41)
    session.add(ContentChunk(place_id=a.id, source="x", source_url="", text="A", embedding=[0.1] * 1536))
    session.add(ContentChunk(place_id=b.id, source="x", source_url="", text="B", embedding=[0.1] * 1536))
    await session.commit()

    chunks = await retrieve_chunks_for_place(
        session, place_id=a.id, query_embedding=[0.1] * 1536, k=10
    )
    assert len(chunks) == 1
    assert chunks[0].place_id == a.id


def test_assemble_rag_prompt_numbers_sources_and_includes_length():
    class _Chunk:
        def __init__(self, text, source, url):
            self.text = text
            self.source = source
            self.source_url = url

    chunks = [
        _Chunk("Built in 1762.", "wikipedia", "https://example.com/a"),
        _Chunk("Designed by Salvi.", "wikipedia", "https://example.com/b"),
    ]
    user, refs = assemble_rag_prompt(
        place_name="Trevi",
        persona_brief="calm, scholarly",
        length_seconds=90,
        chunks=chunks,
    )
    assert "PLACE: Trevi" in user
    assert "[1] Built in 1762." in user
    assert "[2] Designed by Salvi." in user
    assert "90 seconds" in user
    assert refs[0] == {"index": 1, "source": "wikipedia", "url": "https://example.com/a"}
