"""Persona + system-prompt loader. lru_cache because YAML/text reads are
identical across requests and the worker reuses the same prompt forever.
"""
from functools import lru_cache
from pathlib import Path

import yaml

PROMPTS_DIR = Path(__file__).parent


@lru_cache(maxsize=1)
def load_personas() -> dict[str, dict]:
    return yaml.safe_load((PROMPTS_DIR / "personas.yaml").read_text())


@lru_cache(maxsize=1)
def load_tour_system_prompt() -> str:
    return (PROMPTS_DIR / "tour_system.txt").read_text()


def get_persona(slug: str) -> dict:
    personas = load_personas()
    if slug not in personas:
        raise ValueError(f"Unknown persona: {slug}. Known: {list(personas)}")
    return personas[slug]
