import { motion } from "framer-motion";

import type { IngestStatus } from "../hooks/useNearby";
import type { GeoState } from "../hooks/useGeolocation";

type Props = {
  geo: GeoState;
  ingest: IngestStatus;
  count: number;
  error: string | null;
  fallbackUsed: boolean;
};

export function StatusBanner({ geo, ingest, count, error, fallbackUsed }: Props) {
  const message = pickMessage({ geo, ingest, count, error, fallbackUsed });
  if (!message) return null;
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      className="absolute bottom-6 left-1/2 -translate-x-1/2 z-20 px-4 py-2.5 glass-strong rounded-full text-xs flex items-center gap-2"
    >
      <span className={`w-1.5 h-1.5 rounded-full ${message.dot}`} />
      <span className="text-white/85">{message.text}</span>
    </motion.div>
  );
}

type Message = { dot: string; text: string };

function pickMessage(p: Props): Message | null {
  if (p.geo.status === "pending") {
    return { dot: "bg-lore-cyan animate-pulse", text: "Asking your browser for location…" };
  }
  if (p.geo.status === "denied") {
    return {
      dot: "bg-ember-400",
      text: `Location blocked — using Rome as fallback. ${p.count} places nearby.`,
    };
  }
  if (p.geo.status === "unsupported") {
    return { dot: "bg-ember-400", text: "Geolocation unsupported — showing Rome." };
  }
  if (p.error) {
    return { dot: "bg-red-400", text: `Error: ${p.error}` };
  }
  if (p.ingest === "ingesting") {
    return {
      dot: "bg-lore-violet animate-pulse",
      text:
        "First time near here — pulling Wikipedia + embedding. Markers will appear as they land.",
    };
  }
  if (p.ingest === "ready" && p.count === 0) {
    return { dot: "bg-ember-400", text: "No notable places found within 20 km yet." };
  }
  if (p.ingest === "ready" && p.fallbackUsed) {
    return {
      dot: "bg-lore-cyan",
      text: `Showing Rome as a starter — ${p.count} places ready.`,
    };
  }
  if (p.ingest === "ready") {
    return { dot: "bg-emerald-400", text: `${p.count} places near you.` };
  }
  return null;
}
