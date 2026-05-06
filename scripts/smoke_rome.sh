#!/usr/bin/env bash
# End-to-end smoke for the Lore V0 backend. Boots Rome data, generates a tour,
# polls until ready, verifies citations + audio_url. Run AFTER docker compose
# stack is up, alembic has migrated, and the api + worker processes are live
# (see docs/superpowers/plans/2026-05-05-lore-mvp-backend-h3.md Task 29).
#
# Usage:
#   ./scripts/smoke_rome.sh
set -euo pipefail

API="${API:-http://localhost:8000}"
LAT="${LAT:-41.9009}"
LNG="${LNG:-12.4833}"
PERSONA="${PERSONA:-historian}"
LANGUAGE="${LANGUAGE:-en}"
LENGTH="${LENGTH:-60}"

need() { command -v "$1" >/dev/null 2>&1 || { echo "missing: $1"; exit 1; }; }
need curl
need jq

echo "=== Step 1: nearby places (k=5) ==="
curl -fsS "$API/v1/places/nearby?lat=$LAT&lng=$LNG&k=5" | jq '.places[] | {slug, h3_r9, importance}'

PLACE_ID=$(curl -fsS "$API/v1/places/nearby?lat=$LAT&lng=$LNG&k=2" | jq -r '.places[0].id')
[ -z "$PLACE_ID" ] || [ "$PLACE_ID" = "null" ] && { echo "no place returned — run ingestion first"; exit 1; }
echo "PLACE_ID=$PLACE_ID"

echo "=== Step 2: first generate (expect generating) ==="
FIRST=$(curl -fsS -X POST "$API/v1/tours/generate" \
  -H 'Content-Type: application/json' \
  -d "{\"place_id\":\"$PLACE_ID\",\"persona\":\"$PERSONA\",\"language\":\"$LANGUAGE\",\"length_seconds\":$LENGTH}")
echo "$FIRST" | jq .
[ "$(echo "$FIRST" | jq -r '.status')" = "generating" ] || echo "WARN: expected generating on cold call"

echo "=== Step 3: poll for cached tour (up to 60s) ==="
TOUR_ID=""
for i in $(seq 1 12); do
  sleep 5
  RESP=$(curl -fsS -X POST "$API/v1/tours/generate" \
    -H 'Content-Type: application/json' \
    -d "{\"place_id\":\"$PLACE_ID\",\"persona\":\"$PERSONA\",\"language\":\"$LANGUAGE\",\"length_seconds\":$LENGTH}")
  STATUS=$(echo "$RESP" | jq -r '.status')
  if [ "$STATUS" = "cached" ]; then
    TOUR_ID=$(echo "$RESP" | jq -r '.tour.id')
    echo "cached after ${i} polls (TOUR_ID=$TOUR_ID)"
    break
  fi
  echo "poll $i: status=$STATUS"
done
[ -n "$TOUR_ID" ] || { echo "tour did not finish in 60s — check worker logs"; exit 1; }

echo "=== Step 4: fetch tour by id and verify citations + audio ==="
TOUR=$(curl -fsS "$API/v1/tours/$TOUR_ID")
echo "$TOUR" | jq '{text, source_refs, audio_url}'

echo "$TOUR" | jq -e '.text | test("\\[1\\]")' >/dev/null || { echo "FAIL: no [1] citation in text"; exit 1; }
echo "$TOUR" | jq -e '.source_refs | length > 0' >/dev/null || { echo "FAIL: empty source_refs"; exit 1; }
AUDIO_URL=$(echo "$TOUR" | jq -r '.audio_url')
[ "$AUDIO_URL" != "null" ] && [ -n "$AUDIO_URL" ] || { echo "FAIL: audio_url missing"; exit 1; }
curl -fsI "$AUDIO_URL" >/dev/null || { echo "FAIL: audio_url unreachable: $AUDIO_URL"; exit 1; }

echo "=== SMOKE PASSED ==="
