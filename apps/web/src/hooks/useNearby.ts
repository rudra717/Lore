import { useEffect, useState } from "react";

import { api, type Place } from "../api/client";

export function useNearby(lat: number, lng: number, k = 12) {
  const [places, setPlaces] = useState<Place[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .nearby(lat, lng, k)
      .then((r) => {
        if (!cancelled) setPlaces(r.places);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lat, lng, k]);

  return { places, loading, error };
}
