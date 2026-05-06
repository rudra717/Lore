"""H3 helpers. All resolution choices live in this file.

H3 type contract: the canonical in-memory and on-disk representation of an
H3 cell in this project is a 64-bit Python `int`, stored in `BigInteger`
columns. Every function here accepts and returns `int`. Outbound conversion
to string (for clients that prefer hex) belongs at the API edge only.
"""
from __future__ import annotations

# h3-py 4.x exposes two API surfaces: `basic_str` (default, returns str cells)
# and `basic_int` (returns int cells). Lore stores cells as 64-bit BigInteger
# so we use `basic_int` end-to-end — no boundary conversions needed.
from h3.api import basic_int as h3

TILE_RES = 7        # ~1.22 km edge — city tiles
CLUSTER_RES = 8     # ~461 m edge — mid-zoom clusters
PROXIMITY_RES = 9   # ~174 m edge — "near me" lookups


def cell_for_point(lat: float, lng: float, resolution: int) -> int:
    """Return the H3 cell index covering (lat, lng) at the given resolution."""
    return int(h3.latlng_to_cell(lat, lng, resolution))


def cells_for_point_multi_res(lat: float, lng: float) -> dict[int, int]:
    """Return the cell at each Lore resolution as a dict keyed by resolution."""
    return {
        TILE_RES: cell_for_point(lat, lng, TILE_RES),
        CLUSTER_RES: cell_for_point(lat, lng, CLUSTER_RES),
        PROXIMITY_RES: cell_for_point(lat, lng, PROXIMITY_RES),
    }


def k_ring(cell: int, k: int) -> set[int]:
    """Return the set of cells within k steps of `cell` (inclusive)."""
    return {int(c) for c in h3.grid_disk(cell, k)}


def cell_to_boundary_geojson(cell: int) -> dict:
    """Return a GeoJSON polygon for `cell`'s boundary (lng, lat order)."""
    boundary = h3.cell_to_boundary(cell)
    coords = [[lng, lat] for lat, lng in boundary]
    coords.append(coords[0])
    return {"type": "Polygon", "coordinates": [coords]}
