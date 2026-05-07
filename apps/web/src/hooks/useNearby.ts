import { useEffect, useRef, useState } from "react";

import { api, type Place } from "../api/client";

export type IngestStatus = "idle" | "ingesting" | "ready" | "error";

const POLL_MS = 3500;
const MAX_POLLS = 40;
const INGEST_RADIUS_M = 12000;

export function useNearby(lat: number | null, lng: number | null, k = 12) {
  const [places, setPlaces] = useState<Place[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ingestStatus, setIngestStatus] = useState<IngestStatus>("idle");
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    if (lat === null || lng === null) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    const stopPolling = () => {
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };

    const refresh = async () => {
      const r = await api.nearby(lat, lng, k);
      if (cancelled) return r.places;
      setPlaces(r.places);
      return r.places;
    };

    (async () => {
      try {
        const initial = await refresh();
        if (initial.length > 0) {
          setIngestStatus("ready");
          setLoading(false);
          return;
        }
        const ingest = await api.ingest(lat, lng, INGEST_RADIUS_M);
        if (cancelled) return;
        if (ingest.status === "ready") {
          await refresh();
          setIngestStatus("ready");
          setLoading(false);
          return;
        }
        setIngestStatus("ingesting");
        let polls = 0;
        pollRef.current = window.setInterval(async () => {
          polls += 1;
          try {
            const next = await refresh();
            if (next.length > 0) {
              stopPolling();
              setIngestStatus("ready");
              setLoading(false);
            } else if (polls >= MAX_POLLS) {
              stopPolling();
              setIngestStatus("error");
              setError("ingestion timed out — try a nearby city or demo mode");
              setLoading(false);
            }
          } catch (e) {
            stopPolling();
            setIngestStatus("error");
            setError((e as Error).message);
            setLoading(false);
          }
        }, POLL_MS);
      } catch (e) {
        if (cancelled) return;
        setError((e as Error).message);
        setIngestStatus("error");
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [lat, lng, k]);

  return { places, loading, error, ingestStatus };
}
