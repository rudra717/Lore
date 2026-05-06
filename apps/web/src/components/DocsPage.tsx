import { motion } from "framer-motion";
import { useEffect, useState } from "react";

type Props = {
  onBack: () => void;
};

type Section = { id: string; label: string };

const SECTIONS: Section[] = [
  { id: "overview", label: "Overview" },
  { id: "quickstart", label: "Quickstart" },
  { id: "how-it-works", label: "How it works" },
  { id: "architecture", label: "Architecture" },
  { id: "api", label: "API reference" },
  { id: "personas", label: "Personas & length" },
  { id: "config", label: "Configuration" },
  { id: "deploy", label: "Deploy" },
  { id: "stack", label: "Tech stack" },
];

export function DocsPage({ onBack }: Props) {
  const [active, setActive] = useState<string>("overview");

  useEffect(() => {
    const handler = () => {
      let current = SECTIONS[0].id;
      for (const s of SECTIONS) {
        const el = document.getElementById(s.id);
        if (!el) continue;
        if (el.getBoundingClientRect().top < 140) current = s.id;
      }
      setActive(current);
    };
    const root = document.getElementById("docs-scroll");
    if (!root) return;
    root.addEventListener("scroll", handler, { passive: true });
    handler();
    return () => root.removeEventListener("scroll", handler);
  }, []);

  return (
    <div className="absolute inset-0 bg-ink-950 text-white overflow-hidden flex flex-col">
      <header className="shrink-0 px-5 sm:px-8 py-4 flex items-center gap-3 border-b border-white/8 bg-ink-950/70 backdrop-blur-xl">
        <motion.button
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.98 }}
          onClick={onBack}
          className="px-3.5 py-2 rounded-full glass text-sm text-white/85 hover:bg-white/[0.08] flex items-center gap-2"
        >
          <span className="text-white/70">←</span>
          <span className="hidden sm:inline">Back</span>
        </motion.button>
        <div className="flex items-center gap-2 px-3 py-2 rounded-full glass">
          <span className="w-2 h-2 rounded-full bg-ember-400 animate-pulse" />
          <span className="display text-base">Lore</span>
          <span className="text-[10px] uppercase tracking-[0.22em] text-white/45 ml-1">Docs</span>
        </div>
        <div className="hidden sm:flex ml-auto items-center gap-2 text-[11px] uppercase tracking-[0.22em] text-white/45">
          <span className="w-1.5 h-1.5 rounded-full bg-lore-cyan" />
          v0 · self-hosted
        </div>
      </header>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[260px_1fr] overflow-hidden">
        <nav className="hidden lg:block border-r border-white/8 px-5 py-8 overflow-y-auto custom-scroll">
          <p className="text-[11px] uppercase tracking-[0.22em] text-white/45 mb-3">On this page</p>
          <ul className="space-y-1">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className={`block px-3 py-1.5 rounded-md text-sm transition-colors ${
                    active === s.id
                      ? "bg-lore-violet/20 text-white"
                      : "text-white/60 hover:text-white hover:bg-white/[0.04]"
                  }`}
                >
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-8 p-4 rounded-2xl glass">
            <p className="text-xs text-white/55 leading-relaxed">
              Found something missing? Lore is open and self-hosted — fork it and ship a doc PR.
            </p>
          </div>
        </nav>

        <main
          id="docs-scroll"
          className="overflow-y-auto custom-scroll px-5 sm:px-10 py-10 sm:py-14 scroll-smooth"
        >
          <div className="max-w-3xl mx-auto space-y-16">
            <DocSection id="overview">
              <Eyebrow>Overview</Eyebrow>
              <H1>
                Turn the map <br />
                into a <span className="gradient-text">storybook.</span>
              </H1>
              <Lede>
                Lore is an offline-friendly, location-aware AI tour guide. Walk anywhere, allow
                your browser to share your location, and the app surfaces nearby places of interest
                with grounded, narrated tours — every sentence cited line by line.
              </Lede>
              <FeatureGrid>
                <Feature
                  title="Anywhere on Earth"
                  body="Browser geolocation kicks off ingestion for the H3 tile under your feet — Wikipedia + embeddings land in seconds."
                />
                <Feature
                  title="Personal narration"
                  body="Pick a persona, length, and language. Claude writes a tour grounded in retrieved sources, with inline citations."
                />
                <Feature
                  title="Cited by design"
                  body="Every numbered marker in a transcript links back to the underlying Wikipedia article — no hallucinated history."
                />
              </FeatureGrid>
            </DocSection>

            <DocSection id="quickstart">
              <Eyebrow>Quickstart</Eyebrow>
              <H2>Run the stack locally</H2>
              <P>
                Lore is a small monorepo — a FastAPI service, a Celery worker, and a Vite/React
                front-end. You'll need Postgres (with pgvector), Redis, and Python 3.13.
              </P>
              <Code>{`# 1. Clone & install
git clone <your-fork> lore && cd lore
uv sync                                  # API + worker
pnpm i --dir apps/web                    # web app

# 2. Configure secrets
cp apps/api/.env.example apps/api/.env
# fill in OPENAI_API_KEY, ANTHROPIC_API_KEY, DATABASE_URL, REDIS_URL,
# and the web's VITE_MAPBOX_TOKEN

# 3. Migrate the DB
cd apps/api && uv run alembic upgrade head

# 4. Run the three processes (one per terminal)
uv run uvicorn app.main:app --port 8001
uv run celery -A worker.celery_app worker --loglevel=info
pnpm --dir apps/web dev`}</Code>
              <Callout tone="ok">
                Open <Mono>http://localhost:5173</Mono> and grant location permission. The first
                time you visit a brand-new tile, ingestion runs in the background and markers
                stream in as Wikipedia and OpenAI respond.
              </Callout>
            </DocSection>

            <DocSection id="how-it-works">
              <Eyebrow>How it works</Eyebrow>
              <H2>From a coordinate to a narrated tour</H2>
              <Steps>
                <Step n={1} title="Geolocate">
                  The browser asks for your position. Lore falls back gracefully to a default city
                  if you deny — the rest of the flow is identical.
                </Step>
                <Step n={2} title="H3 tile lookup">
                  Your <Mono>(lat, lng)</Mono> is hashed into an H3 cell at resolution 7 (~5 km
                  across). The API checks Postgres for places already indexed in that tile.
                </Step>
                <Step n={3} title="On-demand ingest">
                  If the tile is empty, the API enqueues a Celery <Mono>ingest_city</Mono> task.
                  Wikipedia GeoSearch finds candidates, the worker fetches summaries, embeds them
                  with OpenAI, and writes <Mono>Place</Mono> + <Mono>ContentChunk</Mono> rows.
                </Step>
                <Step n={4} title="Nearby ranking">
                  The web app polls <Mono>/v1/places/nearby</Mono>; results stream onto the map
                  ranked by distance and importance.
                </Step>
                <Step n={5} title="Tour generation">
                  Pick a persona and length. The API runs a vector search over local chunks,
                  prompts Claude with the retrieved context, and returns a cited narration.
                </Step>
                <Step n={6} title="Optional voice">
                  If <Mono>ELEVENLABS_API_KEY</Mono> is set, the worker synthesizes audio and
                  uploads it to R2; the player streams it inline.
                </Step>
              </Steps>
            </DocSection>

            <DocSection id="architecture">
              <Eyebrow>Architecture</Eyebrow>
              <H2>Monorepo at a glance</H2>
              <Code>{`Wanderly/
├── apps/
│   ├── api/                  # FastAPI — public HTTP surface
│   │   ├── app/routers/      # nearby · search · ingest · tours
│   │   ├── app/schemas/      # pydantic request/response
│   │   ├── app/services/     # caching, generation orchestration
│   │   └── alembic/          # Postgres migrations
│   ├── worker/               # Celery — ingestion + TTS
│   │   ├── worker/ingestion/ # Wikipedia client, embedding
│   │   └── worker/tts/       # ElevenLabs + R2
│   └── web/                  # Vite + React + Mapbox + R3F
│       └── src/
│           ├── api/          # typed fetch client
│           ├── hooks/        # useGeolocation · useNearby · useTour
│           └── components/   # Topbar · NearbyList · MapHome · …
└── packages/shared/          # h3 utilities, ORM models`}</Code>
              <H3>Spatial indexing</H3>
              <P>
                Every place is keyed by three H3 cells — <Mono>r9</Mono> for marker dedup,{" "}
                <Mono>r7</Mono> for "have we ingested this neighborhood?", and <Mono>r5</Mono> for
                broad regional cache buckets. This keeps proximity queries an indexed integer match
                instead of a PostGIS distance scan.
              </P>
              <H3>Vector retrieval</H3>
              <P>
                Wikipedia summaries are embedded with <Mono>text-embedding-3-small</Mono> (1536d)
                and stored in pgvector. At generation time, the API does a top-k search inside the
                place's <Mono>r9</Mono> tile and feeds the chunks to Claude with prompt caching on
                the system header.
              </P>
            </DocSection>

            <DocSection id="api">
              <Eyebrow>API reference</Eyebrow>
              <H2>Endpoints you'll touch</H2>
              <EndpointTable />
              <H3>Generate a tour</H3>
              <Code>{`POST /v1/tours/generate
{
  "place_id": "fb2665cd-3d76-40da-b78b-d8c84ed55095",
  "persona": "historian",
  "language": "en",
  "length_seconds": 60
}

# 200 OK
{
  "status": "cached",
  "tour": {
    "id": "ab667e62-…",
    "text": "What you're standing before isn't merely decoration — …[1]",
    "audio_url": null,
    "source_refs": [
      { "url": "https://en.wikipedia.org/wiki/Trevi_Fountain",
        "index": 1, "source": "wikipedia" }
    ]
  }
}`}</Code>
              <Callout tone="info">
                The first call returns <Mono>{`{ "status": "generating", "task_id": "…" }`}</Mono>{" "}
                — re-POST the same body or fetch the tour by id to poll.
              </Callout>
            </DocSection>

            <DocSection id="personas">
              <Eyebrow>Personas &amp; length</Eyebrow>
              <H2>Five voices, four lengths</H2>
              <P>
                Persona is a system-prompt knob, not a model swap. Each persona pins a tone, a
                pacing, and a citation style; length controls roughly how many seconds of speech
                the script targets.
              </P>
              <PersonaTable />
            </DocSection>

            <DocSection id="config">
              <Eyebrow>Configuration</Eyebrow>
              <H2>Environment</H2>
              <EnvTable />
              <H3>Custom personas</H3>
              <P>
                Add a new entry to <Mono>apps/web/src/components/PersonaPicker.tsx</Mono> and a
                matching prompt template in <Mono>apps/api/app/services/personas.py</Mono>.
                Restart both services and it shows up in the picker.
              </P>
            </DocSection>

            <DocSection id="deploy">
              <Eyebrow>Deploy</Eyebrow>
              <H2>Run it on real infrastructure</H2>
              <P>Lore is three deployable units. The minimum production stack is:</P>
              <Bullets>
                <li>
                  <Mono>apps/api</Mono> on any container host (Railway, Fly, Render). Set the env
                  vars from the table above and expose port 8000.
                </li>
                <li>
                  <Mono>apps/worker</Mono> as a long-running container with the same env. One
                  process is enough for a small footprint.
                </li>
                <li>
                  <Mono>apps/web</Mono> as a static SPA on Vercel, Netlify, or Cloudflare Pages.
                  Set <Mono>VITE_API_URL</Mono> to your API origin.
                </li>
                <li>
                  Postgres with pgvector + Redis. Neon, Supabase, or any managed Postgres works as
                  long as <Mono>CREATE EXTENSION vector</Mono> is allowed.
                </li>
              </Bullets>
              <Callout tone="warn">
                Add your-frontend-origin to <Mono>app.main</Mono>'s CORS allow list before going
                live — the dev origins won't match production.
              </Callout>
            </DocSection>

            <DocSection id="stack">
              <Eyebrow>Tech stack</Eyebrow>
              <H2>What's under the hood</H2>
              <StackGrid />
              <p className="text-xs text-white/40 mt-8">
                Lore is MIT-licensed and built on open standards. Tour content is generated on
                demand; nothing about you leaves your self-hosted stack except the LLM/embedding
                calls you authorize.
              </p>
            </DocSection>
          </div>
        </main>
      </div>
    </div>
  );
}

