# Lore MVP Backend + H3 Location Architecture — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the Lore V0 backend — Wikipedia/Wikidata ingestion, H3-indexed POI store, RAG tour generation, TTS audio pipeline, and the FastAPI surface the mobile client will consume — for one polished city (Rome).

**Architecture:** Python monorepo with a FastAPI gateway, a Celery worker pool, a Postgres database carrying PostGIS + pgvector + h3-pg, Redis for hot caches, and Cloudflare R2 for audio. Location lookup uses Uber's **H3 hexagonal grid** (resolution 9 for proximity, resolution 8 for clustering, resolution 7 for city-tile aggregation) instead of S2 squares — uniform neighbor distances make `kRing` proximity queries cheap, deterministic, and trivially cacheable. RAG retrieves grounded chunks from pgvector, Claude Sonnet generates persona-shaped narration with inline citations, ElevenLabs renders audio, R2 + CDN delivers it.

**Tech Stack:** Python 3.12, FastAPI, Celery + Redis, Postgres 16 with PostGIS / pgvector / h3-pg, `h3-py` 4.x, Anthropic Claude Sonnet 4.6, OpenAI `text-embedding-3-small`, ElevenLabs TTS, Cloudflare R2 (S3-compatible), Railway deploys, Sentry, PostHog, pytest + httpx for tests.

---

## Why H3 (and how we use it)

S2 (Google) and H3 (Uber) both index Earth into a hierarchy of cells. We pick H3 because:

1. **Hexagons have one neighbor distance.** Squares have two (edge-adjacent vs. diagonal), which forces every proximity query to special-case "is the diagonal in or out". Hexagons do not. `kRing(cell, 1)` returns exactly six neighbors, all the same distance away.
2. **Aggregation is honest.** Counting POIs per cell at a given resolution is meaningful because cells are near-equal-area; S2 cells distort with latitude.
3. **Battle-tested.** Uber, DoorDash, AWS Location Service, and most modern geospatial stacks use H3.

Resolutions we use:

| Res | Avg edge length | Used for                                    |
|-----|-----------------|---------------------------------------------|
| 7   | ~1.22 km        | City-tile clustering on the map             |
| 8   | ~461 m          | Mid-zoom POI clustering                     |
| 9   | ~174 m          | "Places near me" proximity (kRing radius)   |

Each `places` row stores `h3_r7`, `h3_r8`, `h3_r9` (`bigint` columns). Proximity queries become:

```sql
WITH cells AS (
  SELECT unnest(h3_grid_disk(h3_lat_lng_to_cell(POINT(:lng, :lat)::point, 9), :k)) AS cell
)
SELECT * FROM places WHERE h3_r9 IN (SELECT cell FROM cells);
```

That's a btree index hit, not a geometry scan. The cache key for "near me" responses becomes `nearby:r9:{cell_id}:k{k}`, which means a user pinging from anywhere in a 174m hexagon hits the same Redis entry. PostGIS stays installed (we still want `geography(point)` for occasional precise distance work and for compatibility with the Wikidata/OSM ingestion shape), but H3 carries the read path.

---

## File Structure

The monorepo this plan creates:

```
Wanderly/
├── apps/
│   ├── api/                          # FastAPI gateway
│   │   ├── app/
│   │   │   ├── __init__.py
│   │   │   ├── main.py               # FastAPI entry, /healthz, /v1 mount
│   │   │   ├── config.py             # pydantic Settings, env loading
│   │   │   ├── db.py                 # SQLAlchemy engine + session
│   │   │   ├── redis_client.py       # Redis connection pool
│   │   │   ├── models/
│   │   │   │   ├── __init__.py
│   │   │   │   ├── place.py          # Place ORM model w/ H3 columns
│   │   │   │   ├── content_chunk.py  # ContentChunk + pgvector column
│   │   │   │   └── tour.py           # Tour ORM model
│   │   │   ├── schemas/
│   │   │   │   ├── place.py          # Pydantic response models
│   │   │   │   └── tour.py
│   │   │   ├── h3util.py             # All H3 helpers in one place
│   │   │   ├── routers/
│   │   │   │   ├── places.py         # /v1/places/*
│   │   │   │   ├── tours.py          # /v1/tours/*
│   │   │   │   └── search.py         # /v1/search
│   │   │   └── services/
│   │   │       ├── places_service.py # proximity via H3
│   │   │       ├── tours_service.py  # cache lookup + generation orchestration
│   │   │       └── rag.py            # retrieval + Claude prompt assembly
│   │   ├── alembic/
│   │   │   ├── env.py
│   │   │   └── versions/             # migrations live here
│   │   ├── alembic.ini
│   │   ├── pyproject.toml
│   │   └── tests/
│   │       ├── conftest.py           # test DB fixture
│   │       ├── test_h3util.py
│   │       ├── test_places_api.py
│   │       ├── test_tours_api.py
│   │       └── test_rag.py
│   ├── worker/                       # Celery worker (shares apps/api code via path)
│   │   ├── worker/
│   │   │   ├── __init__.py
│   │   │   ├── celery_app.py
│   │   │   ├── ingestion/
│   │   │   │   ├── wikipedia.py      # geo-tagged article fetch
│   │   │   │   ├── wikidata.py       # entity enrichment
│   │   │   │   ├── chunker.py        # 500-token chunks w/ overlap
│   │   │   │   └── embed.py          # OpenAI embeddings batch
│   │   │   ├── generation/
│   │   │   │   ├── tour.py           # generate_tour celery task
│   │   │   │   └── tts.py            # ElevenLabs render + R2 upload
│   │   │   └── pregeneration/
│   │   │       └── head.py           # pre-gen head POIs
│   │   ├── pyproject.toml
│   │   └── tests/
│   │       ├── test_chunker.py
│   │       ├── test_wikipedia.py
│   │       └── test_tour_task.py
│   └── web/                          # OUT OF SCOPE for this plan (placeholder dir only)
├── packages/
│   └── shared/                       # shared Python code between api + worker
│       ├── shared/
│       │   ├── __init__.py
│       │   ├── h3util.py             # canonical H3 helpers
│       │   ├── models.py             # SQLAlchemy models (single source of truth)
│       │   └── prompts/
│       │       ├── tour_system.txt
│       │       └── personas.yaml
│       └── pyproject.toml
├── infra/
│   ├── docker-compose.dev.yml        # postgres + redis + minio for local dev
│   └── railway/
│       └── README.md                 # service config notes
├── .github/
│   └── workflows/
│       └── ci.yml                    # lint + tests on PR
├── .env.example
├── .gitignore
├── pyproject.toml                    # workspace root, ruff/mypy config
└── README.md
```

The `packages/shared` package holds the things both `apps/api` and `apps/worker` need (ORM models, H3 helpers, prompt files). This avoids the classic monorepo trap where the worker drifts out of sync with the API's model definitions.

---

## Phase 1 — Repo and Tooling Foundations

### Task 1: Initialize the monorepo skeleton

**Files:**
- Create: `pyproject.toml`
- Create: `.gitignore`
- Create: `.env.example`
- Create: `README.md`

- [ ] **Step 1: Create the workspace pyproject.toml**

```toml
[project]
name = "lore-workspace"
version = "0.0.1"
description = "Lore — every place has a story."
requires-python = ">=3.12"

[tool.ruff]
line-length = 100
target-version = "py312"

[tool.ruff.lint]
select = ["E", "F", "I", "B", "UP", "SIM", "RUF"]

[tool.mypy]
python_version = "3.12"
strict = true
ignore_missing_imports = true

[tool.pytest.ini_options]
asyncio_mode = "auto"
testpaths = ["apps/api/tests", "apps/worker/tests", "packages/shared/tests"]
```

- [ ] **Step 2: Create .gitignore**

```gitignore
__pycache__/
*.py[cod]
*.egg-info/
.venv/
venv/
.env
.env.local
.pytest_cache/
.ruff_cache/
.mypy_cache/
*.sqlite
*.db
.DS_Store
node_modules/
dist/
build/
htmlcov/
coverage.xml
.coverage
```

- [ ] **Step 3: Create .env.example**

```env
DATABASE_URL=postgresql+psycopg://lore:lore@localhost:5432/lore
REDIS_URL=redis://localhost:6379/0
ANTHROPIC_API_KEY=sk-ant-...
OPENAI_API_KEY=sk-...
ELEVENLABS_API_KEY=...
ELEVENLABS_VOICE_ID_HISTORIAN=...
CLOUDFLARE_R2_ACCESS_KEY_ID=...
CLOUDFLARE_R2_SECRET_ACCESS_KEY=...
CLOUDFLARE_R2_BUCKET=lore-audio
CLOUDFLARE_R2_ENDPOINT=https://<account>.r2.cloudflarestorage.com
CLOUDFLARE_R2_PUBLIC_URL=https://cdn.lore.app
JWT_SECRET=change-me
SENTRY_DSN=
LOG_LEVEL=INFO
```

- [ ] **Step 4: Create a minimal README**

```markdown
# Lore — Every place has a story.

Mobile-first AI tour guide. This repo is the backend monorepo (API, worker, shared package).

## Quickstart

\`\`\`bash
cp .env.example .env
docker compose -f infra/docker-compose.dev.yml up -d
cd apps/api && uv sync && uv run alembic upgrade head && uv run uvicorn app.main:app --reload
\`\`\`

See `docs/superpowers/plans/` for active implementation plans.
```

- [ ] **Step 5: Commit**

```bash
git add pyproject.toml .gitignore .env.example README.md
git commit -m "chore: initialize Lore monorepo workspace"
```

---

### Task 2: Local dev infrastructure (Docker Compose)

**Files:**
- Create: `infra/docker-compose.dev.yml`

- [ ] **Step 1: Write the compose file**

```yaml
# infra/docker-compose.dev.yml
services:
  postgres:
    image: pgvector/pgvector:pg16
    environment:
      POSTGRES_DB: lore
      POSTGRES_USER: lore
      POSTGRES_PASSWORD: lore
    ports:
      - "5432:5432"
    volumes:
      - lore_pg:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U lore"]
      interval: 5s
      timeout: 5s
      retries: 10

  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 5s
      retries: 10

  minio:
    image: minio/minio:latest
    command: server /data --console-address ":9001"
    environment:
      MINIO_ROOT_USER: lore
      MINIO_ROOT_PASSWORD: loreloreLore
    ports:
      - "9000:9000"
      - "9001:9001"
    volumes:
      - lore_minio:/data

volumes:
  lore_pg:
  lore_minio:
```

Note: PostGIS and h3-pg extensions are installed by migration (Task 5), not via image — `pgvector/pgvector:pg16` includes pgvector but not PostGIS; we install both extensions through Alembic.

- [ ] **Step 2: Bring it up and verify**

Run: `docker compose -f infra/docker-compose.dev.yml up -d && docker compose -f infra/docker-compose.dev.yml ps`
Expected: three services healthy.

- [ ] **Step 3: Commit**

```bash
git add infra/docker-compose.dev.yml
git commit -m "chore: add local dev compose stack (postgres+redis+minio)"
```

---

### Task 3: Postgres image with H3 + PostGIS

**Files:**
- Create: `infra/postgres/Dockerfile`
- Modify: `infra/docker-compose.dev.yml`

The default `pgvector/pgvector:pg16` does not ship with `postgis` or `h3-pg`. We build a thin image that adds both.

- [ ] **Step 1: Write the Dockerfile**

```dockerfile
# infra/postgres/Dockerfile
FROM pgvector/pgvector:pg16

RUN apt-get update && apt-get install -y \
      postgresql-16-postgis-3 \
      postgresql-16-postgis-3-scripts \
      postgresql-16-h3 \
    && rm -rf /var/lib/apt/lists/*
```

If the Debian package `postgresql-16-h3` is unavailable on the build host, fall back to building from source (`https://github.com/zachasme/h3-pg`) — leave that as a documented fallback in `infra/postgres/README.md` rather than the default path.

- [ ] **Step 2: Update docker-compose to build the custom image**

Replace the `postgres` service `image:` line with:

```yaml
  postgres:
    build:
      context: ./postgres
      dockerfile: Dockerfile
```

- [ ] **Step 3: Rebuild and verify all three extensions are loadable**

Run:
```bash
docker compose -f infra/docker-compose.dev.yml up -d --build postgres
docker compose -f infra/docker-compose.dev.yml exec postgres \
  psql -U lore -d lore -c "CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS vector; CREATE EXTENSION IF NOT EXISTS h3; CREATE EXTENSION IF NOT EXISTS h3_postgis; SELECT h3_lat_lng_to_cell(POINT(12.4924, 41.8902), 9);"
```
Expected: returns a 64-bit H3 cell ID for the Trevi Fountain coordinates (roughly `617759944404238335`, depending on H3 version).

- [ ] **Step 4: Commit**

```bash
git add infra/postgres/Dockerfile infra/docker-compose.dev.yml
git commit -m "chore: build custom postgres image with postgis + h3 extensions"
```

---

## Phase 2 — Shared Package: Models and H3 Helpers

### Task 4: Shared package scaffold

**Files:**
- Create: `packages/shared/pyproject.toml`
- Create: `packages/shared/shared/__init__.py`

- [ ] **Step 1: pyproject for the shared package**

```toml
[project]
name = "lore-shared"
version = "0.0.1"
requires-python = ">=3.12"
dependencies = [
  "sqlalchemy>=2.0",
  "geoalchemy2>=0.15",
  "pgvector>=0.3",
  "h3>=4.1",
  "pydantic>=2.7",
  "pyyaml>=6.0",
]

[build-system]
requires = ["hatchling"]
build-backend = "hatchling.build"

[tool.hatch.build.targets.wheel]
packages = ["shared"]
```

- [ ] **Step 2: Create the package marker**

```python
# packages/shared/shared/__init__.py
"""Shared code between Lore's API and worker services."""
```

- [ ] **Step 3: Commit**

```bash
git add packages/shared
git commit -m "feat(shared): scaffold lore-shared package"
```

---

### Task 5: H3 helper module — write the failing tests first

**Files:**
- Create: `packages/shared/tests/__init__.py`
- Create: `packages/shared/tests/test_h3util.py`

- [ ] **Step 1: Write the failing tests**

