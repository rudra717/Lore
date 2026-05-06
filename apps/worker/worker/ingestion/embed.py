"""Batch embedding via OpenAI text-embedding-3-small (1536 dims)."""
from __future__ import annotations

import httpx
from tenacity import retry, stop_after_attempt, wait_exponential

OPENAI_URL = "https://api.openai.com/v1/embeddings"
MODEL = "text-embedding-3-small"
EMBED_TIMEOUT_SECONDS = 60


@retry(stop=stop_after_attempt(3), wait=wait_exponential(min=1, max=10))
async def embed_texts(texts: list[str], *, api_key: str) -> list[list[float]]:
    if not texts:
        return []
    async with httpx.AsyncClient(timeout=EMBED_TIMEOUT_SECONDS) as client:
        response = await client.post(
            OPENAI_URL,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={"model": MODEL, "input": texts},
        )
        response.raise_for_status()
        data = response.json()["data"]
    return [item["embedding"] for item in sorted(data, key=lambda x: x["index"])]
