import pytest
import respx
from httpx import Response

from worker.ingestion.wikipedia import fetch_geo_articles, parse_geo_article


@pytest.mark.asyncio
@respx.mock
async def test_fetch_geo_articles_around_rome():
    respx.get("https://en.wikipedia.org/w/api.php").mock(
        return_value=Response(
            200,
            json={
                "query": {
                    "geosearch": [
                        {"pageid": 31453, "title": "Trevi Fountain", "lat": 41.9009, "lon": 12.4833},
                        {"pageid": 6713, "title": "Colosseum", "lat": 41.8902, "lon": 12.4924},
                    ]
                }
            },
        )
    )
    results = await fetch_geo_articles(lat=41.9, lng=12.49, radius_m=10000)
    assert len(results) == 2
    assert results[0]["title"] == "Trevi Fountain"


@pytest.mark.asyncio
@respx.mock
async def test_parse_geo_article_returns_lead_text():
    respx.get("https://en.wikipedia.org/api/rest_v1/page/summary/Trevi_Fountain").mock(
        return_value=Response(
            200,
            json={
                "title": "Trevi Fountain",
                "extract": "The Trevi Fountain is a fountain in Rome, Italy.",
                "originalimage": {"source": "https://example.com/trevi.jpg"},
                "content_urls": {"desktop": {"page": "https://en.wikipedia.org/wiki/Trevi_Fountain"}},
            },
        )
    )
    result = await parse_geo_article("Trevi Fountain")
    assert "Trevi Fountain" in result["text"]
    assert result["hero_image_url"] == "https://example.com/trevi.jpg"
    assert result["source_url"].endswith("Trevi_Fountain")


@pytest.mark.asyncio
@respx.mock
async def test_parse_geo_article_handles_missing_image():
    respx.get("https://en.wikipedia.org/api/rest_v1/page/summary/Some_Place").mock(
        return_value=Response(
            200, json={"title": "Some Place", "extract": "Some text.", "content_urls": {}}
        )
    )
    result = await parse_geo_article("Some Place")
    assert result["hero_image_url"] is None
    assert result["source_url"] == ""