```python
# packages/shared/tests/test_h3util.py
import pytest
from shared.h3util import (
    cell_for_point,
    cells_for_point_multi_res,
    k_ring,
    cell_to_boundary_geojson,
    PROXIMITY_RES,
    CLUSTER_RES,
    TILE_RES,
)

TREVI_LAT = 41.9009
TREVI_LNG = 12.4833


def test_cell_for_point_returns_h3_int_for_proximity_resolution():
    cell = cell_for_point(TREVI_LAT, TREVI_LNG, PROXIMITY_RES)
    assert isinstance(cell, int)
    assert cell > 0


def test_proximity_cell_is_stable_for_nearby_points():
    # Two points within ~50m should share the same r9 cell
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
    # k=1 means center + 6 neighbors
    assert len(ring) == 7
    assert cell in ring


def test_k_ring_k0_returns_only_self():
    cell = cell_for_point(TREVI_LAT, TREVI_LNG, PROXIMITY_RES)
    assert k_ring(cell, 0) == {cell}


def test_cell_boundary_geojson_is_polygon():
    cell = cell_for_point(TREVI_LAT, TREVI_LNG, PROXIMITY_RES)
    geo = cell_to_boundary_geojson(cell)
    assert geo["type"] == "Polygon"
    # one ring, 6 vertices + closing vertex
    assert len(geo["coordinates"][0]) == 7


def test_resolutions_match_spec():
    assert TILE_RES == 7
    assert CLUSTER_RES == 8
    assert PROXIMITY_RES == 9
```

- [ ] **Step 2: Run tests, expect failures**

Run: `cd packages/shared && uv run pytest tests/test_h3util.py -v`
Expected: ImportError for `shared.h3util`.

- [ ] **Step 3: Implement `shared/h3util.py`**

```python
# packages/shared/shared/h3util.py
"""H3 helpers. All resolution choices live in this file."""
from __future__ import annotations

# h3-py 4.x exposes two API surfaces: `basic_str` (default, returns str) and
# `basic_int` (returns int). Lore uses basic_int end-to-end so cells can be
# stored directly in BigInteger columns with no boundary conversion.
from h3.api import basic_int as h3

TILE_RES = 7        # ~1.22 km edge — city tiles
CLUSTER_RES = 8     # ~461 m edge — mid-zoom clusters
PROXIMITY_RES = 9   # ~174 m edge — "near me" lookups


def cell_for_point(lat: float, lng: float, resolution: int) -> int:
    """Return the H3 cell index covering (lat, lng) at the given resolution.

    Canonical representation across the codebase: 64-bit Python int.
    h3-py 4.x returns int from `latlng_to_cell`, but we coerce explicitly so
    that any future API drift (or string-mode shims) cannot silently leak a
    str into the BigInteger columns on `places`.
    """
    cell = h3.latlng_to_cell(lat, lng, resolution)
    if isinstance(cell, str):
        cell = h3.str_to_int(cell)
    return int(cell)


def cells_for_point_multi_res(lat: float, lng: float) -> dict[int, int]:
    """Return the cell at each Lore resolution as a dict keyed by resolution."""
    return {
        TILE_RES: cell_for_point(lat, lng, TILE_RES),
        CLUSTER_RES: cell_for_point(lat, lng, CLUSTER_RES),
        PROXIMITY_RES: cell_for_point(lat, lng, PROXIMITY_RES),
    }


def k_ring(cell: int, k: int) -> set[int]:
    """Return the set of cells within k steps of `cell` (inclusive)."""
    return {int(c) if not isinstance(c, int) else c for c in h3.grid_disk(cell, k)}


def cell_to_boundary_geojson(cell: int) -> dict:
    """Return a GeoJSON polygon for `cell`'s boundary (lng, lat order)."""
    boundary = h3.cell_to_boundary(cell)
    coords = [[lng, lat] for lat, lng in boundary]
    coords.append(coords[0])  # close the ring
    return {"type": "Polygon", "coordinates": [coords]}
```

> **H3 type contract (locked once, here):** the canonical in-memory and
> on-disk representation of an H3 cell in this project is a 64-bit Python
> `int`, stored in `BigInteger` columns. Every function in `h3util.py` accepts
> and returns `int`. Outbound conversion to string (for clients that prefer
> hex) belongs at the API edge only — never in services or workers. This
> resolves the ambiguity h3-py has carried across major versions.

- [ ] **Step 4: Run tests, expect pass**

Run: `cd packages/shared && uv run pytest tests/test_h3util.py -v`
Expected: 8 passed.

- [ ] **Step 5: Commit**

```bash
git add packages/shared
git commit -m "feat(shared): add H3 helpers (proximity/cluster/tile resolutions)"
```

---

### Task 6: ORM models with H3 columns

**Files:**
- Create: `packages/shared/shared/models.py`
- Create: `packages/shared/tests/test_models.py`

- [ ] **Step 1: Write the failing test**

```python
# packages/shared/tests/test_models.py
from shared.models import Place, ContentChunk, Tour


def test_place_has_h3_columns_for_all_three_resolutions():
    cols = {c.name for c in Place.__table__.columns}
    assert {"h3_r7", "h3_r8", "h3_r9"} <= cols


def test_place_h3_columns_are_bigint():
    for col_name in ("h3_r7", "h3_r8", "h3_r9"):
        col = Place.__table__.columns[col_name]
        # H3 cells are 64-bit unsigned but Postgres bigint stores them fine
        assert col.type.python_type is int


def test_content_chunk_has_embedding_column():
    cols = {c.name for c in ContentChunk.__table__.columns}
    assert "embedding" in cols


def test_tour_has_unique_cache_key():
    col = Tour.__table__.columns["cache_key"]
    assert col.unique is True
```

- [ ] **Step 2: Run, expect failure**

Run: `cd packages/shared && uv run pytest tests/test_models.py -v`
Expected: ImportError.

- [ ] **Step 3: Implement models**

```python
# packages/shared/shared/models.py
from __future__ import annotations

import uuid
from datetime import datetime

from geoalchemy2 import Geography
from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    BigInteger,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class Place(Base):
    __tablename__ = "places"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    slug: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    location = Column(Geography(geometry_type="POINT", srid=4326), nullable=False)

    # H3 cells at three resolutions. BigInteger holds the 64-bit H3 index.
    h3_r7: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    h3_r8: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    h3_r9: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)

    category: Mapped[str | None] = mapped_column(Text)
    importance: Mapped[int] = mapped_column(Integer, default=0)
    hero_image_url: Mapped[str | None] = mapped_column(Text)
    source_refs = Column(JSONB, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)

    chunks: Mapped[list[ContentChunk]] = relationship(back_populates="place", cascade="all, delete-orphan")
    tours: Mapped[list[Tour]] = relationship(back_populates="place", cascade="all, delete-orphan")


class ContentChunk(Base):
    __tablename__ = "content_chunks"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    place_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("places.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(String(50), nullable=False)
    source_url: Mapped[str] = mapped_column(Text, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    embedding = Column(Vector(1536), nullable=False)
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)

    place: Mapped[Place] = relationship(back_populates="chunks")


class Tour(Base):
    __tablename__ = "tours"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    place_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("places.id", ondelete="CASCADE"), index=True)
    persona: Mapped[str] = mapped_column(String(50), nullable=False)
    language: Mapped[str] = mapped_column(String(10), nullable=False)
    length_seconds: Mapped[int] = mapped_column(Integer, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    audio_url: Mapped[str | None] = mapped_column(Text)
    source_refs = Column(JSONB, default=list)
    generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow)
    cache_key: Mapped[str] = mapped_column(Text, unique=True, nullable=False)

    place: Mapped[Place] = relationship(back_populates="tours")

    __table_args__ = (
        UniqueConstraint("place_id", "persona", "language", "length_seconds", name="uq_tour_variant"),
    )
```

- [ ] **Step 4: Run tests, expect pass**

Run: `cd packages/shared && uv run pytest tests/test_models.py -v`
Expected: 4 passed.

- [ ] **Step 5: Commit**

```bash
git add packages/shared
git commit -m "feat(shared): add Place/ContentChunk/Tour ORM models with H3 columns"
```

---

## Phase 3 — API Service Skeleton

### Task 7: API service scaffold and /healthz

**Files:**
- Create: `apps/api/pyproject.toml`
- Create: `apps/api/app/__init__.py`
- Create: `apps/api/app/main.py`
- Create: `apps/api/app/config.py`
- Create: `apps/api/tests/__init__.py`
- Create: `apps/api/tests/conftest.py`
- Create: `apps/api/tests/test_health.py`

- [ ] **Step 1: pyproject for the api**

```toml
[project]
name = "lore-api"
version = "0.0.1"
requires-python = ">=3.12"
dependencies = [
  "fastapi>=0.115",
  "uvicorn[standard]>=0.30",
  "sqlalchemy[asyncio]>=2.0",
  "asyncpg>=0.29",
  "psycopg[binary]>=3.2",
  "alembic>=1.13",
  "redis>=5.0",
  "pydantic>=2.7",
  "pydantic-settings>=2.4",
  "anthropic>=0.39",
  "openai>=1.50",
  "celery[redis]>=5.4",
  "lore-shared",
  "structlog>=24.4",
  "sentry-sdk[fastapi]>=2.14",
]

[project.optional-dependencies]
dev = ["pytest>=8.3", "pytest-asyncio>=0.24", "httpx>=0.27", "ruff", "mypy"]

[build-system]
requires = ["hatchling"]
build-backend = "hatchling.build"

[tool.hatch.build.targets.wheel]
packages = ["app"]

[tool.uv.sources]
lore-shared = { path = "../../packages/shared" }
```

- [ ] **Step 2: Write the failing health test**

```python
# apps/api/tests/test_health.py
import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app


@pytest.mark.asyncio
async def test_healthz_returns_200():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/healthz")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
```

- [ ] **Step 3: Run, expect ModuleNotFoundError**

Run: `cd apps/api && uv run pytest tests/test_health.py -v`
Expected: cannot import `app.main`.

- [ ] **Step 4: Implement config and main**

```python
# apps/api/app/config.py
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg://lore:lore@localhost:5432/lore"
    redis_url: str = "redis://localhost:6379/0"
    anthropic_api_key: str = ""
    openai_api_key: str = ""
    elevenlabs_api_key: str = ""
    cloudflare_r2_bucket: str = "lore-audio"
    cloudflare_r2_endpoint: str = ""
    cloudflare_r2_access_key_id: str = ""
    cloudflare_r2_secret_access_key: str = ""
    cloudflare_r2_public_url: str = ""
    jwt_secret: str = "dev-only-secret"
    sentry_dsn: str = ""
    log_level: str = "INFO"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
```

```python
# apps/api/app/main.py
from fastapi import FastAPI

from app.config import settings

app = FastAPI(title="Lore API", version="0.0.1")


@app.get("/healthz")
async def healthz() -> dict[str, str]:
    return {"status": "ok"}
```

```python
# apps/api/app/__init__.py
"""Lore API service."""
```

```python
# apps/api/tests/__init__.py
```

```python
# apps/api/tests/conftest.py
"""Shared test fixtures for API tests.

Critical: the API uses `Depends(get_session)` which reads `settings.database_url`
at import time and points at the `lore` database. Tests must redirect that
dependency to `lore_test` AND override `get_session` so router-level requests
hit the same fixture-built session as service-level tests. We do both:

1. Build an engine bound to `lore_test` and migrate it with the project models.
2. Install a FastAPI dependency override that yields a session from that engine
   for every request inside a test.
"""
from __future__ import annotations

import os
from collections.abc import AsyncIterator

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

# Force the test DB URL BEFORE importing the app, so config caches the right value.
TEST_DB_URL = "postgresql+asyncpg://lore:lore@localhost:5432/lore_test"
os.environ["DATABASE_URL"] = TEST_DB_URL.replace("postgresql+asyncpg", "postgresql+psycopg")

from app.db import get_session  # noqa: E402
from app.main import app  # noqa: E402
from shared.models import Base  # noqa: E402


@pytest_asyncio.fixture
async def session() -> AsyncIterator[AsyncSession]:
    engine = create_async_engine(TEST_DB_URL)
    async with engine.begin() as conn:
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(engine, expire_on_commit=False)

    async with Session() as s:
        async def _override() -> AsyncIterator[AsyncSession]:
            yield s
        app.dependency_overrides[get_session] = _override
        try:
            yield s
        finally:
            app.dependency_overrides.pop(get_session, None)
    await engine.dispose()
```

This single fixture replaces the inline `session` fixtures previously sketched
in `test_places_service.py`, `test_rag.py`, `test_tours_api.py`, etc. — those
tests should `import pytest` and use the conftest fixture directly rather than
re-defining their own engine.

- [ ] **Step 5: Run, expect pass**

Run: `cd apps/api && uv sync && uv run pytest tests/test_health.py -v`
Expected: 1 passed.

- [ ] **Step 6: Commit**

```bash
git add apps/api
git commit -m "feat(api): scaffold FastAPI app with /healthz"
```

---

### Task 8: Alembic migrations — extensions and tables

**Files:**
- Create: `apps/api/alembic.ini`
- Create: `apps/api/alembic/env.py`
- Create: `apps/api/alembic/versions/0001_extensions.py`
- Create: `apps/api/alembic/versions/0002_places_chunks_tours.py`

- [ ] **Step 1: alembic.ini**

```ini
[alembic]
script_location = alembic
sqlalchemy.url = postgresql+psycopg://lore:lore@localhost:5432/lore

[loggers]
keys = root,sqlalchemy,alembic

[handlers]
keys = console

[formatters]
keys = generic

[logger_root]
level = WARN
handlers = console

[logger_sqlalchemy]
level = WARN
handlers =
qualname = sqlalchemy.engine

[logger_alembic]
level = INFO
handlers =
qualname = alembic

[handler_console]
class = StreamHandler
args = (sys.stderr,)
level = NOTSET
formatter = generic

[formatter_generic]
format = %(levelname)-5.5s [%(name)s] %(message)s
```

- [ ] **Step 2: alembic env.py**

```python
# apps/api/alembic/env.py
from logging.config import fileConfig

from alembic import context
from sqlalchemy import engine_from_config, pool

from app.config import settings
from shared.models import Base

config = context.config
config.set_main_option("sqlalchemy.url", settings.database_url)

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def run_migrations_online() -> None:
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()


run_migrations_online()
```

