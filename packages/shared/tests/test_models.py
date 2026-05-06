from shared.models import ContentChunk, Place, Tour


def test_place_has_h3_columns_for_all_three_resolutions():
    cols = {c.name for c in Place.__table__.columns}
    assert {"h3_r7", "h3_r8", "h3_r9"} <= cols


def test_place_h3_columns_are_bigint():
    for col_name in ("h3_r7", "h3_r8", "h3_r9"):
        col = Place.__table__.columns[col_name]
        assert col.type.python_type is int


def test_content_chunk_has_embedding_column():
    cols = {c.name for c in ContentChunk.__table__.columns}
    assert "embedding" in cols


def test_tour_has_unique_cache_key():
    col = Tour.__table__.columns["cache_key"]
    assert col.unique is True


def test_tour_has_unique_variant_constraint():
    constraints = {c.name for c in Tour.__table__.constraints}
    assert "uq_tour_variant" in constraints
