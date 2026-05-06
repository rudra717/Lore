# Lore Web

Premium WebGL + Mapbox front-end for the Lore V0 backend. Stack:

- **Vite + React + TypeScript**
- **Framer Motion** — page transitions, sheet animation, micro-interactions
- **react-three-fiber + drei** — animated WebGL hero (distorted icosahedron, particle starfield, sparkles)
- **Mapbox GL** — dark map with 3D buildings, custom glassy markers
- **Tailwind** — design tokens, glassmorphism utilities

## Run

```bash
cd apps/web
cp .env.example .env
# fill in VITE_MAPBOX_TOKEN (free at mapbox.com); VITE_API_URL defaults to localhost:8000
pnpm install   # or: npm install / bun install
pnpm dev
```

Open `http://localhost:5173`. Make sure the FastAPI backend (`apps/api`) is running and Rome ingestion has been triggered (`scripts/smoke_rome.sh` or worker task).

## Structure

```
src/
├── api/client.ts         # typed fetch wrapper
├── hooks/                # useNearby, useTour (with polling)
├── scenes/HeroScene.tsx  # WebGL landing scene
├── components/
│   ├── Landing.tsx       # full-bleed hero + CTA
│   ├── MapHome.tsx       # mapbox + custom markers
│   ├── Topbar.tsx        # glass search with /v1/search
│   ├── PlaceSheet.tsx    # animated detail panel
│   ├── PersonaPicker.tsx # persona × length grid
│   ├── AudioPlayer.tsx   # waveform player with framer
│   └── Transcript.tsx    # tappable [N] citations
└── styles/index.css      # tailwind + design tokens
```

## Design notes

- Dark, near-black canvas with two radial accent washes (ember + violet).
- Display type: Fraunces (serif). Body: Inter.
- Glassmorphism via custom `.glass` / `.glass-strong` utilities.
- Springs everywhere (`stiffness: 380, damping: 38`) for a "real" feel.
- WebGL hero uses a distorted icosahedron + two orbiting torus rings + sparkles + 2 400 background star points. CPU-light enough to run on a laptop demo.
