# Postgres image notes

Image extends `pgvector/pgvector:pg16` with `postgis` and `h3-pg` so a single Postgres instance carries everything Lore needs.

## Extension verification

After bringing the stack up, confirm all four extensions install cleanly:

```bash
docker compose -f ../docker-compose.dev.yml exec postgres \
  psql -U lore -d lore -c "
    CREATE EXTENSION IF NOT EXISTS postgis;
    CREATE EXTENSION IF NOT EXISTS vector;
    CREATE EXTENSION IF NOT EXISTS h3;
    CREATE EXTENSION IF NOT EXISTS h3_postgis;
    SELECT h3_lat_lng_to_cell(POINT(12.4924, 41.8902), 9);
  "
```

Expected: a 64-bit H3 cell ID for the Trevi Fountain coordinates.

## Fallback if `postgresql-16-h3` isn't available

The `postgresql-16-h3` Debian package is published by Zachary Hammer's PPA. If the build host can't fetch it, build from source:

```dockerfile
RUN apt-get update && apt-get install -y build-essential cmake git postgresql-server-dev-16 \
 && git clone --depth=1 https://github.com/zachasme/h3-pg.git /tmp/h3-pg \
 && cd /tmp/h3-pg && make && make install \
 && rm -rf /tmp/h3-pg
```

Document the change in this file if you switch.
