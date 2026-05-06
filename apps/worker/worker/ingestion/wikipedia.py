"""Wikipedia geo-search and article fetch."""
from __future__ import annotations

import httpx
from tenacity import retry, stop_after_attempt, wait_exponential

WIKI_API = "https://en.wikipedia.org/w/api.php"
WIKI_REST = "https://en.wikipedia.org/api/rest_v1/page/summary"
HTTP_TIMEOUT_SECONDS = 20

# Wikipedia's API policy requires a meaningful User-Agent identifying the
# client and a contact. The default httpx UA gets 403'd.
_HEADERS = {
    "User-Agent": "Lore/0.0.1 (https://github.com/lore-app; contact@lore.app)",
    "Accept": "application/json",
}


@retry(stop=stop_after_attempt(3), wait=wait_exponential(min=1, max=10))
async def fetch_geo_articles(
    lat: float, lng: float, radius_m: int = 10000
) -> list[dict]:
    """Geo-tagged Wikipedia articles within ``radius_m`` of the point."""
    params = {
        "action": "query",
        "list": "geosearch",
        "gscoord": f"{lat}|{lng}",
        "gsradius": str(radius_m),
        "gslimit": "500",
        "format": "json",
    }
    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT_SECONDS, headers=_HEADERS) as client:
        response = await client.get(WIKI_API, params=params)
        response.raise_for_status()
        return response.json().get("query", {}).get("geosearch", [])


@retry(stop=stop_after_attempt(3), wait=wait_exponential(min=1, max=10))
async def parse_geo_article(title: str) -> dict:
    """Return ``{text, hero_image_url, source_url}`` for one article."""
    safe_title = title.replace(" ", "_")
    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT_SECONDS, headers=_HEADERS) as client:
        response = await client.get(f"{WIKI_REST}/{safe_title}")
        response.raise_for_status()
        data = response.json()
    return {
        "text": data.get("extract", ""),
        "hero_image_url": (data.get("originalimage") or {}).get("source"),
        "source_url": (data.get("content_urls") or {}).get("desktop", {}).get("page", ""),
    }
