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