function DocSection({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24">
      {children}
    </section>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="text-[11px] uppercase tracking-[0.24em] text-white/45 mb-3">{children}</p>;
}

function H1({ children }: { children: React.ReactNode }) {
  return <h1 className="display text-4xl sm:text-5xl leading-[1.05] mb-5">{children}</h1>;
}

function H2({ children }: { children: React.ReactNode }) {
  return <h2 className="display text-2xl sm:text-3xl mb-4">{children}</h2>;
}

function H3({ children }: { children: React.ReactNode }) {
  return <h3 className="text-base font-semibold text-white mt-8 mb-2">{children}</h3>;
}

function P({ children }: { children: React.ReactNode }) {
  return <p className="text-[15px] leading-relaxed text-white/75 mb-4">{children}</p>;
}

function Lede({ children }: { children: React.ReactNode }) {
  return <p className="text-lg leading-relaxed text-white/80 mb-8">{children}</p>;
}

function Mono({ children }: { children: React.ReactNode }) {
  return (
    <code className="px-1.5 py-0.5 rounded-md bg-white/8 border border-white/8 text-[12.5px] text-lore-cyan font-mono">
      {children}
    </code>
  );
}

function Code({ children }: { children: string }) {
  return (
    <pre className="my-5 px-4 py-4 rounded-2xl bg-ink-900/80 border border-white/8 overflow-x-auto custom-scroll text-[12.5px] leading-relaxed text-white/85 font-mono">
      {children}
    </pre>
  );
}

function Bullets({ children }: { children: React.ReactNode }) {
  return (
    <ul className="list-disc pl-5 space-y-2 text-[15px] leading-relaxed text-white/75 mb-4 marker:text-white/35">
      {children}
    </ul>
  );
}

function FeatureGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-2">{children}</div>;
}