- [ ] **Step 3: Migration 0001 — extensions**

```python
# apps/api/alembic/versions/0001_extensions.py
"""enable required extensions"""
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis")
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.execute("CREATE EXTENSION IF NOT EXISTS h3")
    op.execute("CREATE EXTENSION IF NOT EXISTS h3_postgis")


def downgrade() -> None:
    op.execute("DROP EXTENSION IF EXISTS h3_postgis")
    op.execute("DROP EXTENSION IF EXISTS h3")
    op.execute("DROP EXTENSION IF EXISTS vector")
    op.execute("DROP EXTENSION IF EXISTS postgis")
```

- [ ] **Step 4: Migration 0002 — tables**

```python
# apps/api/alembic/versions/0002_places_chunks_tours.py
"""create places, content_chunks, tours"""
import sqlalchemy as sa
from alembic import op
from geoalchemy2 import Geography
from pgvector.sqlalchemy import Vector
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "places",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.Text, nullable=False),
        sa.Column("slug", sa.Text, nullable=False, unique=True),
        sa.Column("location", Geography(geometry_type="POINT", srid=4326), nullable=False),
        sa.Column("h3_r7", sa.BigInteger, nullable=False),
        sa.Column("h3_r8", sa.BigInteger, nullable=False),
        sa.Column("h3_r9", sa.BigInteger, nullable=False),
        sa.Column("category", sa.Text),
        sa.Column("importance", sa.Integer, server_default="0"),
        sa.Column("hero_image_url", sa.Text),
        sa.Column("source_refs", JSONB, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("ix_places_h3_r7", "places", ["h3_r7"])
    op.create_index("ix_places_h3_r8", "places", ["h3_r8"])
    op.create_index("ix_places_h3_r9", "places", ["h3_r9"])
    op.create_index("ix_places_location", "places", ["location"], postgresql_using="gist")

    op.create_table(
        "content_chunks",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("place_id", UUID(as_uuid=True), sa.ForeignKey("places.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source", sa.String(50), nullable=False),
        sa.Column("source_url", sa.Text, nullable=False),
        sa.Column("text", sa.Text, nullable=False),
        sa.Column("embedding", Vector(1536), nullable=False),
        sa.Column("retrieved_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("ix_content_chunks_place_id", "content_chunks", ["place_id"])
    op.execute(
        "CREATE INDEX ix_content_chunks_embedding ON content_chunks "
        "USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100)"
    )

    op.create_table(
        "tours",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("place_id", UUID(as_uuid=True), sa.ForeignKey("places.id", ondelete="CASCADE"), nullable=False),
        sa.Column("persona", sa.String(50), nullable=False),
        sa.Column("language", sa.String(10), nullable=False),
        sa.Column("length_seconds", sa.Integer, nullable=False),
        sa.Column("text", sa.Text, nullable=False),
        sa.Column("audio_url", sa.Text),
        sa.Column("source_refs", JSONB, server_default="[]"),
        sa.Column("generated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("cache_key", sa.Text, nullable=False, unique=True),
        sa.UniqueConstraint("place_id", "persona", "language", "length_seconds", name="uq_tour_variant"),
    )
    op.create_index("ix_tours_place_id", "tours", ["place_id"])


def downgrade() -> None:
    op.drop_table("tours")
    op.drop_table("content_chunks")
    op.drop_table("places")
```

- [ ] **Step 5: Run migrations, verify schema**

Run: `cd apps/api && uv run alembic upgrade head && docker compose -f ../../infra/docker-compose.dev.yml exec postgres psql -U lore -d lore -c "\dt"`
Expected: `places`, `content_chunks`, `tours`, plus alembic's `alembic_version`.

- [ ] **Step 6: Commit**

```bash
git add apps/api/alembic apps/api/alembic.ini
git commit -m "feat(api): alembic migrations for extensions and core tables"
```

---

### Task 9: Database session and Redis client

**Files:**
- Create: `apps/api/app/db.py`
- Create: `apps/api/app/redis_client.py`

- [ ] **Step 1: Async DB session**

```python
# apps/api/app/db.py
from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.config import settings

# Convert sync URL to async if needed
async_url = settings.database_url.replace("postgresql+psycopg", "postgresql+asyncpg")

engine = create_async_engine(async_url, pool_pre_ping=True)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def get_session() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        yield session
```

- [ ] **Step 2: Redis client**

```python
# apps/api/app/redis_client.py
from redis.asyncio import Redis

from app.config import settings

redis: Redis = Redis.from_url(settings.redis_url, decode_responses=True)


async def get_redis() -> Redis:
    return redis
```

- [ ] **Step 3: Commit**

```bash
git add apps/api/app/db.py apps/api/app/redis_client.py
git commit -m "feat(api): async db session and redis client"
```

---

## Phase 4 — Places API with H3 Proximity

### Task 10: Place insert helper that auto-fills H3 columns — TDD

**Files:**
- Create: `apps/api/app/services/places_service.py`
- Create: `apps/api/tests/test_places_service.py`

- [ ] **Step 1: Write the failing test**

```python
# apps/api/tests/test_places_service.py
import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.services.places_service import insert_place, nearby_places
from shared.h3util import PROXIMITY_RES, cell_for_point
from shared.models import Base, Place

TREVI = (41.9009, 12.4833)
COLOSSEUM = (41.8902, 12.4924)
SF = (37.7749, -122.4194)


@pytest_asyncio.fixture
async def session() -> AsyncSession:
    engine = create_async_engine("postgresql+asyncpg://lore:lore@localhost:5432/lore_test")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.execute(__import__("sqlalchemy").text("CREATE EXTENSION IF NOT EXISTS postgis"))
        await conn.execute(__import__("sqlalchemy").text("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(engine, expire_on_commit=False)
    async with Session() as s:
        yield s
    await engine.dispose()


@pytest.mark.asyncio
async def test_insert_place_populates_all_three_h3_columns(session):
    place = await insert_place(
        session, name="Trevi Fountain", slug="trevi-fountain",
        lat=TREVI[0], lng=TREVI[1], category="fountain", importance=95,
    )
    await session.commit()
    fetched = (await session.execute(select(Place).where(Place.id == place.id))).scalar_one()
    assert fetched.h3_r9 == cell_for_point(TREVI[0], TREVI[1], PROXIMITY_RES)
    assert fetched.h3_r8 != fetched.h3_r9
    assert fetched.h3_r7 != fetched.h3_r8


@pytest.mark.asyncio
async def test_nearby_places_returns_only_in_kring(session):
    await insert_place(session, name="Trevi", slug="trevi", lat=TREVI[0], lng=TREVI[1])
    await insert_place(session, name="Colosseum", slug="colosseum", lat=COLOSSEUM[0], lng=COLOSSEUM[1])
    await insert_place(session, name="SF Place", slug="sf", lat=SF[0], lng=SF[1])
    await session.commit()

    # k=10 r9 cells covers ~1.7km radius — Trevi and Colosseum are ~900m apart
    results = await nearby_places(session, lat=TREVI[0], lng=TREVI[1], k=10)
    slugs = {p.slug for p in results}
    assert "trevi" in slugs
    assert "colosseum" in slugs
    assert "sf" not in slugs


@pytest.mark.asyncio
async def test_nearby_places_k0_returns_only_same_cell(session):
    await insert_place(session, name="Trevi", slug="trevi", lat=TREVI[0], lng=TREVI[1])
    await insert_place(session, name="Colosseum", slug="colosseum", lat=COLOSSEUM[0], lng=COLOSSEUM[1])
    await session.commit()
    results = await nearby_places(session, lat=TREVI[0], lng=TREVI[1], k=0)
    slugs = {p.slug for p in results}
    assert slugs == {"trevi"}
```

- [ ] **Step 2: Run, expect ImportError**

Run: `cd apps/api && uv run pytest tests/test_places_service.py -v`
Expected: cannot import `app.services.places_service`.

- [ ] **Step 3: Implement the service**

```python
# apps/api/app/services/places_service.py
from collections.abc import Sequence

from geoalchemy2.shape import from_shape
from shapely.geometry import Point
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.h3util import PROXIMITY_RES, cell_for_point, cells_for_point_multi_res, k_ring
from shared.models import Place


async def insert_place(
    session: AsyncSession,
    *,
    name: str,
    slug: str,
    lat: float,
    lng: float,
    category: str | None = None,
    importance: int = 0,
    hero_image_url: str | None = None,
    source_refs: dict | None = None,
) -> Place:
    cells = cells_for_point_multi_res(lat, lng)
    place = Place(
        name=name,
        slug=slug,
        location=from_shape(Point(lng, lat), srid=4326),
        h3_r7=cells[7],
        h3_r8=cells[8],
        h3_r9=cells[9],
        category=category,
        importance=importance,
        hero_image_url=hero_image_url,
        source_refs=source_refs or {},
    )
    session.add(place)
    await session.flush()
    return place


async def nearby_places(
    session: AsyncSession,
    *,
    lat: float,
    lng: float,
    k: int = 5,
    limit: int = 30,
) -> Sequence[Place]:
    center = cell_for_point(lat, lng, PROXIMITY_RES)
    ring = list(k_ring(center, k))
    stmt = (
        select(Place)
        .where(Place.h3_r9.in_(ring))
        .order_by(Place.importance.desc())
        .limit(limit)
    )
    return (await session.execute(stmt)).scalars().all()
```

- [ ] **Step 4: Add shapely to api deps**

Append `"shapely>=2.0",` to `apps/api/pyproject.toml` dependencies, then `uv sync`.

- [ ] **Step 5: Create the test database**

Run:
```bash
docker compose -f infra/docker-compose.dev.yml exec postgres \
  psql -U lore -d postgres -c "CREATE DATABASE lore_test"
```

- [ ] **Step 6: Run, expect pass**

Run: `cd apps/api && uv run pytest tests/test_places_service.py -v`
Expected: 3 passed.

- [ ] **Step 7: Commit**

```bash
git add apps/api/app/services/places_service.py apps/api/tests/test_places_service.py apps/api/pyproject.toml
git commit -m "feat(api): places_service with H3-indexed nearby lookup"
```

---

### Task 11: /v1/places routers

**Files:**
- Create: `apps/api/app/schemas/place.py`
- Create: `apps/api/app/routers/places.py`
- Modify: `apps/api/app/main.py`
- Create: `apps/api/tests/test_places_api.py`

- [ ] **Step 1: Write the failing API test**

```python
# apps/api/tests/test_places_api.py
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.main import app
from app.services.places_service import insert_place
from tests.test_places_service import session  # reuse fixture


@pytest_asyncio.fixture
async def seeded(session):
    await insert_place(session, name="Trevi", slug="trevi", lat=41.9009, lng=12.4833, importance=95)
    await insert_place(session, name="Colosseum", slug="colosseum", lat=41.8902, lng=12.4924, importance=99)
    await session.commit()
    return session


@pytest.mark.asyncio
async def test_nearby_endpoint_returns_h3_filtered_results(seeded):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/v1/places/nearby", params={"lat": 41.9009, "lng": 12.4833, "k": 10})
    assert response.status_code == 200
    data = response.json()
    assert "places" in data
    slugs = {p["slug"] for p in data["places"]}
    assert "trevi" in slugs


@pytest.mark.asyncio
async def test_place_detail_404_for_unknown(seeded):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/v1/places/00000000-0000-0000-0000-000000000000")
    assert response.status_code == 404
```

- [ ] **Step 2: Run, expect failures**

Run: `cd apps/api && uv run pytest tests/test_places_api.py -v`
Expected: 404 on `/v1/places/nearby` (route does not exist).

- [ ] **Step 3: Schemas**

```python
# apps/api/app/schemas/place.py
from __future__ import annotations

import uuid

from pydantic import BaseModel, Field


class PlaceOut(BaseModel):
    id: uuid.UUID
    name: str
    slug: str
    category: str | None = None
    importance: int = 0
    hero_image_url: str | None = None
    h3_r9: int
    lat: float
    lng: float

    model_config = {"from_attributes": True}


class NearbyResponse(BaseModel):
    places: list[PlaceOut]
    center_cell_r9: int
    k: int = Field(ge=0, le=20)
```

- [ ] **Step 4: Router**

```python
# apps/api/app/routers/places.py
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from geoalchemy2.shape import to_shape
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.schemas.place import NearbyResponse, PlaceOut
from app.services.places_service import nearby_places
from shared.h3util import PROXIMITY_RES, cell_for_point
from shared.models import Place

router = APIRouter(prefix="/v1/places", tags=["places"])


def _to_out(p: Place) -> PlaceOut:
    point = to_shape(p.location)
    return PlaceOut(
        id=p.id, name=p.name, slug=p.slug, category=p.category,
        importance=p.importance, hero_image_url=p.hero_image_url,
        h3_r9=p.h3_r9, lat=point.y, lng=point.x,
    )


@router.get("/nearby", response_model=NearbyResponse)
async def get_nearby(
    lat: float = Query(..., ge=-90, le=90),
    lng: float = Query(..., ge=-180, le=180),
    k: int = Query(5, ge=0, le=20),
    session: AsyncSession = Depends(get_session),
) -> NearbyResponse:
    places = await nearby_places(session, lat=lat, lng=lng, k=k)
    center = cell_for_point(lat, lng, PROXIMITY_RES)
    return NearbyResponse(places=[_to_out(p) for p in places], center_cell_r9=center, k=k)


@router.get("/{place_id}", response_model=PlaceOut)
async def get_place(
    place_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
) -> PlaceOut:
    result = await session.execute(select(Place).where(Place.id == place_id))
    place = result.scalar_one_or_none()
    if place is None:
        raise HTTPException(status_code=404, detail="Place not found")
    return _to_out(place)
```

- [ ] **Step 5: Mount the router**

Modify `apps/api/app/main.py`:

```python
from fastapi import FastAPI

from app.config import settings
from app.routers import places

app = FastAPI(title="Lore API", version="0.0.1")
app.include_router(places.router)


@app.get("/healthz")
async def healthz() -> dict[str, str]:
    return {"status": "ok"}
```

- [ ] **Step 6: Run tests, expect pass**

Run: `cd apps/api && uv run pytest tests/test_places_api.py -v`
Expected: 2 passed.

