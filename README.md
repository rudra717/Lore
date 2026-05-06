# Lore — Every place has a story.

Mobile-first AI tour guide. This repo is the backend monorepo (API, worker, shared package).

## Architecture (one-liner)

FastAPI gateway + Celery worker + Postgres (PostGIS, pgvector, h3-pg) + Redis + Cloudflare R2. Location indexing uses **Uber's H3 hexagonal grid** (resolutions 7/8/9 for tiles/clusters/proximity) instead of S2 — uniform neighbor distances make `kRing` proximity queries trivial to cache by cell ID.

## Quickstart

```bash
cp .env.example .env
docker compose -f infra/docker-compose.dev.yml up -d
cd apps/api && uv sync && uv run alembic upgrade head && uv run uvicorn app.main:app --reload
```

## Layout

```
apps/
  api/        FastAPI gateway
  worker/     Celery worker
  web/        (placeholder for marketing/admin site)
packages/
  shared/     ORM models, H3 helpers, prompts (used by api + worker)
infra/
  postgres/   Custom image with PostGIS + h3-pg
  railway/    Deployment notes
docs/
  superpowers/plans/    Active implementation plans
```

## Active plan

[docs/superpowers/plans/2026-05-05-lore-mvp-backend-h3.md](docs/superpowers/plans/2026-05-05-lore-mvp-backend-h3.md)
