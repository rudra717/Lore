import pytest

from shared.prompts.loader import get_persona, load_personas, load_tour_system_prompt


def test_personas_load():
    personas = load_personas()
    assert "historian" in personas
    assert personas["historian"]["display_name"] == "The Historian"


def test_get_persona_raises_on_unknown():
    with pytest.raises(ValueError, match="Unknown persona"):
        get_persona("nonexistent")


def test_system_prompt_mentions_citation_format():
    sp = load_tour_system_prompt()
    assert "[N]" in sp


def test_every_persona_has_voice_brief_and_voice_env():
    for slug, persona in load_personas().items():
        assert persona["voice_brief"], f"{slug} missing voice_brief"
        assert persona["elevenlabs_voice_env"].startswith("ELEVENLABS_VOICE_ID_")