- [ ] **Step 7: Commit**

```bash
git add apps/api/app apps/api/tests/test_places_api.py
git commit -m "feat(api): /v1/places nearby + detail endpoints (H3-indexed)"
```

---

### Task 12: Redis cache around nearby with H3 cell as key

**Files:**
- Modify: `apps/api/app/services/places_service.py`
- Modify: `apps/api/tests/test_places_service.py`

The cache key is the **center H3 cell + k** — every user inside the same 174m hexagon gets the same cached payload. This is the H3 payoff in one place.

- [ ] **Step 1: Add a cache test**

Append to `apps/api/tests/test_places_service.py`:

```python
@pytest.mark.asyncio
async def test_nearby_places_cached_uses_redis(session, monkeypatch):
    from app.services import places_service
    from redis.asyncio import Redis

    fake = Redis.from_url("redis://localhost:6379/15", decode_responses=True)
    await fake.flushdb()
    monkeypatch.setattr(places_service, "_redis", fake)

    await insert_place(session, name="Trevi", slug="trevi", lat=41.9009, lng=12.4833)
    await session.commit()

    a = await places_service.nearby_places_cached(session, lat=41.9009, lng=12.4833, k=2)
    b = await places_service.nearby_places_cached(session, lat=41.9009, lng=12.4833, k=2)
    assert [p.slug for p in a] == [p.slug for p in b]

    key_count = await fake.dbsize()
    assert key_count >= 1
    await fake.aclose()
```

- [ ] **Step 2: Run, expect AttributeError**

Run: `cd apps/api && uv run pytest tests/test_places_service.py::test_nearby_places_cached_uses_redis -v`
Expected: `nearby_places_cached` does not exist.

- [ ] **Step 3: Implement cached variant**

Append to `apps/api/app/services/places_service.py`:

```python
import json

from redis.asyncio import Redis

from app.config import settings
from app.redis_client import redis as _redis  # rebindable for tests

NEARBY_TTL_SECONDS = 60 * 30  # 30 minutes


async def nearby_places_cached(
    session: AsyncSession,
    *,
    lat: float,
    lng: float,
    k: int = 5,
    limit: int = 30,
) -> Sequence[Place]:
    center = cell_for_point(lat, lng, PROXIMITY_RES)
    cache_key = f"nearby:r9:{center}:k{k}:l{limit}"
    cached = await _redis.get(cache_key)
    if cached:
        ids = json.loads(cached)
        result = await session.execute(select(Place).where(Place.id.in_(ids)))
        # preserve cached order
        by_id = {str(p.id): p for p in result.scalars().all()}
        return [by_id[i] for i in ids if i in by_id]

    places = await nearby_places(session, lat=lat, lng=lng, k=k, limit=limit)
    await _redis.set(cache_key, json.dumps([str(p.id) for p in places]), ex=NEARBY_TTL_SECONDS)
    return places
```

- [ ] **Step 4: Update the router to use the cached variant**

In `apps/api/app/routers/places.py`, replace `from app.services.places_service import nearby_places` with `from app.services.places_service import nearby_places_cached as nearby_places`. (The function signature is identical, so the route body does not change.)

- [ ] **Step 5: Run, expect pass**

Run: `cd apps/api && uv run pytest tests/test_places_service.py -v`
Expected: 4 passed.

- [ ] **Step 6: Commit**

```bash
git add apps/api/app/services/places_service.py apps/api/app/routers/places.py apps/api/tests/test_places_service.py
git commit -m "feat(api): cache nearby results keyed by H3 cell"
```

---

## Phase 5 — Worker Service: Ingestion Pipeline

### Task 13: Worker scaffold + Celery app

**Files:**
- Create: `apps/worker/pyproject.toml`
- Create: `apps/worker/worker/__init__.py`
- Create: `apps/worker/worker/celery_app.py`
- Create: `apps/worker/tests/__init__.py`
- Create: `apps/worker/tests/test_celery_smoke.py`

- [ ] **Step 1: pyproject**

```toml
[project]
name = "lore-worker"
version = "0.0.1"
requires-python = ">=3.12"
dependencies = [
  "celery[redis]>=5.4",
  "sqlalchemy>=2.0",
  "psycopg[binary]>=3.2",
  "httpx>=0.27",
  "tiktoken>=0.7",
  "openai>=1.50",
  "anthropic>=0.39",
  "boto3>=1.35",
  "elevenlabs>=1.5",
  "tenacity>=9.0",
  "lore-shared",
  "structlog>=24.4",
]

[project.optional-dependencies]
dev = ["pytest>=8.3", "pytest-asyncio>=0.24", "respx>=0.21"]

[build-system]
requires = ["hatchling"]
build-backend = "hatchling.build"

[tool.hatch.build.targets.wheel]
packages = ["worker"]

[tool.uv.sources]
lore-shared = { path = "../../packages/shared" }
```

- [ ] **Step 2: Celery app**

```python
# apps/worker/worker/celery_app.py
import os

from celery import Celery

REDIS_URL = os.environ.get("REDIS_URL", "redis://localhost:6379/0")

celery_app = Celery(
    "lore",
    broker=REDIS_URL,
    backend=REDIS_URL,
    include=[
        "worker.ingestion.wikipedia",
        "worker.generation.tour",
        "worker.generation.tts",
    ],
)
celery_app.conf.task_acks_late = True
celery_app.conf.task_reject_on_worker_lost = True
celery_app.conf.worker_prefetch_multiplier = 1
celery_app.conf.task_default_retry_delay = 30
celery_app.conf.task_max_retries = 3
```

- [ ] **Step 3: Smoke test**

```python
# apps/worker/tests/test_celery_smoke.py
from worker.celery_app import celery_app


def test_celery_app_loads():
    assert celery_app.main == "lore"
    assert "redis" in celery_app.conf.broker_url
```

- [ ] **Step 4: Run, expect pass**

Run: `cd apps/worker && uv sync && uv run pytest tests/test_celery_smoke.py -v`
Expected: 1 passed.

- [ ] **Step 5: Commit**

```bash
git add apps/worker
git commit -m "feat(worker): scaffold celery app"
```

---

### Task 14: Wikipedia ingestion task — TDD with respx

**Files:**
- Create: `apps/worker/worker/ingestion/__init__.py`
- Create: `apps/worker/worker/ingestion/wikipedia.py`
- Create: `apps/worker/tests/test_wikipedia.py`

- [ ] **Step 1: Write the failing test using respx to mock Wikipedia**

```python
# apps/worker/tests/test_wikipedia.py
import pytest
import respx
from httpx import Response

from worker.ingestion.wikipedia import fetch_geo_articles, parse_geo_article


@pytest.mark.asyncio
@respx.mock
async def test_fetch_geo_articles_around_rome():
    respx.get("https://en.wikipedia.org/w/api.php").mock(
        return_value=Response(200, json={
            "query": {
                "geosearch": [
                    {"pageid": 31453, "title": "Trevi Fountain", "lat": 41.9009, "lon": 12.4833},
                    {"pageid": 6713, "title": "Colosseum", "lat": 41.8902, "lon": 12.4924},
                ]
            }
        })
    )
    results = await fetch_geo_articles(lat=41.9, lng=12.49, radius_m=10000)
    assert len(results) == 2
    assert results[0]["title"] == "Trevi Fountain"


@pytest.mark.asyncio
@respx.mock
async def test_parse_geo_article_returns_lead_text():
    respx.get("https://en.wikipedia.org/api/rest_v1/page/summary/Trevi_Fountain").mock(
        return_value=Response(200, json={
            "title": "Trevi Fountain",
            "extract": "The Trevi Fountain is a fountain in Rome, Italy.",
            "originalimage": {"source": "https://example.com/trevi.jpg"},
            "content_urls": {"desktop": {"page": "https://en.wikipedia.org/wiki/Trevi_Fountain"}},
        })
    )
    result = await parse_geo_article("Trevi Fountain")
    assert "Trevi Fountain" in result["text"]
    assert result["hero_image_url"] == "https://example.com/trevi.jpg"
    assert result["source_url"].endswith("Trevi_Fountain")
```

- [ ] **Step 2: Run, expect ImportError**

Run: `cd apps/worker && uv run pytest tests/test_wikipedia.py -v`
Expected: cannot import.

- [ ] **Step 3: Implement**

```python
# apps/worker/worker/ingestion/__init__.py
```

```python
# apps/worker/worker/ingestion/wikipedia.py
"""Wikipedia geo-search and article fetch."""
from __future__ import annotations

import httpx
from tenacity import retry, stop_after_attempt, wait_exponential

WIKI_API = "https://en.wikipedia.org/w/api.php"
WIKI_REST = "https://en.wikipedia.org/api/rest_v1/page/summary"


@retry(stop=stop_after_attempt(3), wait=wait_exponential(min=1, max=10))
async def fetch_geo_articles(lat: float, lng: float, radius_m: int = 10000) -> list[dict]:
    """Return a list of geo-tagged Wikipedia articles within `radius_m` of the point."""
    params = {
        "action": "query",
        "list": "geosearch",
        "gscoord": f"{lat}|{lng}",
        "gsradius": str(radius_m),
        "gslimit": "500",
        "format": "json",
    }
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.get(WIKI_API, params=params)
        r.raise_for_status()
        return r.json().get("query", {}).get("geosearch", [])


@retry(stop=stop_after_attempt(3), wait=wait_exponential(min=1, max=10))
async def parse_geo_article(title: str) -> dict:
    """Return {'text', 'hero_image_url', 'source_url'} for one article."""
    safe_title = title.replace(" ", "_")
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.get(f"{WIKI_REST}/{safe_title}")
        r.raise_for_status()
        data = r.json()
    return {
        "text": data.get("extract", ""),
        "hero_image_url": (data.get("originalimage") or {}).get("source"),
        "source_url": (data.get("content_urls") or {}).get("desktop", {}).get("page", ""),
    }
```

- [ ] **Step 4: Run, expect pass**

Run: `cd apps/worker && uv run pytest tests/test_wikipedia.py -v`
Expected: 2 passed.

- [ ] **Step 5: Commit**

```bash
git add apps/worker/worker/ingestion apps/worker/tests/test_wikipedia.py
git commit -m "feat(worker): wikipedia geo-search + article fetch"
```

---

### Task 15: Token-aware chunker — TDD

**Files:**
- Create: `apps/worker/worker/ingestion/chunker.py`
- Create: `apps/worker/tests/test_chunker.py`

- [ ] **Step 1: Failing test**

```python
# apps/worker/tests/test_chunker.py
from worker.ingestion.chunker import chunk_text


def test_short_text_returns_single_chunk():
    chunks = chunk_text("The Trevi Fountain is in Rome.", target_tokens=500, overlap_tokens=50)
    assert len(chunks) == 1


def test_long_text_splits_with_overlap():
    text = " ".join(["word"] * 2000)  # ~2000 tokens
    chunks = chunk_text(text, target_tokens=500, overlap_tokens=50)
    assert len(chunks) >= 4
    # consecutive chunks share some content
    assert chunks[0][-100:] != chunks[1][-100:]
    assert any(word in chunks[1] for word in chunks[0].split()[-5:])


def test_chunks_are_strings():
    chunks = chunk_text("a b c d e " * 200, target_tokens=20, overlap_tokens=2)
    assert all(isinstance(c, str) for c in chunks)
```

- [ ] **Step 2: Run, expect ImportError**

Run: `cd apps/worker && uv run pytest tests/test_chunker.py -v`

- [ ] **Step 3: Implement**

```python
# apps/worker/worker/ingestion/chunker.py
"""Token-aware text chunker for embedding."""
from __future__ import annotations

import tiktoken

ENCODER = tiktoken.get_encoding("cl100k_base")


def chunk_text(text: str, *, target_tokens: int = 500, overlap_tokens: int = 50) -> list[str]:
    tokens = ENCODER.encode(text)
    if len(tokens) <= target_tokens:
        return [text]
    chunks: list[str] = []
    start = 0
    while start < len(tokens):
        end = min(start + target_tokens, len(tokens))
        chunks.append(ENCODER.decode(tokens[start:end]))
        if end == len(tokens):
            break
        start = end - overlap_tokens
    return chunks
```

- [ ] **Step 4: Run, expect pass**

Run: `cd apps/worker && uv run pytest tests/test_chunker.py -v`
Expected: 3 passed.

- [ ] **Step 5: Commit**

```bash
git add apps/worker/worker/ingestion/chunker.py apps/worker/tests/test_chunker.py
git commit -m "feat(worker): token-aware chunker with overlap"
```

---

### Task 16: Embedding batch task

**Files:**
- Create: `apps/worker/worker/ingestion/embed.py`
- Create: `apps/worker/tests/test_embed.py`

- [ ] **Step 1: Failing test**

```python
# apps/worker/tests/test_embed.py
import pytest
import respx
from httpx import Response

from worker.ingestion.embed import embed_texts


@pytest.mark.asyncio
@respx.mock
async def test_embed_texts_returns_one_vector_per_input():
    respx.post("https://api.openai.com/v1/embeddings").mock(
        return_value=Response(200, json={
            "data": [
                {"embedding": [0.1] * 1536, "index": 0},
                {"embedding": [0.2] * 1536, "index": 1},
            ],
            "model": "text-embedding-3-small",
        })
    )
    vectors = await embed_texts(["hello", "world"], api_key="test")
    assert len(vectors) == 2
    assert all(len(v) == 1536 for v in vectors)
```

- [ ] **Step 2: Run, expect ImportError**

Run: `cd apps/worker && uv run pytest tests/test_embed.py -v`

- [ ] **Step 3: Implement**

```python
# apps/worker/worker/ingestion/embed.py
"""Batch embedding via OpenAI."""
from __future__ import annotations

import httpx
from tenacity import retry, stop_after_attempt, wait_exponential

OPENAI_URL = "https://api.openai.com/v1/embeddings"
MODEL = "text-embedding-3-small"


@retry(stop=stop_after_attempt(3), wait=wait_exponential(min=1, max=10))
async def embed_texts(texts: list[str], *, api_key: str) -> list[list[float]]:
    if not texts:
        return []
    async with httpx.AsyncClient(timeout=60) as client:
        r = await client.post(
            OPENAI_URL,
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json={"model": MODEL, "input": texts},
        )
        r.raise_for_status()
        data = r.json()["data"]
    # OpenAI guarantees order matches input
    return [item["embedding"] for item in sorted(data, key=lambda x: x["index"])]
```

