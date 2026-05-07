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


WIKI_GEOSEARCH_MAX_RADIUS_M = 10000


@retry(stop=stop_after_attempt(3), wait=wait_exponential(min=1, max=10))
async def _geosearch_one(client: httpx.AsyncClient, lat: float, lng: float, radius_m: int) -> list[dict]:
    params = {
        "action": "query",
        "list": "geosearch",
        "gscoord": f"{lat}|{lng}",
        "gsradius": str(min(radius_m, WIKI_GEOSEARCH_MAX_RADIUS_M)),
        "gslimit": "60",
        "format": "json",
    }
    response = await client.get(WIKI_API, params=params)
    response.raise_for_status()
    payload = response.json()
    if "error" in payload:
        raise RuntimeError(f"wikipedia geosearch error: {payload['error'].get('info', payload['error'])}")
    return payload.get("query", {}).get("geosearch", [])


def _ring_offsets(radius_m: int) -> list[tuple[float, float]]:
    """Offsets (deg lat, deg lng) sampling a wider ring when radius exceeds the API cap."""
    if radius_m <= WIKI_GEOSEARCH_MAX_RADIUS_M:
        return [(0.0, 0.0)]
    step_m = WIKI_GEOSEARCH_MAX_RADIUS_M
    rings = max(1, (radius_m + step_m - 1) // step_m)
    offsets: list[tuple[float, float]] = [(0.0, 0.0)]
    for r in range(1, rings + 1):
        d_m = r * step_m
        d_lat = d_m / 111_000
        for bearing_deg in (0, 60, 120, 180, 240, 300):
            import math
            br = math.radians(bearing_deg)
            offsets.append((d_lat * math.cos(br), d_lat * math.sin(br)))
    return offsets


async def fetch_geo_articles(
    lat: float, lng: float, radius_m: int = 10000
) -> list[dict]:
    """Geo-tagged Wikipedia articles within ``radius_m`` of the point.

    Wikipedia caps gsradius at 10 km. For larger requests we tile the area with
    overlapping 10 km probes so e.g. a 20 km city sweep still produces results.
    """
    seen: set[int] = set()
    merged: list[dict] = []
    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT_SECONDS, headers=_HEADERS) as client:
        for d_lat, d_lng in _ring_offsets(radius_m):
            try:
                batch = await _geosearch_one(client, lat + d_lat, lng + d_lng, WIKI_GEOSEARCH_MAX_RADIUS_M)
            except Exception:
                continue
            for art in batch:
                pid = art.get("pageid")
                if pid is None or pid in seen:
                    continue
                seen.add(pid)
                merged.append(art)
    return merged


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
