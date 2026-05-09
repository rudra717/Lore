import mapboxgl from "mapbox-gl";
import { useEffect, useRef } from "react";

import type { Place } from "../api/client";

mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_TOKEN ?? "";

type Props = {
  places: Place[];
  activeId: string | null;
  center: { lat: number; lng: number };
  onSelect: (place: Place) => void;
  onCameraDrift?: (target: { lat: number; lng: number; meters: number } | null) => void;
  fitToPlacesSignal?: number;
};

const PAN_REFRESH_THRESHOLD_M = 800;

function metersBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function MapHome({
  places,
  activeId,
  center,
  onSelect,
  onCameraDrift,
  fitToPlacesSignal = 0,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markersRef = useRef<Record<string, mapboxgl.Marker>>({});
  const dataCenterRef = useRef<{ lat: number; lng: number }>(center);
  const onCameraDriftRef = useRef(onCameraDrift);
  onCameraDriftRef.current = onCameraDrift;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: "mapbox://styles/mapbox/navigation-night-v1",
      center: [center.lng, center.lat],
      zoom: 14.4,
      pitch: 60,
      bearing: -22,
      antialias: false,
    });
    map.on("load", () => {
      map.setFog({
        color: "rgb(10,16,34)",
        "high-color": "rgb(70,45,130)",
        "horizon-blend": 0.12,
        "space-color": "rgb(7,8,16)",
        "star-intensity": 0.22,
      });
      map.setLight({
        anchor: "viewport",
        color: "#8fd2ff",
        intensity: 0.42,
        position: [1.25, 210, 38],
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
              "fill-extrusion-color": [
                "interpolate",
                ["linear"],
                ["coalesce", ["get", "height"], 0],
                0,
                "#1a2140",
                70,
                "#5845b8",
                180,
                "#ff9f70",
              ],
              "fill-extrusion-height": ["get", "height"],
              "fill-extrusion-base": ["get", "min_height"],
              "fill-extrusion-opacity": 0.9,
            },
          },
          labelLayerId,
        );
      }
    });
    mapRef.current = map;

    const handleMoveEnd = (event: { originalEvent?: unknown }) => {
      if (!event.originalEvent) return; // ignore programmatic flyTo / fitBounds
      const c = map.getCenter();
      const next = { lat: c.lat, lng: c.lng };
      const meters = metersBetween(next, dataCenterRef.current);
      if (meters < PAN_REFRESH_THRESHOLD_M) {
        onCameraDriftRef.current?.(null);
        return;
      }
      onCameraDriftRef.current?.({ lat: next.lat, lng: next.lng, meters });
    };
    map.on("moveend", handleMoveEnd);

    return () => {
      map.off("moveend", handleMoveEnd);
      map.remove();
      mapRef.current = null;
    };
    // intentionally only on mount — recentering happens via the effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    dataCenterRef.current = center;
    onCameraDriftRef.current?.(null);
    const current = map.getCenter();
    if (metersBetween({ lat: current.lat, lng: current.lng }, center) < 50) return;
    map.flyTo({ center: [center.lng, center.lat], zoom: 14.4, duration: 900 });
  }, [center.lat, center.lng]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitToPlacesSignal === 0 || places.length < 2) return;
    const bounds = new mapboxgl.LngLatBounds();
    for (const p of places) bounds.extend([p.lng, p.lat]);
    map.fitBounds(bounds, { padding: 110, duration: 900, maxZoom: 15 });
  }, [fitToPlacesSignal, places]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const seen = new Set<string>();
    for (const place of places) {
      if (!Number.isFinite(place.lat) || !Number.isFinite(place.lng)) continue;
      seen.add(place.id);
      let marker = markersRef.current[place.id];
      if (!marker) {
        const el = document.createElement("button");
        el.className = "lore-marker";
        el.innerHTML = `
          <span class="lore-marker__halo"></span>
          <span class="lore-marker__pulse"></span>
          <span class="lore-marker__dot"></span>
          <span class="lore-marker__label">${escapeHtml(place.name)}</span>
        `;
        marker = new mapboxgl.Marker({ element: el, anchor: "center" })
          .setLngLat([place.lng, place.lat])
          .addTo(map);
        markersRef.current[place.id] = marker;
      } else {
        marker.setLngLat([place.lng, place.lat]);
      }
      const el = marker.getElement();
      const label = el.querySelector(".lore-marker__label");
      if (label) label.textContent = place.name;
      el.onclick = () => onSelect(place);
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
      <div className="lore-map-ambient" />
      <div className="lore-map-ambient lore-map-ambient--alt" />
      <div className="lore-map-vignette" />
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
  inset: -10px;
  border-radius: 9999px;
  background: radial-gradient(circle, rgba(255,164,113,0.7) 0%, rgba(124,92,255,0) 70%);
  opacity: 0.8;
  filter: blur(5px);
  transition: opacity 250ms ease, transform 250ms ease;
}
.lore-marker__pulse {
  position: absolute;
  width: 14px;
  height: 14px;
  border-radius: 9999px;
  border: 1px solid rgba(121, 236, 255, 0.65);
  transform-origin: center;
  animation: none;
  opacity: 0;
}
.lore-marker__dot {
  width: 14px;
  height: 14px;
  border-radius: 9999px;
  background: linear-gradient(135deg, #ff9f70 0%, #7f67ff 56%, #6cefff 100%);
  box-shadow: 0 0 0 2px rgba(255,255,255,0.88), 0 10px 28px rgba(111,95,255,0.6);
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
  transform: scale(1.4);
}
.lore-marker.is-active .lore-marker__halo {
  opacity: 1;
  transform: scale(1.5);
}
.lore-marker.is-active .lore-marker__pulse {
  animation: loreMarkerPulse 1.8s ease-out infinite;
  opacity: 1;
}

.lore-map-ambient {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(55% 42% at 20% 15%, rgba(94, 208, 255, 0.15), transparent 72%),
    radial-gradient(45% 42% at 80% 25%, rgba(176, 95, 255, 0.16), transparent 74%),
    radial-gradient(55% 50% at 50% 110%, rgba(255, 144, 102, 0.14), transparent 76%);
  mix-blend-mode: screen;
}
.lore-map-ambient--alt {
  opacity: 0.35;
  filter: blur(22px);
}
.lore-map-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(circle at 50% 50%, transparent 42%, rgba(3, 5, 10, 0.55) 100%);
}

@keyframes loreMarkerPulse {
  0% { transform: scale(0.9); opacity: 0.9; }
  70% { transform: scale(2.2); opacity: 0; }
  100% { transform: scale(2.2); opacity: 0; }
}
`;
