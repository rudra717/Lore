import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";

import type { Place } from "./api/client";
import { Landing } from "./components/Landing";
import { MapHome } from "./components/MapHome";
import { PlaceSheet } from "./components/PlaceSheet";
import { Topbar } from "./components/Topbar";
import { useNearby } from "./hooks/useNearby";

const ROME = { lat: 41.9009, lng: 12.4833 };

type View = "landing" | "map";

export default function App() {
  const [view, setView] = useState<View>("landing");
  const [active, setActive] = useState<Place | null>(null);
  const { places, loading, error } = useNearby(ROME.lat, ROME.lng, 16);

  return (
    <div className="relative h-screen w-screen overflow-hidden">
      <AnimatePresence mode="wait">
        {view === "landing" ? (
          <motion.div
            key="landing"
            className="absolute inset-0"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 1.02 }}
            transition={{ duration: 0.5 }}
          >
            <Landing onEnter={() => setView("map")} />
          </motion.div>
        ) : (
          <motion.div
            key="map"
            className="absolute inset-0"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5 }}
          >
            <MapHome places={places} activeId={active?.id ?? null} onSelect={setActive} />
            <Topbar onPick={setActive} />
            {(loading || error) && (
              <div className="absolute bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full glass text-xs">
                {loading
                  ? `Loading places near Rome…`
                  : `API offline — ${error ?? "check the worker"}`}
              </div>
            )}
            <PlaceSheet place={active} onClose={() => setActive(null)} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
