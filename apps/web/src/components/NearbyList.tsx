import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useState } from "react";

import type { Place } from "../api/client";

type Props = {
  places: Place[];
  activeId: string | null;
  center: { lat: number; lng: number };
  onSelect: (p: Place) => void;
};

const VISIBLE = 12;

export function NearbyList({ places, activeId, center, onSelect }: Props) {
  const [expanded, setExpanded] = useState(true);

  const ranked = useMemo(() => {
    const withDist = places.map((p) => ({
      place: p,
      meters: haversine(center.lat, center.lng, p.lat, p.lng),
    }));
    withDist.sort((a, b) => a.meters - b.meters);
    return withDist;
  }, [places, center.lat, center.lng]);

  return (
    <motion.aside
      initial={{ x: -32, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="absolute left-4 top-20 z-20 w-[320px] max-w-[88vw] glass-strong rounded-2xl overflow-hidden border border-white/10"
    >
      <button
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-4 py-3 flex items-center justify-between hover:bg-white/[0.04]"
      >
        <div className="flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-ember-400 animate-pulse" />
          <span className="text-[11px] uppercase tracking-[0.22em] text-white/55">Nearby</span>
          <span className="text-xs text-white/85 tabular-nums">{places.length}</span>
        </div>
        <motion.span
          animate={{ rotate: expanded ? 0 : -90 }}
          transition={{ duration: 0.2 }}
          className="text-white/45 text-xs"
        >
          ▾
        </motion.span>
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.ul
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="max-h-[60vh] overflow-y-auto custom-scroll border-t border-white/8"
          >
            {ranked.slice(0, VISIBLE).map(({ place, meters }, i) => {
              const isActive = place.id === activeId;
              return (
                <li key={place.id}>
                  <button
                    onClick={() => onSelect(place)}
                    className={`w-full px-4 py-2.5 flex items-start gap-3 text-left transition-colors ${
                      isActive ? "bg-lore-violet/15" : "hover:bg-white/[0.04]"
                    }`}
                  >
                    <span
                      className={`shrink-0 w-6 h-6 grid place-items-center rounded-full text-[10px] tabular-nums ${
                        isActive
                          ? "bg-gradient-to-br from-ember-400 to-lore-violet text-white"
                          : "bg-white/8 text-white/65"
                      }`}
                    >
                      {i + 1}
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13.5px] text-white/90 truncate">
                        {place.name}
                      </span>
                      <span className="block text-[11px] text-white/45 tabular-nums">
                        {formatDistance(meters)} away
                      </span>
                    </span>
                    <span className="shrink-0 text-white/30 text-[12px] mt-1">›</span>
                  </button>
                </li>
              );
            })}
            {ranked.length > VISIBLE && (
              <li className="px-4 py-2.5 text-[11px] text-white/40 text-center border-t border-white/5">
                + {ranked.length - VISIBLE} more on the map
              </li>
            )}
          </motion.ul>
        )}
      </AnimatePresence>
    </motion.aside>
  );
}

function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function formatDistance(meters: number): string {
  if (meters < 950) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(meters < 9500 ? 1 : 0)} km`;
}
