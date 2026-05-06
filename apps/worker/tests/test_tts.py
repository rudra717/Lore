import pytest
import respx
from httpx import Response

from worker.generation import tts as tts_mod


@pytest.mark.asyncio
@respx.mock
async def test_synthesize_returns_audio_bytes():
    respx.post("https://api.elevenlabs.io/v1/text-to-speech/voice_xyz").mock(
        return_value=Response(200, content=b"\x00\x01\x02ID3...")
    )
    audio = await tts_mod.synthesize(text="hello", voice_id="voice_xyz", api_key="k")
    assert audio.startswith(b"\x00\x01\x02")


def test_upload_to_r2_calls_put_object(monkeypatch):
    calls: dict = {}

    class FakeClient:
        def put_object(self, **kwargs):
            calls.update(kwargs)
            return {}

    monkeypatch.setattr(tts_mod, "_r2_client", lambda: FakeClient())
    url = tts_mod.upload_to_r2(
        b"audio",
        key="tours/abc.mp3",
        bucket="bk",
        public_url="https://cdn.lore.app",
    )
    assert url == "https://cdn.lore.app/tours/abc.mp3"
    assert calls["Bucket"] == "bk"
    assert calls["Key"] == "tours/abc.mp3"
    assert calls["ContentType"] == "audio/mpeg"


def test_upload_to_r2_strips_trailing_slash_from_public_url(monkeypatch):
    monkeypatch.setattr(
        tts_mod, "_r2_client", lambda: type("C", (), {"put_object": lambda self, **kw: {}})()
    )
    url = tts_mod.upload_to_r2(
        b"x", key="tours/k.mp3", bucket="b", public_url="https://cdn.example.com/"
    )
    assert url == "https://cdn.example.com/tours/k.mp3"
