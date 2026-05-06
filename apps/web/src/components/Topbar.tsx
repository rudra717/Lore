import { motion } from "framer-motion";
import { useState } from "react";

import { api, type Place } from "../api/client";

type Props = {
  onPick: (p: Place) => void;
  center: { lat: number; lng: number };
  onBack: () => void;
};

export function Topbar({ onPick, center, onBack }: Props) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);

  const onChange = async (value: string) => {
    setQ(value);
    if (value.length < 2) {
      setResults([]);
      return;
    }
    try {
      const r = await api.search(value, center.lat, center.lng);
      setResults(r.results.slice(0, 6));
    } catch {
      setResults([]);
    }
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
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder="Search a place near you…"
          className="w-full px-4 py-2.5 rounded-full glass text-sm placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-lore-violet/60"
        />
        {open && results.length > 0 && (
          <motion.ul
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            className="absolute mt-2 w-full glass-strong rounded-2xl overflow-hidden border border-white/10"
          >
            {results.map((p) => (
              <li key={p.id}>
                <button
                  onMouseDown={() => {
                    onPick(p);
                    setOpen(false);
                    setQ("");
                  }}
                  className="w-full text-left px-4 py-2.5 hover:bg-white/[0.06] flex items-center gap-3"
                >
                  <span className="w-6 h-6 grid place-items-center rounded-full bg-gradient-to-br from-ember-500/30 to-lore-violet/30 text-[10px]">
                    🏛
                  </span>
                  <span className="flex-1 truncate">{p.name}</span>
                  <span className="text-[11px] text-white/40 tabular-nums">{p.importance}</span>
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
