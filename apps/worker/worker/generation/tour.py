"""Generate a tour: retrieve chunks, prompt Claude, write Tour row.

Prompt caching: the system prompt is reused across every tour, so we mark it
with cache_control=ephemeral. This cuts cost meaningfully once usage scales.
"""
from __future__ import annotations

import os
import uuid

import anthropic
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.models import ContentChunk, Place, Tour
from shared.prompts.loader import get_persona, load_tour_system_prompt
from worker.celery_app import celery_app
from worker.ingestion.embed import embed_texts

CLAUDE_MODEL = "claude-sonnet-4-6"
WORDS_PER_SECOND_SPOKEN = 2.5
DEFAULT_RAG_K = 8
MAX_OUTPUT_TOKENS = 1024


async def _call_claude(
    system_prompt: str, user_message: str, *, api_key: str
) -> str:
    client = anthropic.AsyncAnthropic(api_key=api_key)
    response = await client.messages.create(
        model=CLAUDE_MODEL,
        max_tokens=MAX_OUTPUT_TOKENS,
        system=[
            {
                "type": "text",
                "text": system_prompt,
                "cache_control": {"type": "ephemeral"},
            },
        ],
        messages=[{"role": "user", "content": user_message}],
    )
    return response.content[0].text


async def _retrieve_chunks(
    session: AsyncSession,
    place_id: uuid.UUID,
    query_embedding: list[float],
    k: int = DEFAULT_RAG_K,
) -> list[ContentChunk]:
    stmt = (
        select(ContentChunk)
        .where(ContentChunk.place_id == place_id)
        .order_by(ContentChunk.embedding.cosine_distance(query_embedding))
        .limit(k)
    )
    return list((await session.execute(stmt)).scalars().all())


async def generate_tour_async(
    session: AsyncSession,
    *,
    place_id: uuid.UUID,
    persona: str,
    language: str,
    length_seconds: int,
    anthropic_key: str,
    openai_key: str,
) -> Tour:
    cache_key = f"{place_id}:{persona}:{language}:{length_seconds}"
    existing = await session.execute(select(Tour).where(Tour.cache_key == cache_key))
    cached = existing.scalar_one_or_none()
    if cached is not None:
        return cached

    place = (
        await session.execute(select(Place).where(Place.id == place_id))
    ).scalar_one()
    persona_def = get_persona(persona)

    query_text = f"{place.name} {persona_def['voice_brief']}"
    query_vec = (await embed_texts([query_text], api_key=openai_key))[0]
    chunks = await _retrieve_chunks(session, place_id, query_vec)
    if not chunks:
        raise ValueError(f"No content chunks for place {place_id}")

    sources_block = "\n\n".join(
        f"[{i}] {chunk.text.strip()}" for i, chunk in enumerate(chunks, start=1)
    )
    user_message = (
        f"PLACE: {place.name}\n"
        f"PERSONA BRIEF: {persona_def['voice_brief']}\n"
        f"TARGET LENGTH: {length_seconds} seconds "
        f"(~{int(length_seconds * WORDS_PER_SECOND_SPOKEN)} words).\n\n"
        f"SOURCES:\n{sources_block}\n\n"
        f"Write the narration now."
    )
    system_prompt = load_tour_system_prompt()
    text = await _call_claude(system_prompt, user_message, api_key=anthropic_key)

    source_refs = [
        {"index": i, "source": chunk.source, "url": chunk.source_url}
        for i, chunk in enumerate(chunks, start=1)
    ]
    tour = Tour(
        place_id=place_id,
        persona=persona,
        language=language,
        length_seconds=length_seconds,
        text=text,
        source_refs=source_refs,
        cache_key=cache_key,
    )
    session.add(tour)
    await session.flush()
    return tour


@celery_app.task(name="generate_tour", bind=True, max_retries=2)
def generate_tour_task(
    self,
    place_id: str,
    persona: str,
    language: str,
    length_seconds: int,
) -> str:
    import asyncio

    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    db_url = os.environ["DATABASE_URL"].replace(
        "postgresql+psycopg", "postgresql+asyncpg"
    )

    async def runner() -> str:
        engine = create_async_engine(db_url)
        Session = async_sessionmaker(engine, expire_on_commit=False)
        async with Session() as session:
            tour = await generate_tour_async(
                session,
                place_id=uuid.UUID(place_id),
                persona=persona,
                language=language,
                length_seconds=length_seconds,
                anthropic_key=os.environ["ANTHROPIC_API_KEY"],
                openai_key=os.environ["OPENAI_API_KEY"],
            )
            await session.commit()
            tour_id = str(tour.id)
        await engine.dispose()
        return tour_id

    return asyncio.run(runner())