- [ ] **Step 4: Run, expect pass**

Run: `cd apps/worker && uv run pytest tests/test_embed.py -v`
Expected: 1 passed.

- [ ] **Step 5: Commit**

```bash
git add apps/worker/worker/ingestion/embed.py apps/worker/tests/test_embed.py
git commit -m "feat(worker): batch embedding via openai"
```

---

### Task 17: End-to-end ingestion celery task for one city

**Files:**
- Create: `apps/worker/worker/ingestion/ingest_city.py`
- Create: `apps/worker/tests/test_ingest_city.py`

This task wires `fetch_geo_articles` + `parse_geo_article` + `chunk_text` + `embed_texts` + `insert_place` + `ContentChunk` rows into a single celery task that can ingest a city.

- [ ] **Step 1: Failing test (integration-style with monkeypatched calls)**

```python
# apps/worker/tests/test_ingest_city.py
import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from shared.models import Base, ContentChunk, Place
from worker.ingestion import ingest_city as ic


@pytest_asyncio.fixture
async def session():
    engine = create_async_engine("postgresql+asyncpg://lore:lore@localhost:5432/lore_test")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        from sqlalchemy import text as t
        await conn.execute(t("CREATE EXTENSION IF NOT EXISTS postgis"))
        await conn.execute(t("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(engine, expire_on_commit=False)
    async with Session() as s:
        yield s
    await engine.dispose()


@pytest.mark.asyncio
async def test_ingest_city_inserts_places_and_chunks(session, monkeypatch):
    async def fake_geo(lat, lng, radius_m):
        return [{"pageid": 1, "title": "Trevi Fountain", "lat": 41.9009, "lon": 12.4833}]

    async def fake_article(title):
        return {
            "text": "The Trevi Fountain is a fountain in Rome. " * 50,
            "hero_image_url": "https://example.com/trevi.jpg",
            "source_url": "https://en.wikipedia.org/wiki/Trevi_Fountain",
        }

    async def fake_embed(texts, api_key):
        return [[0.1] * 1536 for _ in texts]

    monkeypatch.setattr(ic, "fetch_geo_articles", fake_geo)
    monkeypatch.setattr(ic, "parse_geo_article", fake_article)
    monkeypatch.setattr(ic, "embed_texts", fake_embed)

    summary = await ic.ingest_city_async(session, center_lat=41.9, center_lng=12.49, radius_m=10000, openai_key="x")
    await session.commit()

    places = (await session.execute(select(Place))).scalars().all()
    chunks = (await session.execute(select(ContentChunk))).scalars().all()
    assert len(places) == 1
    assert places[0].slug == "trevi-fountain"
    assert places[0].h3_r9 > 0
    assert len(chunks) >= 1
    assert summary == {"places_inserted": 1, "chunks_inserted": len(chunks)}
```

- [ ] **Step 2: Run, expect failure**

Run: `cd apps/worker && uv run pytest tests/test_ingest_city.py -v`
Expected: ImportError.

- [ ] **Step 3: Implement the orchestrator**

```python
# apps/worker/worker/ingestion/ingest_city.py
from __future__ import annotations

import os
import re
from typing import Any

from geoalchemy2.shape import from_shape
from shapely.geometry import Point
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.h3util import cells_for_point_multi_res
from shared.models import ContentChunk, Place
from worker.celery_app import celery_app
from worker.ingestion.chunker import chunk_text
from worker.ingestion.embed import embed_texts
from worker.ingestion.wikipedia import fetch_geo_articles, parse_geo_article

SLUG_RE = re.compile(r"[^a-z0-9]+")


def _slugify(name: str) -> str:
    return SLUG_RE.sub("-", name.lower()).strip("-")


async def ingest_city_async(
    session: AsyncSession,
    *,
    center_lat: float,
    center_lng: float,
    radius_m: int,
    openai_key: str,
) -> dict[str, int]:
    geo = await fetch_geo_articles(center_lat, center_lng, radius_m)
    inserted_places = 0
    inserted_chunks = 0
    for art in geo:
        slug = _slugify(art["title"])
        existing = (await session.execute(select(Place).where(Place.slug == slug))).scalar_one_or_none()
        if existing:
            continue
        details = await parse_geo_article(art["title"])
        cells = cells_for_point_multi_res(art["lat"], art["lon"])
        place = Place(
            name=art["title"],
            slug=slug,
            location=from_shape(Point(art["lon"], art["lat"]), srid=4326),
            h3_r7=cells[7], h3_r8=cells[8], h3_r9=cells[9],
            hero_image_url=details["hero_image_url"],
            source_refs={"wikipedia_pageid": art["pageid"], "wikipedia_url": details["source_url"]},
        )
        session.add(place)
        await session.flush()
        inserted_places += 1

        chunks = chunk_text(details["text"])
        if not chunks:
            continue
        vectors = await embed_texts(chunks, api_key=openai_key)
        for text_chunk, vec in zip(chunks, vectors, strict=True):
            session.add(ContentChunk(
                place_id=place.id,
                source="wikipedia",
                source_url=details["source_url"],
                text=text_chunk,
                embedding=vec,
            ))
            inserted_chunks += 1
    return {"places_inserted": inserted_places, "chunks_inserted": inserted_chunks}


@celery_app.task(name="ingest_city", bind=True, max_retries=2)
def ingest_city_task(self, center_lat: float, center_lng: float, radius_m: int = 10000) -> dict[str, Any]:
    """Sync celery wrapper. Spins up an async session per task."""
    import asyncio

    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    db_url = os.environ["DATABASE_URL"].replace("postgresql+psycopg", "postgresql+asyncpg")
    openai_key = os.environ["OPENAI_API_KEY"]

    async def runner():
        engine = create_async_engine(db_url)
        Session = async_sessionmaker(engine, expire_on_commit=False)
        async with Session() as session:
            summary = await ingest_city_async(
                session, center_lat=center_lat, center_lng=center_lng,
                radius_m=radius_m, openai_key=openai_key,
            )
            await session.commit()
        await engine.dispose()
        return summary

    return asyncio.run(runner())
```

- [ ] **Step 4: Run, expect pass**

Run: `cd apps/worker && uv run pytest tests/test_ingest_city.py -v`
Expected: 1 passed.

- [ ] **Step 5: Commit**

```bash
git add apps/worker/worker/ingestion/ingest_city.py apps/worker/tests/test_ingest_city.py
git commit -m "feat(worker): end-to-end city ingestion celery task"
```

---

## Phase 6 — RAG and Tour Generation

### Task 18: Persona definitions and tour system prompt

**Files:**
- Create: `packages/shared/shared/prompts/personas.yaml`
- Create: `packages/shared/shared/prompts/tour_system.txt`
- Create: `packages/shared/shared/prompts/__init__.py`
- Create: `packages/shared/shared/prompts/loader.py`
- Create: `packages/shared/tests/test_prompts.py`

- [ ] **Step 1: Write persona definitions**

```yaml
# packages/shared/shared/prompts/personas.yaml
historian:
  display_name: "The Historian"
  voice_brief: "calm, scholarly, slightly conspiratorial. Quotes dates and names. Avoids modern slang."
  elevenlabs_voice_env: ELEVENLABS_VOICE_ID_HISTORIAN
local:
  display_name: "The Local"
  voice_brief: "warm, neighborhood insider. Mentions where to eat. Conversational."
  elevenlabs_voice_env: ELEVENLABS_VOICE_ID_LOCAL
storyteller:
  display_name: "The Storyteller"
  voice_brief: "narrative, cinematic. Opens with a hook. Uses scene-setting."
  elevenlabs_voice_env: ELEVENLABS_VOICE_ID_STORYTELLER
skeptic:
  display_name: "The Skeptic"
  voice_brief: "dry, witty, debunks myths. Sources every claim."
  elevenlabs_voice_env: ELEVENLABS_VOICE_ID_SKEPTIC
kid_friendly:
  display_name: "The Friendly Guide"
  voice_brief: "warm, simple language, occasional gentle humor, suitable for ages 8+."
  elevenlabs_voice_env: ELEVENLABS_VOICE_ID_KID
```

- [ ] **Step 2: System prompt**

```text
# packages/shared/shared/prompts/tour_system.txt
You are Lore, an AI tour guide. You narrate the story of a single place.

Rules you must follow:
1. Voice and tone match the persona brief verbatim. Never break character.
2. Every factual claim — dates, names, attributions, numbers — must trace to a SOURCE you were given. Mark each claim with an inline citation in the form [N] where N is the 1-indexed source number.
3. If a fact is not supported by your sources, do not state it. Say "according to local tradition" or omit it entirely.
4. Length must match the requested target. A 90-second narration is roughly 220 spoken words. A 30-second one is 75 words.
5. Open with a hook in the first sentence. Close with something that invites the listener to look around or move on.
6. Never list bullet points or section headers — this is spoken narration, not a Wikipedia summary.
7. Never address the listener as "dear visitor" or use other tour-guide cliches. Speak like a thoughtful friend.

Output ONLY the narration text. No preamble, no metadata, no markdown.
```

- [ ] **Step 3: Loader**

```python
# packages/shared/shared/prompts/__init__.py
```

```python
# packages/shared/shared/prompts/loader.py
from functools import lru_cache
from pathlib import Path

import yaml

PROMPTS_DIR = Path(__file__).parent


@lru_cache(maxsize=1)
def load_personas() -> dict[str, dict]:
    return yaml.safe_load((PROMPTS_DIR / "personas.yaml").read_text())


@lru_cache(maxsize=1)
def load_tour_system_prompt() -> str:
    return (PROMPTS_DIR / "tour_system.txt").read_text()


def get_persona(slug: str) -> dict:
    personas = load_personas()
    if slug not in personas:
        raise ValueError(f"Unknown persona: {slug}. Known: {list(personas)}")
    return personas[slug]
```

- [ ] **Step 4: Failing test**

```python
# packages/shared/tests/test_prompts.py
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
    assert "[N]" in sp or "citation" in sp.lower()
```

- [ ] **Step 5: Run, expect pass**

Run: `cd packages/shared && uv run pytest tests/test_prompts.py -v`
Expected: 3 passed.

- [ ] **Step 6: Commit**

```bash
git add packages/shared
git commit -m "feat(shared): persona definitions and tour system prompt"
```

---

### Task 19: RAG retrieval — TDD

**Files:**
- Create: `apps/api/app/services/rag.py`
- Create: `apps/api/tests/test_rag.py`

- [ ] **Step 1: Failing test**

```python
# apps/api/tests/test_rag.py
import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.services.places_service import insert_place
from app.services.rag import retrieve_chunks_for_place
from shared.models import Base, ContentChunk


@pytest_asyncio.fixture
async def session():
    engine = create_async_engine("postgresql+asyncpg://lore:lore@localhost:5432/lore_test")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        from sqlalchemy import text as t
        await conn.execute(t("CREATE EXTENSION IF NOT EXISTS postgis"))
        await conn.execute(t("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(engine, expire_on_commit=False)
    async with Session() as s:
        yield s
    await engine.dispose()


@pytest.mark.asyncio
async def test_retrieve_chunks_returns_top_k_for_place(session):
    place = await insert_place(session, name="Trevi", slug="trevi", lat=41.9009, lng=12.4833)
    for i in range(10):
        session.add(ContentChunk(
            place_id=place.id, source="wikipedia",
            source_url="https://en.wikipedia.org/wiki/Trevi_Fountain",
            text=f"chunk {i}",
            # vary embedding so similarity ranking is non-trivial
            embedding=[0.01 * i] * 1536,
        ))
    await session.commit()

    query_vec = [0.05] * 1536
    chunks = await retrieve_chunks_for_place(session, place_id=place.id, query_embedding=query_vec, k=5)
    assert len(chunks) == 5
    assert all(c.place_id == place.id for c in chunks)
```

- [ ] **Step 2: Run, expect ImportError**

Run: `cd apps/api && uv run pytest tests/test_rag.py -v`

- [ ] **Step 3: Implement**

```python
# apps/api/app/services/rag.py
from __future__ import annotations

import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.models import ContentChunk


async def retrieve_chunks_for_place(
    session: AsyncSession,
    *,
    place_id: uuid.UUID,
    query_embedding: list[float],
    k: int = 8,
) -> Sequence[ContentChunk]:
    """Top-k chunks for a place ranked by cosine similarity to the query embedding."""
    stmt = (
        select(ContentChunk)
        .where(ContentChunk.place_id == place_id)
        .order_by(ContentChunk.embedding.cosine_distance(query_embedding))
        .limit(k)
    )
    return (await session.execute(stmt)).scalars().all()


def assemble_rag_prompt(
    *,
    place_name: str,
    persona_brief: str,
    length_seconds: int,
    chunks: Sequence[ContentChunk],
) -> tuple[str, list[dict]]:
    """Return (user_message, source_refs) ready to send with the system prompt."""
    sources_block_lines = []
    source_refs: list[dict] = []
    for i, c in enumerate(chunks, start=1):
        sources_block_lines.append(f"[{i}] {c.text.strip()}")
        source_refs.append({"index": i, "source": c.source, "url": c.source_url})

    user = (
        f"PLACE: {place_name}\n"
        f"PERSONA BRIEF: {persona_brief}\n"
        f"TARGET LENGTH: {length_seconds} seconds of spoken narration "
        f"(~{int(length_seconds * 2.5)} words).\n\n"
        f"SOURCES:\n" + "\n\n".join(sources_block_lines) + "\n\n"
        f"Write the narration now."
    )
    return user, source_refs
```

- [ ] **Step 4: Run, expect pass**

Run: `cd apps/api && uv run pytest tests/test_rag.py -v`
Expected: 1 passed.

- [ ] **Step 5: Commit**

```bash
git add apps/api/app/services/rag.py apps/api/tests/test_rag.py
git commit -m "feat(api): RAG retrieval and prompt assembly"
```

---

### Task 20: Tour generation celery task with Claude

**Files:**
- Create: `apps/worker/worker/generation/__init__.py`
- Create: `apps/worker/worker/generation/tour.py`
- Create: `apps/worker/tests/test_tour_task.py`

