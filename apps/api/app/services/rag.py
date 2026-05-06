"""RAG retrieval and prompt assembly for tour generation."""
from __future__ import annotations

import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.models import ContentChunk

WORDS_PER_SECOND_SPOKEN = 2.5


async def retrieve_chunks_for_place(
    session: AsyncSession,
    *,
    place_id: uuid.UUID,
    query_embedding: list[float],
    k: int = 8,
) -> Sequence[ContentChunk]:
    """Top-k chunks for a place ranked by cosine similarity to the query embedding."""
    stmt = (
        select(ContentChunk)
        .where(ContentChunk.place_id == place_id)
        .order_by(ContentChunk.embedding.cosine_distance(query_embedding))
        .limit(k)
    )
    return (await session.execute(stmt)).scalars().all()


def assemble_rag_prompt(
    *,
    place_name: str,
    persona_brief: str,
    length_seconds: int,
    chunks: Sequence[ContentChunk],
) -> tuple[str, list[dict]]:
    """Return (user_message, source_refs) ready to send with the system prompt."""
    sources_block_lines: list[str] = []
    source_refs: list[dict] = []
    for index, chunk in enumerate(chunks, start=1):
        sources_block_lines.append(f"[{index}] {chunk.text.strip()}")
        source_refs.append(
            {"index": index, "source": chunk.source, "url": chunk.source_url}
        )

    user = (
        f"PLACE: {place_name}\n"
        f"PERSONA BRIEF: {persona_brief}\n"
        f"TARGET LENGTH: {length_seconds} seconds of spoken narration "
        f"(~{int(length_seconds * WORDS_PER_SECOND_SPOKEN)} words).\n\n"
        f"SOURCES:\n" + "\n\n".join(sources_block_lines) + "\n\n"
        f"Write the narration now."
    )
    return user, source_refs
