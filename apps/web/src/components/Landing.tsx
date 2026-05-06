import { motion } from "framer-motion";

import { HeroScene } from "../scenes/HeroScene";

type Props = {
  onEnter: () => void;
};

export function Landing({ onEnter }: Props) {
  return (
    <div className="relative h-full w-full overflow-hidden">
      <div className="absolute inset-0">
        <HeroScene />
      </div>
      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-ink-950/30 to-ink-950" />

      <div className="relative h-full w-full grid place-items-center px-6">
        <motion.div
          initial="hidden"
          animate="show"
          variants={{
            hidden: {},
            show: { transition: { staggerChildren: 0.08 } },
          }}
          className="text-center max-w-2xl"
        >
          <Item>
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full glass text-xs uppercase tracking-[0.22em] text-white/70">
              <span className="w-1.5 h-1.5 rounded-full bg-ember-400 animate-pulse" />
              Lore · v0 · Anywhere on Earth
            </span>
          </Item>
          <Item>
            <h1 className="display mt-5 text-5xl sm:text-7xl leading-[0.95]">
              Turn the map <br />
              into a <span className="gradient-text">storybook.</span>
            </h1>
          </Item>
          <Item>
            <p className="mt-5 text-white/65 text-base sm:text-lg max-w-xl mx-auto">
              Walk anywhere on Earth. An AI guide narrates the place around you — grounded in
              Wikipedia, voiced by a persona you pick, cited line by line.
            </p>
          </Item>
          <Item>
            <div className="mt-8 flex items-center justify-center gap-3">
              <motion.button
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.97 }}
                onClick={onEnter}
                className="px-6 py-3 rounded-full bg-white text-ink-950 font-semibold shadow-glow"
              >
                Open the map →
              </motion.button>
              <a
                href="https://github.com/"
                target="_blank"
                rel="noreferrer"
                className="px-5 py-3 rounded-full glass text-sm text-white/80 hover:bg-white/[0.07]"
              >
                Read the docs
              </a>
            </div>
          </Item>
          <Item>
            <div className="mt-12 flex items-center justify-center gap-6 text-[11px] uppercase tracking-[0.22em] text-white/40">
              <span>FastAPI · Celery</span>
              <span className="w-1 h-1 rounded-full bg-white/20" />
              <span>Postgres · pgvector · H3</span>
              <span className="w-1 h-1 rounded-full bg-white/20" />
              <span>Claude · ElevenLabs</span>
            </div>
          </Item>
        </motion.div>
      </div>
    </div>
  );
}

function Item({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 16, filter: "blur(8px)" },
        show: { opacity: 1, y: 0, filter: "blur(0px)" },
      }}
      transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}
