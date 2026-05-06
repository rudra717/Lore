import { motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";

import { api, type Place } from "../api/client";

type GeoResult = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  context?: string;
  kind: "place" | "geo";
  place?: Place;
};

type Props = {
  onPick: (p: Place) => void;
  onTravel?: (target: { lat: number; lng: number; name: string }) => void;
  center: { lat: number; lng: number };
  onBack: () => void;
};

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN ?? "";

async function mapboxGeocode(
  query: string,
  near: { lat: number; lng: number },
): Promise<GeoResult[]> {
  if (!MAPBOX_TOKEN) return [];
  const types = "country,region,place,district,locality,neighborhood,poi";
  const url =
    `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json` +
    `?access_token=${MAPBOX_TOKEN}` +
    `&proximity=${near.lng},${near.lat}` +
    `&types=${types}` +
    `&limit=8&language=en&autocomplete=true`;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      features?: Array<{
        id: string;
        text: string;
        place_name?: string;
        center: [number, number];
      }>;
    };
    return (data.features ?? []).map((f) => ({
      id: `geo:${f.id}`,
      name: f.text,
      lat: f.center[1],
      lng: f.center[0],
      context: f.place_name?.replace(`${f.text}, `, "") ?? "",
      kind: "geo" as const,
    }));
  } catch {
    return [];
  }
}

export function Topbar({ onPick, onTravel, center, onBack }: Props) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<GeoResult[]>([]);
  const [open, setOpen] = useState(false);
  const seqRef = useRef(0);

  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    const mySeq = ++seqRef.current;
    const handle = window.setTimeout(async () => {
      const [localRes, geoRes] = await Promise.allSettled([
        api.search(q, center.lat, center.lng),
        mapboxGeocode(q, center),
      ]);
      if (mySeq !== seqRef.current) return;

      const localResults: GeoResult[] =
        localRes.status === "fulfilled"
          ? localRes.value.results.slice(0, 4).map((p) => ({
              id: p.id,
              name: p.name,
              lat: p.lat,
              lng: p.lng,
              context: "in your library",
              kind: "place" as const,
              place: p,
            }))
          : [];

      const geoResults: GeoResult[] = geoRes.status === "fulfilled" ? geoRes.value : [];

      const merged: GeoResult[] = [...localResults];
      for (const g of geoResults) {
        if (merged.length >= 8) break;
        if (
          !merged.some(
            (m) =>
              m.name.toLowerCase() === g.name.toLowerCase() &&
              Math.abs(m.lat - g.lat) < 0.01 &&
              Math.abs(m.lng - g.lng) < 0.01,
          )
        ) {
          merged.push(g);
        }
      }
      setResults(merged);
    }, 220);
    return () => window.clearTimeout(handle);
  }, [q, center.lat, center.lng]);

  const onChange = (value: string) => {
    setQ(value);
  };

  const pick = (r: GeoResult) => {
    if (r.kind === "place" && r.place) {
      onPick(r.place);
    } else {
      onTravel?.({ lat: r.lat, lng: r.lng, name: r.name });
    }
    setOpen(false);
    setQ("");
    setResults([]);
  };

  return (
    <div className="absolute top-0 left-0 right-0 z-20 p-4 flex items-center gap-3">
      <motion.button
        whileHover={{ y: -1 }}
        whileTap={{ scale: 0.98 }}
        onClick={onBack}
        className="px-3.5 py-2 rounded-full glass text-sm text-white/85 hover:bg-white/[0.08] flex items-center gap-2"
      >
        <span className="text-white/70">←</span>
        <span className="hidden sm:inline">Back</span>
      </motion.button>

      <div className="hidden sm:flex items-center gap-2 px-3 py-2 rounded-full glass">
        <span className="w-2 h-2 rounded-full bg-ember-400 animate-pulse" />
        <span className="display text-base">Lore</span>
      </div>

      <div className="relative flex-1 max-w-md">
        <input
          value={q}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && results.length > 0) {
              e.preventDefault();
              pick(results[0]);
            }
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder="Search a place near you…"
          className="w-full px-4 py-2.5 rounded-full glass text-sm placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-lore-violet/60"
        />
        {open && q.trim().length >= 2 && results.length === 0 && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            className="absolute mt-2 w-full glass-strong rounded-2xl overflow-hidden border border-white/10 px-4 py-3"
          >
            <p className="text-sm text-white/75">No matches yet.</p>
            <p className="text-[11px] text-white/45 mt-1 leading-relaxed">
              {MAPBOX_TOKEN
                ? "Try a city, neighbourhood, or famous landmark."
                : "Add VITE_MAPBOX_TOKEN to enable global search."}
            </p>
          </motion.div>
        )}
        {open && results.length > 0 && (
          <motion.ul
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            className="absolute mt-2 w-full glass-strong rounded-2xl overflow-hidden border border-white/10"
          >
            {results.map((r) => (
              <li key={r.id}>
                <button
                  onMouseDown={() => pick(r)}
                  className="w-full text-left px-4 py-2.5 hover:bg-white/[0.06] flex items-center gap-3"
                >
                  <span className="w-6 h-6 shrink-0 grid place-items-center rounded-full bg-gradient-to-br from-ember-500/30 to-lore-violet/30 text-[11px]">
                    {r.kind === "geo" ? "🌍" : "🏛"}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block truncate text-sm">{r.name}</span>
                    {r.context && (
                      <span className="block truncate text-[11px] text-white/45">
                        {r.context}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-[10px] uppercase tracking-[0.18em] text-white/40">
                    {r.kind === "geo" ? "travel" : "open"}
                  </span>
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </div>

      <span className="ml-auto hidden md:inline-flex items-center gap-2 px-3 py-2 rounded-full glass text-[11px] uppercase tracking-[0.22em] text-white/55">
        <span className="w-1.5 h-1.5 rounded-full bg-lore-cyan" />
        live
      </span>
    </div>
  );
}
