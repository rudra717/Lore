import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useState } from "react";

import type { Place } from "./api/client";
import { DocsPage } from "./components/DocsPage";
import { Landing } from "./components/Landing";
import { MapHome } from "./components/MapHome";
import { NearbyList } from "./components/NearbyList";
import { PlaceSheet } from "./components/PlaceSheet";
import { SearchHereButton } from "./components/SearchHereButton";
import { StatusBanner } from "./components/StatusBanner";
import { Topbar } from "./components/Topbar";
import { useGeolocation } from "./hooks/useGeolocation";
import { useNearby } from "./hooks/useNearby";

const ROME = { lat: 41.9009, lng: 12.4833 };

type View = "landing" | "map" | "docs";

export default function App() {
  const [view, setView] = useState<View>("landing");
  const [active, setActive] = useState<Place | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [focusCenter, setFocusCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [fitToPlacesSignal, setFitToPlacesSignal] = useState(0);
  const [pendingArea, setPendingArea] = useState<{ lat: number; lng: number; meters: number } | null>(null);
  const geo = useGeolocation();

  const { center, fallbackUsed } = useMemo(() => {
    if (focusCenter) {
      return { center: focusCenter, fallbackUsed: false };
    }
    if (demoMode) {
      return { center: ROME, fallbackUsed: true };
    }
    if (geo.status === "ready") {
      return { center: { lat: geo.lat, lng: geo.lng }, fallbackUsed: false };
    }
    if (geo.status === "denied" || geo.status === "unsupported") {
      return { center: ROME, fallbackUsed: true };
    }
    return { center: ROME, fallbackUsed: false };
  }, [geo, demoMode, focusCenter]);

  const ready = geo.status === "ready" || fallbackUsed;
  const { places, loading, error, ingestStatus } = useNearby(
    ready ? center.lat : null,
    ready ? center.lng : null,
    18,
  );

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
            <Landing onEnter={() => setView("map")} onDocs={() => setView("docs")} />
          </motion.div>
        ) : view === "docs" ? (
          <motion.div
            key="docs"
            className="absolute inset-0"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.35 }}
          >
            <DocsPage onBack={() => setView("landing")} />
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
            <MapHome
              places={places}
              activeId={active?.id ?? null}
              center={center}
              onSelect={setActive}
              onCameraDrift={setPendingArea}
              fitToPlacesSignal={fitToPlacesSignal}
            />
            <SearchHereButton
              visible={pendingArea !== null}
              meters={pendingArea?.meters}
              onClick={() => {
                if (!pendingArea) return;
                setActive(null);
                setDemoMode(false);
                setFocusCenter({ lat: pendingArea.lat, lng: pendingArea.lng });
                setPendingArea(null);
              }}
            />
            <Topbar
              onPick={(place) => {
                setActive(place);
                setFocusCenter({ lat: place.lat, lng: place.lng });
              }}
              onTravel={(target) => {
                setActive(null);
                setFocusCenter({ lat: target.lat, lng: target.lng });
              }}
              center={center}
              onBack={() => {
                setActive(null);
                setDemoMode(false);
                setFocusCenter(null);
                setView("landing");
              }}
            />
            <NearbyList
              places={places}
              activeId={active?.id ?? null}
              center={center}
              onSelect={setActive}
              onShowAllOnMap={() => setFitToPlacesSignal((v) => v + 1)}
              onUseDemo={() => {
                setActive(null);
                setDemoMode(true);
                setFocusCenter(null);
              }}
            />
            <StatusBanner
              geo={geo}
              ingest={ingestStatus}
              count={places.length}
              error={loading ? null : error}
              fallbackUsed={fallbackUsed}
            />
            <PlaceSheet place={active} onClose={() => setActive(null)} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
