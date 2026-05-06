from __future__ import annotations

from fastapi import APIRouter

from app.schemas.meta import PersonaMeta, PersonasResponse
from shared.prompts.loader import load_personas

router = APIRouter(prefix="/v1/meta", tags=["meta"])


@router.get("/personas", response_model=PersonasResponse)
async def get_personas() -> PersonasResponse:
    raw = load_personas()
    personas: list[PersonaMeta] = []
    for slug, details in raw.items():
        display = details.get("display_name") or slug
        ui_name = details.get("ui_name") or display.replace("The ", "", 1)
        ui_blurb = details.get("ui_blurb") or "Distinct narration style."
        ui_emoji = details.get("ui_emoji") or "✨"
        personas.append(
            PersonaMeta(slug=slug, name=ui_name, blurb=ui_blurb, emoji=ui_emoji)
        )
    return PersonasResponse(personas=personas)

