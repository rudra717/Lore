import { motion } from "framer-motion";
import { useMemo, useState } from "react";

import type { SourceRef } from "../api/client";

type Props = {
  text: string;
  sources: SourceRef[];
};

const CITE = /\[(\d+)\]/g;

export function Transcript({ text, sources }: Props) {
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  const sourceMap = useMemo(() => {
    const m = new Map<number, SourceRef>();
    for (const s of sources) m.set(s.idx, s);
    return m;
  }, [sources]);

  const parts = useMemo(() => splitWithCitations(text), [text]);
  const active = openIdx !== null ? sourceMap.get(openIdx) : null;

  return (
    <div className="space-y-4">
      <p className="leading-relaxed text-white/85 text-[15px]">
        {parts.map((part, i) =>
          part.kind === "text" ? (
            <motion.span
              key={i}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.01, duration: 0.25 }}
            >
              {part.value}
            </motion.span>
          ) : (
            <button
              key={i}
              onClick={() => setOpenIdx(part.idx)}
              className="ml-0.5 mr-0.5 inline-flex items-center justify-center align-baseline px-1.5 py-0.5 text-[11px] font-medium rounded-md bg-lore-violet/25 text-lore-cyan hover:bg-lore-violet/40 transition-colors"
            >
              {part.idx}
            </button>
          ),
        )}
      </p>

      {sources.length > 0 && (
        <div className="pt-2 border-t border-white/8">
          <p className="text-xs uppercase tracking-[0.18em] text-white/45 mb-2">
            Sources ({sources.length})
          </p>
          <ul className="space-y-1.5">
            {sources.map((s) => (
              <li key={s.idx}>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noreferrer"
                  className="group flex items-baseline gap-2 text-[13px] hover:text-white"
                  onMouseEnter={() => setOpenIdx(s.idx)}
                  onMouseLeave={() => setOpenIdx(null)}
                >
                  <span className="shrink-0 w-5 h-5 grid place-items-center text-[10px] rounded-md bg-white/8 text-white/70 group-hover:bg-lore-violet/30 group-hover:text-white">
                    {s.idx}
                  </span>
                  <span className="text-white/75 truncate">{s.title}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {active && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="text-[12px] text-white/60"
        >
          ↗ {active.url}
        </motion.div>
      )}
    </div>
  );
}

type Part = { kind: "text"; value: string } | { kind: "cite"; idx: number };

function splitWithCitations(text: string): Part[] {
  const parts: Part[] = [];
  let last = 0;
  for (const m of text.matchAll(CITE)) {
    const start = m.index ?? 0;
    if (start > last) parts.push({ kind: "text", value: text.slice(last, start) });
    parts.push({ kind: "cite", idx: Number(m[1]) });
    last = start + m[0].length;
  }
  if (last < text.length) parts.push({ kind: "text", value: text.slice(last) });
  return parts;
}