function Feature({ title, body }: { title: string; body: string }) {
  return (
    <div className="p-4 rounded-2xl glass">
      <h3 className="text-sm font-semibold mb-1.5">{title}</h3>
      <p className="text-[13px] text-white/65 leading-relaxed">{body}</p>
    </div>
  );
}

function Steps({ children }: { children: React.ReactNode }) {
  return <ol className="space-y-4">{children}</ol>;
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-4">
      <span className="shrink-0 w-7 h-7 grid place-items-center rounded-full bg-gradient-to-br from-ember-400 to-lore-violet text-[12px] font-semibold">
        {n}
      </span>
      <div>
        <h4 className="text-sm font-semibold mb-1">{title}</h4>
        <p className="text-[14px] text-white/70 leading-relaxed">{children}</p>
      </div>
    </li>
  );
}

function Callout({
  tone,
  children,
}: {
  tone: "ok" | "info" | "warn";
  children: React.ReactNode;
}) {
  const palette = {
    ok: "border-emerald-400/30 bg-emerald-400/8",
    info: "border-lore-violet/30 bg-lore-violet/8",
    warn: "border-ember-500/30 bg-ember-500/8",
  }[tone];
  return (
    <div className={`my-5 p-4 rounded-2xl border ${palette}`}>
      <p className="text-[14px] text-white/85 leading-relaxed">{children}</p>
    </div>
  );
}

