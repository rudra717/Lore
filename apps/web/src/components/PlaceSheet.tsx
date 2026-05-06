import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";

import { api, type PersonaOption, type Place } from "../api/client";
import { useTour } from "../hooks/useTour";
import { AudioPlayer } from "./AudioPlayer";
import { PersonaPicker } from "./PersonaPicker";
import { Transcript } from "./Transcript";

type Props = {
  place: Place | null;
  onClose: () => void;
};

const SPRING = { type: "spring", stiffness: 380, damping: 38 } as const;

export function PlaceSheet({ place, onClose }: Props) {
  const { state, tour, error, generate, reset } = useTour();
  const [persona, setPersona] = useState<string>("");
  const [personas, setPersonas] = useState<PersonaOption[]>([]);
  const [length, setLength] = useState(60);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.personas();
        if (!cancelled) setPersonas(res.personas);
      } catch {
        if (!cancelled) setPersonas([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (personas.length === 0) return;
    const valid = personas.some((p) => p.slug === persona);
    if (!valid) setPersona(personas[0].slug);
  }, [persona, personas]);

  useEffect(() => {
    reset();
  }, [place?.id, reset]);

  return (
    <AnimatePresence>
      {place && (
        <>
          <motion.div
            key="scrim"
            className="fixed inset-0 bg-ink-950/40 backdrop-blur-[2px] z-30"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.aside
            key="sheet"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={SPRING}
            className="fixed right-0 top-0 bottom-0 w-full sm:w-[440px] z-40 flex flex-col glass-strong border-l border-white/10"
          >
            <div className="px-6 pt-6 pb-4 flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-xs uppercase tracking-[0.22em] text-white/45">
                  Place · h3 r9 {String(place.h3_r9).slice(0, 6)}…
                </p>
                <h2 className="display text-[28px] leading-tight mt-1 gradient-text">
                  {place.name}
                </h2>
                {place.summary && (
                  <p className="mt-2 text-sm text-white/65 line-clamp-3">{place.summary}</p>
                )}
              </div>
              <button
                onClick={onClose}
                className="shrink-0 w-9 h-9 rounded-full grid place-items-center bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-white/80"
                aria-label="close"
              >
                ✕
              </button>
            </div>

            <div className="px-6 py-4 border-y border-white/8">
              <PersonaPicker
                personas={personas}
                persona={persona}
                length={length}
                onPersona={setPersona}
                onLength={setLength}
              />
              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => generate(place.id, persona, "en", length)}
                disabled={state === "generating" || !persona}
                className="mt-4 w-full py-3 rounded-2xl text-sm font-semibold tracking-wide bg-gradient-to-r from-ember-500 via-ember-400 to-lore-violet text-white shadow-glow disabled:opacity-60"
              >
                {state === "generating"
                  ? "Generating tour…"
                  : tour
                    ? "Regenerate"
                    : "Generate tour"}
              </motion.button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">
              {state === "idle" && !tour && <IdleHint />}
              {state === "generating" && <Generating />}
              {state === "error" && (
                <div className="text-sm text-red-300/80">Error: {error ?? "unknown"}</div>
              )}
              {tour && (
                <div className="space-y-5">
                  {tour.audio_url && <AudioPlayer src={tour.audio_url} />}
                  <Transcript text={tour.text} sources={tour.source_refs} />
                </div>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

function IdleHint() {
  return (
    <div className="text-sm text-white/55">
      Pick a persona and length, then tap{" "}
      <span className="text-white/85">Generate tour</span>. Cached tours come back in under a
      second; cold tours stream in as the worker finishes.
    </div>
  );
}

function Generating() {
  return (
    <div className="space-y-3">
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="h-3 rounded-full bg-white/8 shimmer"
          style={{ width: `${85 - i * 12}%` }}
        />
      ))}
      <p className="pt-2 text-xs text-white/55">Claude is composing your tour…</p>
    </div>
  );
}
