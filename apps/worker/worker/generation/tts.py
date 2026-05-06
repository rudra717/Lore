"""ElevenLabs TTS + Cloudflare R2 upload (S3-compatible)."""
from __future__ import annotations

import os

import boto3
import httpx
from tenacity import retry, stop_after_attempt, wait_exponential

ELEVEN_URL_TEMPLATE = "https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"
ELEVEN_MODEL_ID = "eleven_turbo_v2_5"
TTS_TIMEOUT_SECONDS = 120


@retry(stop=stop_after_attempt(3), wait=wait_exponential(min=1, max=10))
async def synthesize(*, text: str, voice_id: str, api_key: str) -> bytes:
    async with httpx.AsyncClient(timeout=TTS_TIMEOUT_SECONDS) as client:
        response = await client.post(
            ELEVEN_URL_TEMPLATE.format(voice_id=voice_id),
            headers={
                "xi-api-key": api_key,
                "Content-Type": "application/json",
                "Accept": "audio/mpeg",
            },
            json={"text": text, "model_id": ELEVEN_MODEL_ID},
        )
        response.raise_for_status()
        return response.content


def _r2_client():
    return boto3.client(
        "s3",
        endpoint_url=os.environ["CLOUDFLARE_R2_ENDPOINT"],
        aws_access_key_id=os.environ["CLOUDFLARE_R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["CLOUDFLARE_R2_SECRET_ACCESS_KEY"],
        region_name="auto",
    )


def upload_to_r2(
    audio: bytes, *, key: str, bucket: str, public_url: str
) -> str:
    client = _r2_client()
    client.put_object(Bucket=bucket, Key=key, Body=audio, ContentType="audio/mpeg")
    return f"{public_url.rstrip('/')}/{key}"
