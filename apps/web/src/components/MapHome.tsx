import mapboxgl from "mapbox-gl";
import { useEffect, useRef } from "react";

import type { Place } from "../api/client";

mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_TOKEN ?? "";

type Props = {
  places: Place[];
  activeId: string | null;
  center: { lat: number; lng: number };
  onSelect: (place: Place) => void;
};

export function MapHome({ places, activeId, center, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markersRef = useRef<Record<string, mapboxgl.Marker>>({});

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: "mapbox://styles/mapbox/dark-v11",
      center: [center.lng, center.lat],
      zoom: 14,
      pitch: 55,
      bearing: -18,
      antialias: true,
    });
    map.on("load", () => {
      map.setFog({
        color: "rgb(10,12,20)",
        "high-color": "rgb(20,8,40)",
        "horizon-blend": 0.05,
        "space-color": "rgb(5,6,10)",
        "star-intensity": 0.6,
      });
      const layers = map.getStyle().layers ?? [];
      const labelLayerId = layers.find(
        (l) => l.type === "symbol" && l.layout?.["text-field"],
      )?.id;
      if (!map.getLayer("3d-buildings")) {
        map.addLayer(
          {
            id: "3d-buildings",
            source: "composite",
            "source-layer": "building",
            filter: ["==", "extrude", "true"],
            type: "fill-extrusion",
            minzoom: 13,
            paint: {
              "fill-extrusion-color": "#1a1e2a",
              "fill-extrusion-height": ["get", "height"],
              "fill-extrusion-base": ["get", "min_height"],
              "fill-extrusion-opacity": 0.85,
            },
          },
          labelLayerId,
        );
      }
    });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // intentionally only on mount — recentering happens via the effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({ center: [center.lng, center.lat], zoom: 14, duration: 900 });
  }, [center.lat, center.lng]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const seen = new Set<string>();
    for (const place of places) {
      seen.add(place.id);
      let marker = markersRef.current[place.id];
      if (!marker) {
        const el = document.createElement("button");
        el.className = "lore-marker";
        el.innerHTML = `
          <span class="lore-marker__halo"></span>
          <span class="lore-marker__dot"></span>
          <span class="lore-marker__label">${escapeHtml(place.name)}</span>
        `;
        el.addEventListener("click", () => onSelect(place));
        marker = new mapboxgl.Marker({ element: el, anchor: "center" })
          .setLngLat([place.lng, place.lat])
          .addTo(map);
        markersRef.current[place.id] = marker;
      }
      const el = marker.getElement();
      el.classList.toggle("is-active", place.id === activeId);
    }
    for (const id of Object.keys(markersRef.current)) {
      if (!seen.has(id)) {
        markersRef.current[id].remove();
        delete markersRef.current[id];
      }
    }
  }, [places, activeId, onSelect]);

  return (
    <>
      <div ref={containerRef} className="absolute inset-0" />
      <style>{markerCss}</style>
    </>
  );
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c,
  );
}

const markerCss = `
.lore-marker {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  background: transparent;
  border: 0;
  padding: 0;
  cursor: pointer;
  pointer-events: auto;
  font-family: inherit;
}
.lore-marker__halo {
  position: absolute;
  inset: -8px;
  border-radius: 9999px;
  background: radial-gradient(circle, rgba(255,179,122,0.45) 0%, rgba(124,92,255,0.0) 70%);
  opacity: 0.6;
  filter: blur(4px);
  transition: opacity 250ms ease, transform 250ms ease;
}
.lore-marker__dot {
  width: 12px;
  height: 12px;
  border-radius: 9999px;
  background: linear-gradient(135deg, #ffb37a 0%, #7c5cff 100%);
  box-shadow: 0 0 0 2px rgba(255,255,255,0.9), 0 8px 24px rgba(124,92,255,0.45);
  transition: transform 200ms cubic-bezier(.2,.8,.2,1);
}
.lore-marker__label {
  display: none;
  background: rgba(10, 12, 20, 0.78);
  border: 1px solid rgba(255,255,255,0.12);
  backdrop-filter: blur(10px);
  color: white;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.01em;
  padding: 4px 8px;
  border-radius: 9999px;
  white-space: nowrap;
}
.lore-marker:hover .lore-marker__label,
.lore-marker.is-active .lore-marker__label {
  display: inline-block;
}
.lore-marker:hover .lore-marker__dot,
.lore-marker.is-active .lore-marker__dot {
  transform: scale(1.35);
}
.lore-marker.is-active .lore-marker__halo {
  opacity: 1;
  transform: scale(1.4);
}
`;