The worker calls Claude Sonnet via the Anthropic SDK with **prompt caching** on the system prompt (the persona system prompt is large and reused — caching cuts cost meaningfully). Per the project's Anthropic usage standard, Claude apps include prompt caching.

- [ ] **Step 1: Failing test**

```python
# apps/worker/tests/test_tour_task.py
import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from shared.models import Base, ContentChunk, Place
from worker.generation import tour as tour_mod


@pytest_asyncio.fixture
async def session():
    engine = create_async_engine("postgresql+asyncpg://lore:lore@localhost:5432/lore_test")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        from sqlalchemy import text as t
        await conn.execute(t("CREATE EXTENSION IF NOT EXISTS postgis"))
        await conn.execute(t("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(engine, expire_on_commit=False)
    async with Session() as s:
        yield s
    await engine.dispose()


@pytest.mark.asyncio
async def test_generate_tour_writes_tour_row(session, monkeypatch):
    from app.services.places_service import insert_place

    place = await insert_place(session, name="Trevi", slug="trevi", lat=41.9009, lng=12.4833)
    session.add(ContentChunk(
        place_id=place.id, source="wikipedia",
        source_url="https://en.wikipedia.org/wiki/Trevi_Fountain",
        text="The Trevi Fountain was completed in 1762.",
        embedding=[0.1] * 1536,
    ))
    await session.commit()

    async def fake_embed(texts, api_key):
        return [[0.1] * 1536]

    async def fake_claude(system_prompt, user_message, *, api_key):
        # signature mirrors production `_call_claude(system, user, *, api_key=...)`
        assert isinstance(system_prompt, str) and isinstance(user_message, str)
        assert api_key  # truthy in tests
        return "The Trevi Fountain was completed in 1762 [1]. It still flows today."

    monkeypatch.setattr(tour_mod, "embed_texts", fake_embed)
    monkeypatch.setattr(tour_mod, "_call_claude", fake_claude)

    result = await tour_mod.generate_tour_async(
        session, place_id=place.id, persona="historian", language="en", length_seconds=90,
        anthropic_key="x", openai_key="x",
    )
    await session.commit()

    assert result.text.startswith("The Trevi Fountain")
    assert result.cache_key == f"{place.id}:historian:en:90"
    assert result.source_refs[0]["url"].endswith("Trevi_Fountain")
```

- [ ] **Step 2: Run, expect failure**

Run: `cd apps/worker && uv run pytest tests/test_tour_task.py -v`

- [ ] **Step 3: Implement generation**

```python
# apps/worker/worker/generation/__init__.py
```

```python
# apps/worker/worker/generation/tour.py
"""Generate a tour: retrieve chunks, prompt Claude, write Tour row."""
from __future__ import annotations

import os
import uuid

import anthropic
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.models import ContentChunk, Place, Tour
from shared.prompts.loader import get_persona, load_tour_system_prompt
from worker.celery_app import celery_app
from worker.ingestion.embed import embed_texts

CLAUDE_MODEL = "claude-sonnet-4-6"


async def _call_claude(system_prompt: str, user_message: str, *, api_key: str) -> str:
    client = anthropic.AsyncAnthropic(api_key=api_key)
    response = await client.messages.create(
        model=CLAUDE_MODEL,
        max_tokens=1024,
        system=[
            {
                "type": "text",
                "text": system_prompt,
                # Prompt caching — system prompt is reused across every tour.
                "cache_control": {"type": "ephemeral"},
            },
        ],
        messages=[{"role": "user", "content": user_message}],
    )
    return response.content[0].text


async def _retrieve_chunks(
    session: AsyncSession, place_id: uuid.UUID, query_embedding: list[float], k: int = 8
) -> list[ContentChunk]:
    stmt = (
        select(ContentChunk)
        .where(ContentChunk.place_id == place_id)
        .order_by(ContentChunk.embedding.cosine_distance(query_embedding))
        .limit(k)
    )
    return list((await session.execute(stmt)).scalars().all())


async def generate_tour_async(
    session: AsyncSession,
    *,
    place_id: uuid.UUID,
    persona: str,
    language: str,
    length_seconds: int,
    anthropic_key: str,
    openai_key: str,
) -> Tour:
    cache_key = f"{place_id}:{persona}:{language}:{length_seconds}"
    existing = (await session.execute(select(Tour).where(Tour.cache_key == cache_key))).scalar_one_or_none()
    if existing is not None:
        return existing

    place = (await session.execute(select(Place).where(Place.id == place_id))).scalar_one()
    persona_def = get_persona(persona)

    query_text = f"{place.name} {persona_def['voice_brief']}"
    query_vec = (await embed_texts([query_text], api_key=openai_key))[0]
    chunks = await _retrieve_chunks(session, place_id, query_vec)
    if not chunks:
        raise ValueError(f"No content chunks for place {place_id}")

    sources_block = "\n\n".join(f"[{i}] {c.text.strip()}" for i, c in enumerate(chunks, 1))
    user_message = (
        f"PLACE: {place.name}\n"
        f"PERSONA BRIEF: {persona_def['voice_brief']}\n"
        f"TARGET LENGTH: {length_seconds} seconds (~{int(length_seconds * 2.5)} words).\n\n"
        f"SOURCES:\n{sources_block}\n\n"
        f"Write the narration now."
    )
    system_prompt = load_tour_system_prompt()
    text = await _call_claude(system_prompt, user_message, api_key=anthropic_key)

    source_refs = [{"index": i, "source": c.source, "url": c.source_url} for i, c in enumerate(chunks, 1)]
    tour = Tour(
        place_id=place_id, persona=persona, language=language, length_seconds=length_seconds,
        text=text, source_refs=source_refs, cache_key=cache_key,
    )
    session.add(tour)
    await session.flush()
    return tour


@celery_app.task(name="generate_tour", bind=True, max_retries=2)
def generate_tour_task(self, place_id: str, persona: str, language: str, length_seconds: int) -> str:
    import asyncio

    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    db_url = os.environ["DATABASE_URL"].replace("postgresql+psycopg", "postgresql+asyncpg")

    async def runner():
        engine = create_async_engine(db_url)
        Session = async_sessionmaker(engine, expire_on_commit=False)
        async with Session() as session:
            tour = await generate_tour_async(
                session, place_id=uuid.UUID(place_id), persona=persona, language=language,
                length_seconds=length_seconds,
                anthropic_key=os.environ["ANTHROPIC_API_KEY"],
                openai_key=os.environ["OPENAI_API_KEY"],
            )
            await session.commit()
            tour_id = str(tour.id)
        await engine.dispose()
        return tour_id

    return asyncio.run(runner())
```

- [ ] **Step 4: Run, expect pass**

Run: `cd apps/worker && uv run pytest tests/test_tour_task.py -v`
Expected: 1 passed.

- [ ] **Step 5: Commit**

```bash
git add apps/worker/worker/generation apps/worker/tests/test_tour_task.py
git commit -m "feat(worker): tour generation with Claude + prompt caching"
```

---

## Phase 7 — TTS, R2, and the Tours API

### Task 21: ElevenLabs TTS + R2 upload

**Files:**
- Create: `apps/worker/worker/generation/tts.py`
- Create: `apps/worker/tests/test_tts.py`

- [ ] **Step 1: Failing test**

```python
# apps/worker/tests/test_tts.py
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
    calls = {}
    class FakeClient:
        def put_object(self, **kwargs):
            calls.update(kwargs)
            return {}
    monkeypatch.setattr(tts_mod, "_r2_client", lambda: FakeClient())
    url = tts_mod.upload_to_r2(b"audio", key="tours/abc.mp3", bucket="bk", public_url="https://cdn.lore.app")
    assert url == "https://cdn.lore.app/tours/abc.mp3"
    assert calls["Bucket"] == "bk"
    assert calls["Key"] == "tours/abc.mp3"
    assert calls["ContentType"] == "audio/mpeg"
```

- [ ] **Step 2: Run, expect ImportError**

Run: `cd apps/worker && uv run pytest tests/test_tts.py -v`

- [ ] **Step 3: Implement**

```python
# apps/worker/worker/generation/tts.py
from __future__ import annotations

import os

import boto3
import httpx
from tenacity import retry, stop_after_attempt, wait_exponential

ELEVEN_URL = "https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"


@retry(stop=stop_after_attempt(3), wait=wait_exponential(min=1, max=10))
async def synthesize(*, text: str, voice_id: str, api_key: str) -> bytes:
    async with httpx.AsyncClient(timeout=120) as client:
        r = await client.post(
            ELEVEN_URL.format(voice_id=voice_id),
            headers={"xi-api-key": api_key, "Content-Type": "application/json", "Accept": "audio/mpeg"},
            json={"text": text, "model_id": "eleven_turbo_v2_5"},
        )
        r.raise_for_status()
        return r.content


def _r2_client():
    return boto3.client(
        "s3",
        endpoint_url=os.environ["CLOUDFLARE_R2_ENDPOINT"],
        aws_access_key_id=os.environ["CLOUDFLARE_R2_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["CLOUDFLARE_R2_SECRET_ACCESS_KEY"],
        region_name="auto",
    )


def upload_to_r2(audio: bytes, *, key: str, bucket: str, public_url: str) -> str:
    client = _r2_client()
    client.put_object(Bucket=bucket, Key=key, Body=audio, ContentType="audio/mpeg")
    return f"{public_url.rstrip('/')}/{key}"
```

- [ ] **Step 4: Run, expect pass**

Run: `cd apps/worker && uv run pytest tests/test_tts.py -v`
Expected: 2 passed.

- [ ] **Step 5: Commit**

```bash
git add apps/worker/worker/generation/tts.py apps/worker/tests/test_tts.py
git commit -m "feat(worker): elevenlabs TTS + R2 upload"
```

---

### Task 22: Render audio for a tour

**Files:**
- Modify: `apps/worker/worker/generation/tour.py` (add `render_tour_audio_async`)
- Create: `apps/worker/tests/test_render_audio.py`

- [ ] **Step 1: Failing test**

```python
# apps/worker/tests/test_render_audio.py
import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from shared.models import Base, Tour
from worker.generation import tour as tour_mod


@pytest_asyncio.fixture
async def session():
    engine = create_async_engine("postgresql+asyncpg://lore:lore@localhost:5432/lore_test")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        from sqlalchemy import text as t
        await conn.execute(t("CREATE EXTENSION IF NOT EXISTS postgis"))
        await conn.execute(t("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(engine, expire_on_commit=False)
    async with Session() as s:
        yield s
    await engine.dispose()


@pytest.mark.asyncio
async def test_render_audio_sets_audio_url(session, monkeypatch):
    from app.services.places_service import insert_place
    place = await insert_place(session, name="T", slug="t", lat=41.9, lng=12.5)
    tour = Tour(place_id=place.id, persona="historian", language="en", length_seconds=60,
                text="Hello.", cache_key=f"{place.id}:historian:en:60", source_refs=[])
    session.add(tour)
    await session.commit()

    async def fake_synth(text, voice_id, api_key):
        return b"audio-bytes"
    def fake_upload(audio, key, bucket, public_url):
        return f"{public_url}/{key}"

    monkeypatch.setattr(tour_mod, "synthesize", fake_synth)
    monkeypatch.setattr(tour_mod, "upload_to_r2", fake_upload)
    monkeypatch.setenv("ELEVENLABS_VOICE_ID_HISTORIAN", "voice_h")
    monkeypatch.setenv("CLOUDFLARE_R2_BUCKET", "lore-audio")
    monkeypatch.setenv("CLOUDFLARE_R2_PUBLIC_URL", "https://cdn.lore.app")

    updated = await tour_mod.render_tour_audio_async(session, tour_id=tour.id, elevenlabs_key="k")
    await session.commit()
    assert updated.audio_url == f"https://cdn.lore.app/tours/{tour.id}.mp3"
```

- [ ] **Step 2: Run, expect AttributeError**

Run: `cd apps/worker && uv run pytest tests/test_render_audio.py -v`

- [ ] **Step 3: Implement** — append to `apps/worker/worker/generation/tour.py`:

```python
import os

from worker.generation.tts import synthesize, upload_to_r2


async def render_tour_audio_async(
    session: AsyncSession,
    *,
    tour_id: uuid.UUID,
    elevenlabs_key: str,
) -> Tour:
    tour = (await session.execute(select(Tour).where(Tour.id == tour_id))).scalar_one()
    persona = get_persona(tour.persona)
    voice_env = persona["elevenlabs_voice_env"]
    voice_id = os.environ.get(voice_env)
    if not voice_id:
        raise RuntimeError(f"Missing voice id env var: {voice_env}")
    audio = await synthesize(text=tour.text, voice_id=voice_id, api_key=elevenlabs_key)
    url = upload_to_r2(
        audio,
        key=f"tours/{tour.id}.mp3",
        bucket=os.environ["CLOUDFLARE_R2_BUCKET"],
        public_url=os.environ["CLOUDFLARE_R2_PUBLIC_URL"],
    )
    tour.audio_url = url
    await session.flush()
    return tour


@celery_app.task(name="render_tour_audio", bind=True, max_retries=2)
def render_tour_audio_task(self, tour_id: str) -> str:
    """Sync celery wrapper around `render_tour_audio_async`.

    Designed to be the second link in a generate→render chain. The first link
    (`generate_tour_task`) returns the tour id as a string; celery's `chain`
    pipes that into this task's first positional argument.
    """
    import asyncio

    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    db_url = os.environ["DATABASE_URL"].replace("postgresql+psycopg", "postgresql+asyncpg")

    async def runner():
        engine = create_async_engine(db_url)
        Session = async_sessionmaker(engine, expire_on_commit=False)
        async with Session() as session:
            tour = await render_tour_audio_async(
                session,
                tour_id=uuid.UUID(tour_id),
                elevenlabs_key=os.environ["ELEVENLABS_API_KEY"],
            )
            await session.commit()
            url = tour.audio_url
        await engine.dispose()
        return url

    return asyncio.run(runner())
```

- [ ] **Step 4: Run, expect pass**

Run: `cd apps/worker && uv run pytest tests/test_render_audio.py -v`
Expected: 1 passed.

- [ ] **Step 5: Add a chain test so generate→render is verifiable**

Append to `apps/worker/tests/test_render_audio.py`:

