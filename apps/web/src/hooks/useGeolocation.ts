import { useEffect, useState } from "react";

export type GeoState =
  | { status: "pending" }
  | { status: "denied"; message: string }
  | { status: "unsupported" }
  | { status: "ready"; lat: number; lng: number; accuracy: number };

export function useGeolocation(): GeoState {
  const [state, setState] = useState<GeoState>({ status: "pending" });

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setState({ status: "unsupported" });
      return;
    }
    const watchId = navigator.geolocation.getCurrentPosition(
      (pos) =>
        setState({
          status: "ready",
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        }),
      (err) =>
        setState({
          status: "denied",
          message: err.message || "permission denied",
        }),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 },
    );
    return () => {
      if (typeof watchId === "number") navigator.geolocation.clearWatch(watchId);
    };
  }, []);

  return state;
}
