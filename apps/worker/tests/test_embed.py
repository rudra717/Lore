import pytest
import respx
from httpx import Response

from worker.ingestion.embed import embed_texts


@pytest.mark.asyncio
@respx.mock
async def test_embed_texts_returns_one_vector_per_input():
    respx.post("https://api.openai.com/v1/embeddings").mock(
        return_value=Response(
            200,
            json={
                "data": [
                    {"embedding": [0.1] * 1536, "index": 0},
                    {"embedding": [0.2] * 1536, "index": 1},
                ],
                "model": "text-embedding-3-small",
            },
        )
    )
    vectors = await embed_texts(["hello", "world"], api_key="test")
    assert len(vectors) == 2
    assert all(len(v) == 1536 for v in vectors)


@pytest.mark.asyncio
@respx.mock
async def test_embed_texts_preserves_input_order_when_api_returns_unsorted():
    respx.post("https://api.openai.com/v1/embeddings").mock(
        return_value=Response(
            200,
            json={
                "data": [
                    {"embedding": [0.2] * 1536, "index": 1},
                    {"embedding": [0.1] * 1536, "index": 0},
                ],
                "model": "text-embedding-3-small",
            },
        )
    )
    vectors = await embed_texts(["first", "second"], api_key="test")
    assert vectors[0][0] == 0.1
    assert vectors[1][0] == 0.2


@pytest.mark.asyncio
async def test_embed_texts_returns_empty_for_empty_input():
    assert await embed_texts([], api_key="test") == []
