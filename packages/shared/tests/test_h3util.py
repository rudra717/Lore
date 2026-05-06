from shared.h3util import (
    CLUSTER_RES,
    PROXIMITY_RES,
    TILE_RES,
    cell_for_point,
    cell_to_boundary_geojson,
    cells_for_point_multi_res,
    k_ring,
)

TREVI_LAT = 41.9009
TREVI_LNG = 12.4833


def test_cell_for_point_returns_h3_int_for_proximity_resolution():
    cell = cell_for_point(TREVI_LAT, TREVI_LNG, PROXIMITY_RES)
    assert isinstance(cell, int)
    assert cell > 0


def test_proximity_cell_is_stable_for_nearby_points():
    a = cell_for_point(TREVI_LAT, TREVI_LNG, PROXIMITY_RES)
    b = cell_for_point(TREVI_LAT + 0.0001, TREVI_LNG + 0.0001, PROXIMITY_RES)
    assert a == b


def test_proximity_cell_differs_for_distant_points():
    rome = cell_for_point(41.9009, 12.4833, PROXIMITY_RES)
    sf = cell_for_point(37.7749, -122.4194, PROXIMITY_RES)
    assert rome != sf


def test_cells_for_point_multi_res_returns_three_resolutions():
    cells = cells_for_point_multi_res(TREVI_LAT, TREVI_LNG)
    assert set(cells.keys()) == {TILE_RES, CLUSTER_RES, PROXIMITY_RES}
    assert all(isinstance(v, int) for v in cells.values())


def test_k_ring_returns_seven_cells_for_k1():
    cell = cell_for_point(TREVI_LAT, TREVI_LNG, PROXIMITY_RES)
    ring = k_ring(cell, 1)
    assert len(ring) == 7
    assert cell in ring


def test_k_ring_k0_returns_only_self():
    cell = cell_for_point(TREVI_LAT, TREVI_LNG, PROXIMITY_RES)
    assert k_ring(cell, 0) == {cell}


def test_k_ring_returns_only_ints():
    cell = cell_for_point(TREVI_LAT, TREVI_LNG, PROXIMITY_RES)
    ring = k_ring(cell, 2)
    assert all(isinstance(c, int) for c in ring)


def test_cell_boundary_geojson_is_polygon():
    cell = cell_for_point(TREVI_LAT, TREVI_LNG, PROXIMITY_RES)
    geo = cell_to_boundary_geojson(cell)
    assert geo["type"] == "Polygon"
    assert len(geo["coordinates"][0]) == 7


def test_resolutions_match_spec():
    assert TILE_RES == 7
    assert CLUSTER_RES == 8
    assert PROXIMITY_RES == 9
