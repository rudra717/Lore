"""Token-aware text chunker for embedding.

cl100k_base is the encoding shared by OpenAI's text-embedding-3-small and
GPT-4 family — token counts here track what the embedding API will charge.
"""
from __future__ import annotations

import tiktoken

ENCODER = tiktoken.get_encoding("cl100k_base")


def chunk_text(
    text: str, *, target_tokens: int = 500, overlap_tokens: int = 50
) -> list[str]:
    if not text:
        return []
    tokens = ENCODER.encode(text)
    if len(tokens) <= target_tokens:
        return [text]
    chunks: list[str] = []
    start = 0
    while start < len(tokens):
        end = min(start + target_tokens, len(tokens))
        chunks.append(ENCODER.decode(tokens[start:end]))
        if end == len(tokens):
            break
        start = end - overlap_tokens
    return chunks