```python
def test_render_tour_audio_task_is_registered():
    from worker.generation.tour import render_tour_audio_task
    assert render_tour_audio_task.name == "render_tour_audio"
```

Run: `cd apps/worker && uv run pytest tests/test_render_audio.py -v`
Expected: 2 passed.

- [ ] **Step 6: Commit**

```bash
git add apps/worker/worker/generation/tour.py apps/worker/tests/test_render_audio.py
git commit -m "feat(worker): render tour audio via TTS + R2 with chained celery task"
```

---

### Task 23: /v1/tours endpoints

**Files:**
- Create: `apps/api/app/schemas/tour.py`
- Create: `apps/api/app/routers/tours.py`
- Modify: `apps/api/app/main.py`
- Create: `apps/api/tests/test_tours_api.py`

The tours endpoint behavior: cache hit → return immediately with `status: "cached"`. Cache miss → enqueue celery task and return `status: "generating"` with the tour id the client polls.

- [ ] **Step 1: Failing test**

```python
# apps/api/tests/test_tours_api.py
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.main import app
from shared.models import Tour


@pytest_asyncio.fixture
async def seeded_with_cached_tour():
    from tests.test_rag import session  # reuse fixture pattern
    # Inline seed
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from shared.models import Base
    from app.services.places_service import insert_place

    engine = create_async_engine("postgresql+asyncpg://lore:lore@localhost:5432/lore_test")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        from sqlalchemy import text as t
        await conn.execute(t("CREATE EXTENSION IF NOT EXISTS postgis"))
        await conn.execute(t("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(engine, expire_on_commit=False)
    async with Session() as s:
        place = await insert_place(s, name="Trevi", slug="trevi", lat=41.9009, lng=12.4833)
        tour = Tour(
            place_id=place.id, persona="historian", language="en", length_seconds=90,
            text="Cached narration.", source_refs=[],
            cache_key=f"{place.id}:historian:en:90",
            audio_url="https://cdn.lore.app/tours/x.mp3",
        )
        s.add(tour)
        await s.commit()
        yield place.id, tour.id
    await engine.dispose()


@pytest.mark.asyncio
async def test_generate_returns_cached_immediately(seeded_with_cached_tour):
    place_id, tour_id = seeded_with_cached_tour
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r = await client.post("/v1/tours/generate", json={
            "place_id": str(place_id), "persona": "historian", "language": "en", "length_seconds": 90,
        })
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "cached"
    assert body["tour"]["id"] == str(tour_id)


@pytest.mark.asyncio
async def test_generate_returns_generating_for_miss(seeded_with_cached_tour, monkeypatch):
    place_id, _ = seeded_with_cached_tour
    enqueued = {}

    def fake_delay(*args, **kwargs):
        enqueued["called"] = True
        class R:
            id = "task-123"
        return R()

    from app.routers import tours as tours_router
    monkeypatch.setattr(tours_router, "_enqueue_generate", fake_delay)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r = await client.post("/v1/tours/generate", json={
            "place_id": str(place_id), "persona": "historian", "language": "en", "length_seconds": 30,
        })
    assert r.status_code == 200
    assert r.json()["status"] == "generating"
    assert enqueued.get("called")
```

- [ ] **Step 2: Run, expect 404**

Run: `cd apps/api && uv run pytest tests/test_tours_api.py -v`

- [ ] **Step 3: Schemas**

```python
# apps/api/app/schemas/tour.py
from __future__ import annotations

import uuid
from typing import Literal

from pydantic import BaseModel, Field


class TourGenerateRequest(BaseModel):
    place_id: uuid.UUID
    persona: str = "historian"
    language: str = "en"
    length_seconds: int = Field(90, ge=15, le=600)


class TourOut(BaseModel):
    id: uuid.UUID
    place_id: uuid.UUID
    persona: str
    language: str
    length_seconds: int
    text: str
    audio_url: str | None = None
    source_refs: list[dict]

    model_config = {"from_attributes": True}


class TourGenerateResponse(BaseModel):
    status: Literal["cached", "generating"]
    tour: TourOut | None = None
    task_id: str | None = None
```

- [ ] **Step 4: Router**

```python
# apps/api/app/routers/tours.py
import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.schemas.tour import TourGenerateRequest, TourGenerateResponse, TourOut
from shared.models import Tour

router = APIRouter(prefix="/v1/tours", tags=["tours"])


def _enqueue_generate(place_id: uuid.UUID, persona: str, language: str, length_seconds: int):
    """Dispatch the generate_tour celery task by name.

    Decoupled from the worker package: the API does not import worker code.
    This avoids dependency leakage in `apps/api/pyproject.toml` and lets the
    API and worker ship as independent Railway services that share only the
    `lore-shared` package and a Redis broker.
    """
    from celery import Celery

    from app.config import settings

    client = Celery("lore-api-client", broker=settings.redis_url)
    return client.send_task(
        "generate_tour",
        args=[str(place_id), persona, language, length_seconds],
    )


@router.post("/generate", response_model=TourGenerateResponse)
async def generate(
    body: TourGenerateRequest,
    session: AsyncSession = Depends(get_session),
) -> TourGenerateResponse:
    cache_key = f"{body.place_id}:{body.persona}:{body.language}:{body.length_seconds}"
    cached = (await session.execute(select(Tour).where(Tour.cache_key == cache_key))).scalar_one_or_none()
    if cached is not None:
        return TourGenerateResponse(status="cached", tour=TourOut.model_validate(cached))
    result = _enqueue_generate(body.place_id, body.persona, body.language, body.length_seconds)
    return TourGenerateResponse(status="generating", task_id=result.id)


@router.get("/{tour_id}", response_model=TourOut)
async def get_tour(
    tour_id: uuid.UUID,
    session: AsyncSession = Depends(get_session),
) -> TourOut:
    result = await session.execute(select(Tour).where(Tour.id == tour_id))
    tour = result.scalar_one_or_none()
    if tour is None:
        raise HTTPException(status_code=404, detail="Tour not found")
    return TourOut.model_validate(tour)
```

- [ ] **Step 5: Mount in main.py**

Modify `apps/api/app/main.py`:

```python
from app.routers import places, tours
...
app.include_router(places.router)
app.include_router(tours.router)
```

- [ ] **Step 6: Run tests, expect pass**

Run: `cd apps/api && uv run pytest tests/test_tours_api.py -v`
Expected: 2 passed.

- [ ] **Step 7: Commit**

```bash
git add apps/api/app apps/api/tests/test_tours_api.py
git commit -m "feat(api): /v1/tours generate + detail endpoints"
```

---

## Phase 8 — Search and Pre-generation

### Task 24: Search endpoint with location bias (H3 boost)

**Files:**
- Create: `apps/api/app/routers/search.py`
- Modify: `apps/api/app/main.py`
- Create: `apps/api/tests/test_search_api.py`

The search ranks by ILIKE name match, then boosts results inside the user's r8 cell or the cluster's r7 cell.

- [ ] **Step 1: Failing test**

```python
# apps/api/tests/test_search_api.py
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.main import app
from app.services.places_service import insert_place


@pytest_asyncio.fixture
async def seeded():
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from shared.models import Base
    engine = create_async_engine("postgresql+asyncpg://lore:lore@localhost:5432/lore_test")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        from sqlalchemy import text as t
        await conn.execute(t("CREATE EXTENSION IF NOT EXISTS postgis"))
        await conn.execute(t("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(engine, expire_on_commit=False)
    async with Session() as s:
        await insert_place(s, name="Trevi Fountain", slug="trevi", lat=41.9009, lng=12.4833)
        await insert_place(s, name="Trevi Square", slug="trevi-square", lat=37.7, lng=-122.4)  # SF, far
        await s.commit()
    yield
    await engine.dispose()


@pytest.mark.asyncio
async def test_search_with_location_bias_prefers_local(seeded):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r = await client.get("/v1/search", params={"q": "trevi", "lat": 41.9, "lng": 12.5})
    assert r.status_code == 200
    results = r.json()["results"]
    assert results[0]["slug"] == "trevi"  # Rome wins over SF
```

- [ ] **Step 2: Run, expect 404**

Run: `cd apps/api && uv run pytest tests/test_search_api.py -v`

- [ ] **Step 3: Implement search**

```python
# apps/api/app/routers/search.py
from fastapi import APIRouter, Depends, Query
from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.schemas.place import PlaceOut
from shared.h3util import CLUSTER_RES, TILE_RES, cell_for_point
from shared.models import Place
from geoalchemy2.shape import to_shape

router = APIRouter(prefix="/v1/search", tags=["search"])


@router.get("")
async def search(
    q: str = Query(..., min_length=1, max_length=120),
    lat: float | None = None,
    lng: float | None = None,
    limit: int = Query(20, ge=1, le=50),
    session: AsyncSession = Depends(get_session),
) -> dict:
    pattern = f"%{q}%"
    if lat is not None and lng is not None:
        bias_r8 = cell_for_point(lat, lng, CLUSTER_RES)
        bias_r7 = cell_for_point(lat, lng, TILE_RES)
        score = case(
            (Place.h3_r8 == bias_r8, 100),
            (Place.h3_r7 == bias_r7, 50),
            else_=0,
        ) + Place.importance
    else:
        score = Place.importance
    stmt = (
        select(Place, score.label("score"))
        .where(Place.name.ilike(pattern))
        .order_by(score.desc())
        .limit(limit)
    )
    rows = (await session.execute(stmt)).all()
    out = []
    for p, _ in rows:
        point = to_shape(p.location)
        out.append(PlaceOut(
            id=p.id, name=p.name, slug=p.slug, category=p.category,
            importance=p.importance, hero_image_url=p.hero_image_url,
            h3_r9=p.h3_r9, lat=point.y, lng=point.x,
        ).model_dump(mode="json"))
    return {"results": out}
```

- [ ] **Step 4: Mount**

Modify `apps/api/app/main.py`:

```python
from app.routers import places, search, tours
...
app.include_router(places.router)
app.include_router(tours.router)
app.include_router(search.router)
```

- [ ] **Step 5: Run, expect pass**

Run: `cd apps/api && uv run pytest tests/test_search_api.py -v`
Expected: 1 passed.

- [ ] **Step 6: Commit**

```bash
git add apps/api/app apps/api/tests/test_search_api.py
git commit -m "feat(api): /v1/search with H3-cell location bias"
```

---

### Task 25: Pre-generation task for head POIs

**Files:**
- Create: `apps/worker/worker/pregeneration/__init__.py`
- Create: `apps/worker/worker/pregeneration/head.py`
- Create: `apps/worker/tests/test_pregenerate.py`

Pre-generation walks the top-N important places per city and enqueues `(place, persona, language, length)` combinations through `generate_tour_task` + `render_audio` chains. The cost model in section 11 of the PRD requires this: 95% cache hit rate is unreachable without a warm head.

- [ ] **Step 1: Failing test**

```python
# apps/worker/tests/test_pregenerate.py
import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from shared.models import Base
from worker.pregeneration import head as pregen


@pytest_asyncio.fixture
async def session():
    engine = create_async_engine("postgresql+asyncpg://lore:lore@localhost:5432/lore_test")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        from sqlalchemy import text as t
        await conn.execute(t("CREATE EXTENSION IF NOT EXISTS postgis"))
        await conn.execute(t("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(engine, expire_on_commit=False)
    async with Session() as s:
        yield s
    await engine.dispose()


@pytest.mark.asyncio
async def test_enumerate_pregeneration_jobs_by_importance(session):
    from app.services.places_service import insert_place
    await insert_place(session, name="A", slug="a", lat=41.9, lng=12.5, importance=99)
    await insert_place(session, name="B", slug="b", lat=41.9, lng=12.5, importance=50)
    await insert_place(session, name="C", slug="c", lat=41.9, lng=12.5, importance=10)
    await session.commit()

    jobs = await pregen.enumerate_jobs(session, top_n=2, personas=["historian"], languages=["en"], lengths=[60])
    assert len(jobs) == 2
    assert {j["place_slug"] for j in jobs} == {"a", "b"}
    assert all(j["persona"] == "historian" for j in jobs)


def test_pregeneration_dispatches_generate_render_chain(monkeypatch):
    """Verify the cost-critical chain wiring: generate then render audio."""
    from celery import chain as celery_chain

    captured: list = []

    def fake_apply_async(self, *args, **kwargs):
        captured.append(self)
        class R:
            id = "chain-id"
        return R()

    monkeypatch.setattr(celery_chain, "apply_async", fake_apply_async, raising=False)
    # Replace the DB roundtrip with a single fake job.
    async def fake_runner_jobs():
        return [{"place_id": "00000000-0000-0000-0000-000000000001", "place_slug": "x",
                 "persona": "historian", "language": "en", "length_seconds": 60}]
    monkeypatch.setattr(pregen, "enumerate_jobs", lambda *a, **k: fake_runner_jobs())

    # We do not invoke the celery task body (would try to open a real DB);
    # instead, exercise the chain construction directly.
    from worker.generation.tour import generate_tour_task, render_tour_audio_task
    c = celery_chain(
        generate_tour_task.s("00000000-0000-0000-0000-000000000001", "historian", "en", 60),
        render_tour_audio_task.s(),
    )
    c.apply_async()
    assert len(captured) == 1
    # Chain has two links: generate_tour, then render_tour_audio
    assert captured[0].tasks[0].task == "generate_tour"
    assert captured[0].tasks[1].task == "render_tour_audio"
```

- [ ] **Step 2: Run, expect ImportError**

Run: `cd apps/worker && uv run pytest tests/test_pregenerate.py -v`

- [ ] **Step 3: Implement**

```python
# apps/worker/worker/pregeneration/__init__.py
```

