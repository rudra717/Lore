import { useCallback, useRef, useState } from "react";

import { api, type Tour } from "../api/client";

export type TourState = "idle" | "generating" | "ready" | "error";

const POLL_INTERVAL_MS = 4000;
const MAX_POLLS = 30;

export function useTour() {
  const [state, setState] = useState<TourState>("idle");
  const [tour, setTour] = useState<Tour | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const generate = useCallback(
    async (placeId: string, persona: string, language: string, length: number) => {
      stopPolling();
      setError(null);
      setTour(null);
      setState("generating");

      try {
        const first = await api.generate(placeId, persona, language, length);
        if (first.status === "failed") {
          setState("error");
          setError(first.error ?? "tour generation failed");
          return;
        }
        if (first.status === "cached" && first.tour) {
          setTour(first.tour);
          setState("ready");
          return;
        }
        let polls = 0;
        pollRef.current = window.setInterval(async () => {
          polls += 1;
          try {
            const r = await api.generate(placeId, persona, language, length);
            if (r.status === "failed") {
              stopPolling();
              setState("error");
              setError(r.error ?? "tour generation failed");
              return;
            }
            if (r.status === "cached" && r.tour) {
              stopPolling();
              setTour(r.tour);
              setState("ready");
            } else if (polls >= MAX_POLLS) {
              stopPolling();
              setState("error");
              setError("timed out waiting for tour (worker may be offline)");
            }
          } catch (e) {
            stopPolling();
            setState("error");
            setError((e as Error).message);
          }
        }, POLL_INTERVAL_MS);
      } catch (e) {
        setState("error");
        setError((e as Error).message);
      }
    },
    [],
  );

  const reset = useCallback(() => {
    stopPolling();
    setTour(null);
    setError(null);
    setState("idle");
  }, []);

  return { state, tour, error, generate, reset };
}
