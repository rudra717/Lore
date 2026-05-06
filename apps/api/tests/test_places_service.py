import pytest
from sqlalchemy import select

from app.services.places_service import insert_place, nearby_places
from shared.h3util import PROXIMITY_RES, cell_for_point
from shared.models import Place

TREVI = (41.9009, 12.4833)
COLOSSEUM = (41.8902, 12.4924)
SF = (37.7749, -122.4194)


@pytest.mark.asyncio
async def test_insert_place_populates_all_three_h3_columns(session):
    place = await insert_place(
        session,
        name="Trevi Fountain",
        slug="trevi-fountain",
        lat=TREVI[0],
        lng=TREVI[1],
        category="fountain",
        importance=95,
    )
    await session.commit()
    fetched = (await session.execute(select(Place).where(Place.id == place.id))).scalar_one()
    assert fetched.h3_r9 == cell_for_point(TREVI[0], TREVI[1], PROXIMITY_RES)
    assert fetched.h3_r8 != fetched.h3_r9
    assert fetched.h3_r7 != fetched.h3_r8


@pytest.mark.asyncio
async def test_nearby_places_returns_only_in_kring(session):
    await insert_place(session, name="Trevi", slug="trevi", lat=TREVI[0], lng=TREVI[1])
    await insert_place(
        session, name="Colosseum", slug="colosseum", lat=COLOSSEUM[0], lng=COLOSSEUM[1]
    )
    await insert_place(session, name="SF Place", slug="sf", lat=SF[0], lng=SF[1])
    await session.commit()

    results = await nearby_places(session, lat=TREVI[0], lng=TREVI[1], k=10)
    slugs = {p.slug for p in results}
    assert "trevi" in slugs
    assert "colosseum" in slugs
    assert "sf" not in slugs


@pytest.mark.asyncio
async def test_nearby_places_k0_returns_only_same_cell(session):
    await insert_place(session, name="Trevi", slug="trevi", lat=TREVI[0], lng=TREVI[1])
    await insert_place(
        session, name="Colosseum", slug="colosseum", lat=COLOSSEUM[0], lng=COLOSSEUM[1]
    )
    await session.commit()
    results = await nearby_places(session, lat=TREVI[0], lng=TREVI[1], k=0)
    slugs = {p.slug for p in results}
    assert slugs == {"trevi"}


@pytest.mark.asyncio
async def test_nearby_places_orders_by_importance(session):
    await insert_place(session, name="A", slug="a", lat=TREVI[0], lng=TREVI[1], importance=10)
    await insert_place(session, name="B", slug="b", lat=TREVI[0], lng=TREVI[1], importance=99)
    await session.commit()
    results = await nearby_places(session, lat=TREVI[0], lng=TREVI[1], k=2)
    assert results[0].slug == "b"
    assert results[1].slug == "a"