const ENDPOINTS: { method: string; path: string; purpose: string }[] = [
  { method: "GET", path: "/v1/places/nearby", purpose: "Top-k POIs around (lat, lng)." },
  { method: "GET", path: "/v1/search", purpose: "Full-text search biased to a coordinate." },
  { method: "POST", path: "/v1/ingest", purpose: "Kick off ingestion for an empty tile." },
  { method: "POST", path: "/v1/tours/generate", purpose: "Generate (or fetch cached) narration." },
  { method: "GET", path: "/v1/tours/{id}", purpose: "Poll a previously dispatched tour." },
];

function EndpointTable() {
  return (
    <div className="my-4 rounded-2xl border border-white/10 overflow-hidden">
      <table className="w-full text-[13px]">
        <thead className="bg-white/[0.04] text-white/55 uppercase tracking-[0.16em] text-[10px]">
          <tr>
            <th className="px-4 py-2 text-left">Method</th>
            <th className="px-4 py-2 text-left">Path</th>
            <th className="px-4 py-2 text-left">Purpose</th>
          </tr>
        </thead>
        <tbody>
          {ENDPOINTS.map((e) => (
            <tr key={e.path} className="border-t border-white/6">
              <td className="px-4 py-2.5 font-mono text-lore-cyan">{e.method}</td>
              <td className="px-4 py-2.5 font-mono text-white/85">{e.path}</td>
              <td className="px-4 py-2.5 text-white/65">{e.purpose}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const PERSONAS: { id: string; label: string; voice: string }[] = [
  { id: "historian", label: "Historian", voice: "Sober, dates-and-context, footnoted." },
  { id: "local", label: "Local", voice: "First-person, opinionated, where to actually eat." },
  { id: "storyteller", label: "Storyteller", voice: "Cinematic, scene-led, present tense." },
  { id: "skeptic", label: "Skeptic", voice: "Sources every claim, flags myth from record." },
  { id: "kid_friendly", label: "Kid-friendly", voice: "Short sentences, vivid, never grim." },
];

function PersonaTable() {
  return (
    <div className="my-4 rounded-2xl border border-white/10 overflow-hidden">
      <table className="w-full text-[13px]">
        <thead className="bg-white/[0.04] text-white/55 uppercase tracking-[0.16em] text-[10px]">
          <tr>
            <th className="px-4 py-2 text-left">Slug</th>
            <th className="px-4 py-2 text-left">Persona</th>
            <th className="px-4 py-2 text-left">Voice</th>
          </tr>
        </thead>
        <tbody>
          {PERSONAS.map((p) => (
            <tr key={p.id} className="border-t border-white/6">
              <td className="px-4 py-2.5 font-mono text-lore-cyan">{p.id}</td>
              <td className="px-4 py-2.5 text-white/85">{p.label}</td>
              <td className="px-4 py-2.5 text-white/65">{p.voice}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-4 py-2 text-[11px] text-white/45 border-t border-white/6 bg-white/[0.02]">
        Lengths: 30s · 60s · 90s · 180s.
      </p>
    </div>
  );
}

const ENV_VARS: { key: string; required: boolean; note: string }[] = [
  { key: "DATABASE_URL", required: true, note: "Postgres connection string with pgvector enabled." },
  { key: "REDIS_URL", required: true, note: "Celery broker + result backend." },
  { key: "OPENAI_API_KEY", required: true, note: "Embeddings (text-embedding-3-small)." },
  { key: "ANTHROPIC_API_KEY", required: true, note: "Tour generation (Claude Sonnet)." },
  { key: "ELEVENLABS_API_KEY", required: false, note: "Optional voice synthesis. Text-only without it." },
  { key: "R2_ACCESS_KEY_ID", required: false, note: "Audio storage. Skipped when ElevenLabs is off." },
  { key: "R2_SECRET_ACCESS_KEY", required: false, note: "Companion to the R2 access key." },
  { key: "R2_BUCKET", required: false, note: "Bucket name for generated audio." },
  { key: "VITE_API_URL", required: true, note: "Web → API origin (e.g. https://api.your-host.com)." },
  { key: "VITE_MAPBOX_TOKEN", required: true, note: "Public Mapbox token for the dark map style." },
];

function EnvTable() {
  return (
    <div className="my-4 rounded-2xl border border-white/10 overflow-hidden">
      <table className="w-full text-[13px]">
        <thead className="bg-white/[0.04] text-white/55 uppercase tracking-[0.16em] text-[10px]">
          <tr>
            <th className="px-4 py-2 text-left">Variable</th>
            <th className="px-4 py-2 text-left">Required</th>
            <th className="px-4 py-2 text-left">Notes</th>
          </tr>
        </thead>
        <tbody>
          {ENV_VARS.map((v) => (
            <tr key={v.key} className="border-t border-white/6">
              <td className="px-4 py-2.5 font-mono text-lore-cyan">{v.key}</td>
              <td className="px-4 py-2.5">
                {v.required ? (
                  <span className="text-emerald-400">required</span>
                ) : (
                  <span className="text-white/45">optional</span>
                )}
              </td>
              <td className="px-4 py-2.5 text-white/65">{v.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const STACK: { name: string; role: string }[] = [
  { name: "FastAPI", role: "HTTP API surface, async-first." },
  { name: "Celery + Redis", role: "Background ingestion and TTS." },
  { name: "Postgres + pgvector", role: "POI rows + 1536-dim embedding store." },
  { name: "H3", role: "Hex tile indexing for cheap proximity queries." },
  { name: "Claude", role: "Cited tour generation with prompt caching." },
  { name: "OpenAI Embeddings", role: "text-embedding-3-small for retrieval." },
  { name: "ElevenLabs", role: "Optional voice synthesis." },
  { name: "Mapbox GL", role: "Dark 3D-extruded basemap." },
  { name: "react-three-fiber", role: "Hero scene WebGL." },
  { name: "Framer Motion", role: "All the page-level transitions." },
];

function StackGrid() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
      {STACK.map((s) => (
        <div
          key={s.name}
          className="p-3 rounded-xl glass flex items-baseline justify-between gap-3"
        >
          <span className="text-sm font-semibold text-white">{s.name}</span>
          <span className="text-[12px] text-white/55 text-right">{s.role}</span>
        </div>
      ))}
    </div>
  );
}
