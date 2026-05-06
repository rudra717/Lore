import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useState } from "react";

import type { Place } from "../api/client";

type Props = {
  places: Place[];
  activeId: string | null;
  center: { lat: number; lng: number };
  onSelect: (p: Place) => void;
  onShowAllOnMap?: () => void;
  onUseDemo?: () => void;
};

const VISIBLE = 12;
const SPOTLIGHT = 3;
type Mode = "closest" | "top";

export function NearbyList({
  places,
  activeId,
  center,
  onSelect,
  onShowAllOnMap,
  onUseDemo,
}: Props) {
  const [expanded, setExpanded] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [mode, setMode] = useState<Mode>("closest");

  const rankedByDistance = useMemo(() => {
    const withDist = places.map((place) => ({
      place,
      meters: haversine(center.lat, center.lng, place.lat, place.lng),
    }));
    withDist.sort((a, b) => a.meters - b.meters);
    return withDist;
  }, [places, center.lat, center.lng]);

  const rankedTop = useMemo(() => {
    const scored = places.map((place) => {
      const meters = haversine(center.lat, center.lng, place.lat, place.lng);
      return {
        place,
        meters,
        score: place.importance - meters / 120,
      };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored;
  }, [places, center.lat, center.lng]);

  const ranked = mode === "closest" ? rankedByDistance : rankedTop;

  return (
    <motion.aside
      initial={{ x: -32, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="absolute left-4 top-24 z-20 w-[340px] max-w-[90vw] glass-strong rounded-2xl overflow-hidden border border-white/10"
    >
      <button
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-4 py-3 flex items-center justify-between hover:bg-white/[0.04]"
      >
        <div className="flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-ember-400 animate-pulse" />
          <span className="text-[11px] uppercase tracking-[0.22em] text-white/55">For You</span>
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
            className="max-h-[65vh] overflow-y-auto custom-scroll border-t border-white/8"
          >
            {ranked.length === 0 && (
              <li className="px-4 py-4 border-b border-white/6">
                <p className="text-sm text-white/80">No places loaded yet for this area.</p>
                <p className="text-xs text-white/50 mt-1 leading-relaxed">
                  Lore may still be ingesting nearby sources. Try search, move a bit, or open a
                  demo city.
                </p>
                {onUseDemo && (
                  <button
                    onClick={onUseDemo}
                    className="mt-3 px-3 py-1.5 rounded-full text-xs bg-lore-violet/25 text-white hover:bg-lore-violet/35"
                  >
                    Open demo recommendations
                  </button>
                )}
              </li>
            )}
            {ranked.length > 0 && (
              <li className="px-4 pt-3 pb-2 border-b border-white/6">
                <div className="flex items-center gap-2 mb-2">
                  <button
                    onClick={() => setMode("closest")}
                    className={`px-2.5 py-1 rounded-full text-[11px] transition-colors ${
                      mode === "closest"
                        ? "bg-lore-violet/25 text-white"
                        : "bg-white/7 text-white/65 hover:bg-white/12"
                    }`}
                  >
                    Closest
                  </button>
                  <button
                    onClick={() => setMode("top")}
                    className={`px-2.5 py-1 rounded-full text-[11px] transition-colors ${
                      mode === "top"
                        ? "bg-ember-500/25 text-white"
                        : "bg-white/7 text-white/65 hover:bg-white/12"
                    }`}
                  >
                    Top picks
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  {ranked.slice(0, SPOTLIGHT).map(({ place, meters }, i) => (
                    <button
                      key={`spot-${place.id}`}
                      onClick={() => onSelect(place)}
                      className="w-full text-left px-3 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/8 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] text-white/90 truncate">{place.name}</span>
                        <span className="text-[10.5px] text-white/45 tabular-nums">
                          {formatDistance(meters)}
                        </span>
                      </div>
                      <p className="text-[10.5px] text-white/45 mt-0.5">
                        {mode === "closest"
                          ? i === 0
                            ? "Closest right now"
                            : "Quick stop nearby"
                          : `High-interest pick · score ${place.importance}`}
                      </p>
                    </button>
                  ))}
                </div>
              </li>
            )}

            {ranked.slice(0, showAll ? ranked.length : VISIBLE).map(({ place, meters }, i) => {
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
                      <span className="block text-[13.5px] text-white/90 truncate">{place.name}</span>
                      <span className="block text-[11px] text-white/45 tabular-nums">
                        {formatDistance(meters)} away · relevance {place.importance}
                      </span>
                    </span>
                    <span className="shrink-0 text-white/30 text-[12px] mt-1">›</span>
                  </button>
                </li>
              );
            })}
            {ranked.length > VISIBLE && (
              <li className="px-4 py-2.5 text-center border-t border-white/5">
                <button
                  onClick={() => {
                    setShowAll((v) => !v);
                    onShowAllOnMap?.();
                  }}
                  className="text-[11px] text-white/65 hover:text-white/95 underline decoration-white/25 underline-offset-2"
                >
                  {showAll
                    ? "Show fewer"
                    : `Show ${ranked.length - VISIBLE} more · fit on map`}
                </button>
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