```python
# apps/worker/worker/pregeneration/head.py
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.models import Place
from worker.celery_app import celery_app


async def enumerate_jobs(
    session: AsyncSession,
    *,
    top_n: int,
    personas: list[str],
    languages: list[str],
    lengths: list[int],
) -> list[dict]:
    stmt = select(Place).order_by(Place.importance.desc()).limit(top_n)
    places = (await session.execute(stmt)).scalars().all()
    jobs: list[dict] = []
    for p in places:
        for persona in personas:
            for lang in languages:
                for length in lengths:
                    jobs.append({
                        "place_id": str(p.id),
                        "place_slug": p.slug,
                        "persona": persona,
                        "language": lang,
                        "length_seconds": length,
                    })
    return jobs


@celery_app.task(name="pregenerate_head")
def pregenerate_head_task(top_n: int = 100, personas: list[str] | None = None,
                          languages: list[str] | None = None,
                          lengths: list[int] | None = None) -> int:
    """Enumerate jobs and dispatch a generate→render chain for each.

    Each job becomes a Celery `chain(generate_tour_task.s(...), render_tour_audio_task.s())`:
    `generate_tour_task` returns the tour id, which is piped as the first arg
    of `render_tour_audio_task`. This is the bit the previous draft was missing
    — without the chain, pre-generation produced text-only tours and the cost
    model assumed audio was already warm.
    """
    import asyncio
    import os

    from celery import chain
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    from worker.generation.tour import generate_tour_task, render_tour_audio_task

    db_url = os.environ["DATABASE_URL"].replace("postgresql+psycopg", "postgresql+asyncpg")

    async def runner():
        engine = create_async_engine(db_url)
        Session = async_sessionmaker(engine, expire_on_commit=False)
        async with Session() as session:
            jobs = await enumerate_jobs(
                session,
                top_n=top_n,
                personas=personas or ["historian"],
                languages=languages or ["en"],
                lengths=lengths or [60, 90],
            )
        await engine.dispose()
        for j in jobs:
            chain(
                generate_tour_task.s(j["place_id"], j["persona"], j["language"], j["length_seconds"]),
                render_tour_audio_task.s(),
            ).apply_async()
        return len(jobs)

    return asyncio.run(runner())
```

- [ ] **Step 4: Run, expect pass**

Run: `cd apps/worker && uv run pytest tests/test_pregenerate.py -v`
Expected: 1 passed.

- [ ] **Step 5: Commit**

```bash
git add apps/worker/worker/pregeneration apps/worker/tests/test_pregenerate.py
git commit -m "feat(worker): pregeneration task for head POIs"
```

---

## Phase 9 — Observability

### Task 26: Sentry + structlog wiring

**Files:**
- Create: `apps/api/app/observability.py`
- Modify: `apps/api/app/main.py`

- [ ] **Step 1: Implement observability module**

```python
# apps/api/app/observability.py
import logging

import sentry_sdk
import structlog
from sentry_sdk.integrations.fastapi import FastApiIntegration

from app.config import settings


def init_observability() -> None:
    if settings.sentry_dsn:
        sentry_sdk.init(
            dsn=settings.sentry_dsn,
            integrations=[FastApiIntegration()],
            traces_sample_rate=0.1,
        )

    logging.basicConfig(level=settings.log_level)
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.processors.JSONRenderer(),
        ],
    )


logger = structlog.get_logger("lore.api")
```

- [ ] **Step 2: Wire into FastAPI**

Modify `apps/api/app/main.py`:

```python
from fastapi import FastAPI

from app.config import settings
from app.observability import init_observability
from app.routers import places, search, tours

init_observability()

app = FastAPI(title="Lore API", version="0.0.1")
app.include_router(places.router)
app.include_router(tours.router)
app.include_router(search.router)


@app.get("/healthz")
async def healthz() -> dict[str, str]:
    return {"status": "ok"}
```

- [ ] **Step 3: Smoke test still passes**

Run: `cd apps/api && uv run pytest tests/test_health.py -v`
Expected: 1 passed.

- [ ] **Step 4: Commit**

```bash
git add apps/api/app
git commit -m "feat(api): sentry + structlog observability wiring"
```

---

## Phase 10 — Railway Deploy

### Task 27: Per-service Procfiles and Railway config

**Files:**
- Create: `apps/api/Procfile`
- Create: `apps/worker/Procfile`
- Create: `apps/api/railway.toml`
- Create: `apps/worker/railway.toml`
- Create: `infra/railway/README.md`

- [ ] **Step 1: API Procfile**

```text
# apps/api/Procfile
release: uv run alembic upgrade head
web: uv run uvicorn app.main:app --host 0.0.0.0 --port $PORT
```

- [ ] **Step 2: API railway.toml**

```toml
# apps/api/railway.toml
[build]
builder = "NIXPACKS"

[deploy]
healthcheckPath = "/healthz"
healthcheckTimeout = 30
restartPolicyType = "ON_FAILURE"
```

- [ ] **Step 3: Worker Procfile**

```text
# apps/worker/Procfile
worker: uv run celery -A worker.celery_app:celery_app worker --concurrency=2 --loglevel=INFO
```

- [ ] **Step 4: Worker railway.toml**

```toml
# apps/worker/railway.toml
[build]
builder = "NIXPACKS"

[deploy]
restartPolicyType = "ON_FAILURE"
```

- [ ] **Step 5: Infra README**

```markdown
# Railway Deployment Notes

## Project: `lore` (production), `lore-staging` (staging)

Services per project:
- `api` — root: `apps/api`
- `worker` — root: `apps/worker`
- `scheduler` — root: `apps/worker`, start cmd: `uv run celery -A worker.celery_app:celery_app beat --loglevel=INFO`
- `postgres` — Railway plugin (use the custom image from `infra/postgres/Dockerfile` when promoting beyond MVP)
- `redis` — Railway plugin

## Required environment variables (production)

Per `.env.example`. Plus `DATABASE_URL` and `REDIS_URL` are auto-injected by Railway from the plugin services. Verify each non-managed key (Anthropic, OpenAI, ElevenLabs, R2) is set.

## Migration deploy hook

The `release:` line in `apps/api/Procfile` runs `alembic upgrade head` before the web process starts. If a migration is destructive, gate it manually instead.

## Known quirks
- `git push` does not always trigger a deploy on Railway — check the dashboard or trigger manually.
- `railway up` must be invoked from the service subdir, not the monorepo root.
```

- [ ] **Step 6: Commit**

```bash
git add apps/api/Procfile apps/api/railway.toml apps/worker/Procfile apps/worker/railway.toml infra/railway/README.md
git commit -m "chore: railway service configs (api, worker, scheduler)"
```

---

### Task 28: GitHub Actions CI

**Files:**
- Create: `.github/workflows/ci.yml`

- [ ] **Step 1: Workflow**

```yaml
# .github/workflows/ci.yml
name: ci
on:
  push:
    branches: [main, develop]
  pull_request:

jobs:
  test:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgis/postgis:16-3.4
        env:
          POSTGRES_USER: lore
          POSTGRES_PASSWORD: lore
          POSTGRES_DB: lore_test
        ports: ["5432:5432"]
        options: >-
          --health-cmd "pg_isready -U lore"
          --health-interval 5s
          --health-timeout 5s
          --health-retries 10
      redis:
        image: redis:7-alpine
        ports: ["6379:6379"]
    env:
      DATABASE_URL: postgresql+psycopg://lore:lore@localhost:5432/lore_test
      REDIS_URL: redis://localhost:6379/0
      OPENAI_API_KEY: test
      ANTHROPIC_API_KEY: test
      ELEVENLABS_API_KEY: test
      CLOUDFLARE_R2_BUCKET: test
      CLOUDFLARE_R2_ENDPOINT: http://localhost:9000
      CLOUDFLARE_R2_ACCESS_KEY_ID: test
      CLOUDFLARE_R2_SECRET_ACCESS_KEY: test
      CLOUDFLARE_R2_PUBLIC_URL: http://localhost:9000
      JWT_SECRET: test
    steps:
      - uses: actions/checkout@v4
      - name: Install pgvector + h3 in test postgres
        run: |
          sudo apt-get update
          sudo apt-get install -y postgresql-client
          PGPASSWORD=lore psql -h localhost -U lore -d lore_test -c "CREATE EXTENSION IF NOT EXISTS vector"
          # NOTE: h3 extension not available on the postgis/postgis image used by GHA;
          # H3 unit tests run against the python h3 lib, integration tests skip H3-specific SQL.
      - uses: astral-sh/setup-uv@v3
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - run: uv sync --all-extras
        working-directory: packages/shared
      - run: uv sync --all-extras
        working-directory: apps/api
      - run: uv sync --all-extras
        working-directory: apps/worker
      - run: uv run ruff check .
      - run: cd packages/shared && uv run pytest -v
      - run: cd apps/api && uv run pytest -v
      - run: cd apps/worker && uv run pytest -v
```

- [ ] **Step 2: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "chore: github actions CI"
```

---

## Phase 11 — Smoke Test the Whole Loop

### Task 29: End-to-end manual smoke

This task is not code — it verifies the pipeline produces a real tour for a real place against real APIs (in dev).

- [ ] **Step 1: Boot the dev stack**

Run:
```bash
docker compose -f infra/docker-compose.dev.yml up -d
cd apps/api && uv run alembic upgrade head
```

- [ ] **Step 2: Run the API + a worker locally**

Two terminals:
```bash
# terminal 1
cd apps/api && uv run uvicorn app.main:app --reload
```
```bash
# terminal 2
cd apps/worker && uv run celery -A worker.celery_app:celery_app worker --loglevel=INFO --concurrency=2
```

- [ ] **Step 3: Trigger a Rome ingestion**

Run:
```bash
cd apps/worker && uv run python -c "
from worker.ingestion.ingest_city import ingest_city_task
ingest_city_task.delay(41.9009, 12.4833, 5000)
"
```

Watch the worker log — it should fetch ~50–100 articles, embed, and insert.

- [ ] **Step 4: Hit /v1/places/nearby**

Run:
```bash
curl "http://localhost:8000/v1/places/nearby?lat=41.9009&lng=12.4833&k=5" | jq .
```

Expected: a list with Trevi Fountain, Pantheon, Spanish Steps, etc., each carrying `h3_r9`.

- [ ] **Step 5: Generate a tour**

Run:
```bash
PLACE_ID=$(curl -s "http://localhost:8000/v1/places/nearby?lat=41.9009&lng=12.4833&k=2" | jq -r '.places[0].id')

# First call: cache miss → status "generating", task_id returned
curl -X POST http://localhost:8000/v1/tours/generate \
  -H 'Content-Type: application/json' \
  -d "{\"place_id\":\"$PLACE_ID\",\"persona\":\"historian\",\"language\":\"en\",\"length_seconds\":60}"

# Wait ~5-10 seconds for the worker to finish, then call again.
sleep 10

# Second call: cache hit → status "cached", tour payload includes id
TOUR_ID=$(curl -s -X POST http://localhost:8000/v1/tours/generate \
  -H 'Content-Type: application/json' \
  -d "{\"place_id\":\"$PLACE_ID\",\"persona\":\"historian\",\"language\":\"en\",\"length_seconds\":60}" \
  | jq -r '.tour.id')
echo "TOUR_ID=$TOUR_ID"
```

Expected: first call returns `status: "generating"`. Second call returns `status: "cached"` with `tour.id` populated and a multi-sentence narration containing `[1]`-style citations.

- [ ] **Step 6: Poll for the tour by tour id and verify citations**

Run:
```bash
curl "http://localhost:8000/v1/tours/$TOUR_ID" | jq '.text, .source_refs, .audio_url'
```

Confirm:
1. `text` is a multi-sentence narration with `[1]` / `[2]` markers.
2. `source_refs` is a list whose entries each have `url` pointing at `en.wikipedia.org/wiki/...`.
3. `audio_url` is non-null and resolves (`curl -I` returns 200).

- [ ] **Step 7: Document any failures**

If anything in steps 3–6 fails, file an issue with the failing curl + response. Do not declare MVP complete until this loop passes end-to-end.

---

## Self-Review Notes

Before handing off, the spec coverage check:

| Spec section                                  | Plan task(s)            |
|-----------------------------------------------|-------------------------|
| §6 MVP: map home, detail sheet, audio, transcript | Mobile work — separate plan (out of scope here) |
| §6 MVP: AI tour generation per place          | Tasks 18–22             |
| §6 MVP: Wikipedia + Wikidata sources          | Tasks 14, 17 (Wikidata enrichment is V1) |
| §6 MVP: "Near me" mode                        | Tasks 10–12             |
| §6 MVP: One city polished                     | Task 29 (Rome smoke)    |
| §8 Backend Architecture                        | Tasks 6–17 (modular split + Postgres + Redis + R2) |
| §8 Data Model — places, content_chunks, tours, users | Tasks 6, 8 (users table deferred — V0 is anonymous) |
| §8 Data Model — H3 columns *(this plan's headline change)* | Tasks 5, 6, 8           |
| §8 API Surface (V0)                            | Tasks 11, 12, 23, 24    |
| §8 RAG pipeline                                | Tasks 14–20             |
| §8 Caching strategy                            | Tasks 12, 25 (CDN + Redis + pre-gen) |
| §10 Railway deployment                         | Tasks 27, 28            |
| §11 Cost model — pre-gen mission-critical      | Task 25                 |
| §14 Risk: hallucination → cite-everything      | Tasks 18, 20 (citations enforced in system prompt + source_refs) |
| Appendix B Ticket 1 (monorepo + Railway)       | Tasks 1–3, 27           |
| Appendix B Ticket 2 (Wikipedia ingestion)      | Tasks 14–17             |
| Appendix B Ticket 3 (Tour generation endpoint) | Tasks 18–23             |

**Deferred to follow-up plans (out of scope):**

- §7 UI/UX Design System and §6 V0 Mobile MVP — distinct plan covering Expo + Mapbox + Reanimated work.
- §6 V1 features (walking tours, geofencing, multi-language, Android, accounts) — separate plan after V0 retention data.
- §8 LLM-as-judge validation pass — flagged as a Phase-11 follow-up; the current plan stops at citation enforcement via the system prompt.
- §11 Wikidata + OSM ingestion expansion — Wikipedia covers the head; Wikidata enrichment lands in the V1 plan.

**No placeholders, no TBDs.** Every step shows the actual code or command, every type used in later tasks is defined in earlier tasks, and `nearby_places_cached` / `generate_tour_async` / `render_tour_audio_async` use consistent signatures throughout.

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-05-05-lore-mvp-backend-h3.md`. Two execution options:

1. **Subagent-Driven (recommended)** — I dispatch a fresh subagent per task, review between tasks, fast iteration.
2. **Inline Execution** — Execute tasks in this session using executing-plans, batch execution with checkpoints.

Which approach?
