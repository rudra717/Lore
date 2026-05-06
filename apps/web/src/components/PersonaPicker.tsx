import { motion } from "framer-motion";

export type Persona = {
  slug: string;
  name: string;
  blurb: string;
  emoji: string;
};

export const PERSONAS: Persona[] = [
  { slug: "historian", name: "Historian", blurb: "Dates, dynasties, decisions.", emoji: "🏛️" },
  { slug: "local", name: "Local", blurb: "The neighbour who knows where to eat.", emoji: "🍷" },
  { slug: "storyteller", name: "Storyteller", blurb: "Cinematic, slightly dramatic.", emoji: "🎭" },
  { slug: "skeptic", name: "Skeptic", blurb: "Cuts through the legend.", emoji: "🧐" },
  { slug: "kid_friendly", name: "For Kids", blurb: "Big feelings, no big words.", emoji: "🧸" },
];

export const LENGTHS = [
  { value: 30, label: "30s" },
  { value: 60, label: "1m" },
  { value: 90, label: "1m 30s" },
  { value: 180, label: "3m" },
];

type Props = {
  persona: string;
  length: number;
  onPersona: (slug: string) => void;
  onLength: (n: number) => void;
};

export function PersonaPicker({ persona, length, onPersona, onLength }: Props) {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs uppercase tracking-[0.18em] text-white/45 mb-3">Persona</p>
        <div className="grid grid-cols-2 gap-2">
          {PERSONAS.map((p) => {
            const active = p.slug === persona;
            return (
              <motion.button
                key={p.slug}
                onClick={() => onPersona(p.slug)}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.97 }}
                className={[
                  "relative text-left px-3 py-3 rounded-2xl border transition-colors",
                  active
                    ? "bg-white/[0.08] border-white/25 shadow-glow"
                    : "bg-white/[0.02] border-white/8 hover:bg-white/[0.05] hover:border-white/15",
                ].join(" ")}
              >
                <div className="flex items-center gap-2">
                  <span className="text-lg">{p.emoji}</span>
                  <span className="font-medium text-sm">{p.name}</span>
                </div>
                <p className="mt-1 text-[11px] leading-snug text-white/55">{p.blurb}</p>
                {active && (
                  <motion.span
                    layoutId="persona-glow"
                    className="absolute inset-0 rounded-2xl pointer-events-none"
                    style={{
                      boxShadow: "inset 0 0 0 1px rgba(255,179,122,0.45)",
                    }}
                  />
                )}
              </motion.button>
            );
          })}
        </div>
      </div>
      <div>
        <p className="text-xs uppercase tracking-[0.18em] text-white/45 mb-3">Length</p>
        <div className="flex gap-2">
          {LENGTHS.map((l) => {
            const active = l.value === length;
            return (
              <motion.button
                key={l.value}
                onClick={() => onLength(l.value)}
                whileTap={{ scale: 0.96 }}
                className={[
                  "px-3 py-2 rounded-xl text-sm font-medium border transition-colors",
                  active
                    ? "bg-gradient-to-br from-ember-500 to-lore-violet text-white border-transparent"
                    : "bg-white/[0.03] border-white/10 text-white/75 hover:bg-white/[0.07]",
                ].join(" ")}
              >
                {l.label}
              </motion.button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
