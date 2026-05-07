import { AnimatePresence, motion } from "framer-motion";

type Props = {
  visible: boolean;
  onClick: () => void;
  meters?: number;
};

function formatDistance(meters: number): string {
  if (meters < 950) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(meters < 9500 ? 1 : 0)} km`;
}

export function SearchHereButton({ visible, onClick, meters }: Props) {
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="search-here"
          initial={{ opacity: 0, y: -8, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.96 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="absolute top-[5.25rem] left-1/2 -translate-x-1/2 z-30"
        >
          <button
            onClick={onClick}
            className="px-4 py-2 rounded-full glass-strong border border-white/12 text-[13px] text-white/90 hover:bg-white/[0.08] flex items-center gap-2 shadow-glow"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-ember-400 animate-pulse" />
            <span className="font-medium">Search this area</span>
            {meters !== undefined && (
              <span className="text-[11px] text-white/50 tabular-nums">
                · {formatDistance(meters)} away
              </span>
            )}
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
