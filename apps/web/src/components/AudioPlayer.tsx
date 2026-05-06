import { motion, useMotionValue, useTransform } from "framer-motion";
import { useEffect, useRef, useState } from "react";

const BAR_COUNT = 56;

type Props = {
  src: string;
};

export function AudioPlayer({ src }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [bars, setBars] = useState<number[]>(() =>
    Array.from({ length: BAR_COUNT }, () => 0.25 + Math.random() * 0.7),
  );

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime = () => {
      setTime(audio.currentTime);
      if (audio.duration) setProgress(audio.currentTime / audio.duration);
    };
    const onMeta = () => setDuration(audio.duration || 0);
    const onEnd = () => setPlaying(false);
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("ended", onEnd);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("ended", onEnd);
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setBars((prev) => prev.map(() => 0.2 + Math.random() * 0.85));
    }, 130);
    return () => window.clearInterval(id);
  }, [playing]);

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      void audio.play();
      setPlaying(true);
    }
  };

  const seekTo = (frac: number) => {
    const audio = audioRef.current;
    if (!audio || !audio.duration) return;
    audio.currentTime = audio.duration * frac;
  };

  return (
    <div className="glass-strong rounded-3xl px-5 py-4 flex items-center gap-4">
      <audio ref={audioRef} src={src} preload="metadata" />
      <PlayButton playing={playing} onClick={toggle} />
      <div className="flex-1 min-w-0">
        <Waveform bars={bars} progress={progress} onSeek={seekTo} />
        <div className="mt-1 flex justify-between text-[11px] tabular-nums text-white/50">
          <span>{formatTime(time)}</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>
    </div>
  );
}

function PlayButton({ playing, onClick }: { playing: boolean; onClick: () => void }) {
  const scale = useMotionValue(1);
  const ring = useTransform(scale, [0.92, 1, 1.05], [0.6, 1, 0.9]);
  return (
    <motion.button
      onClick={onClick}
      style={{ scale }}
      whileHover={{ scale: 1.05 }}
      whileTap={{ scale: 0.92 }}
      className="relative shrink-0 w-12 h-12 rounded-full grid place-items-center bg-gradient-to-br from-ember-400 to-lore-violet shadow-glow"
      aria-label={playing ? "pause" : "play"}
    >
      <motion.span
        style={{ opacity: ring }}
        className="absolute inset-0 rounded-full"
        aria-hidden
      />
      {playing ? <PauseIcon /> : <PlayIcon />}
    </motion.button>
  );
}

function Waveform({
  bars,
  progress,
  onSeek,
}: {
  bars: number[];
  progress: number;
  onSeek: (frac: number) => void;
}) {
  return (
    <div
      className="relative h-10 cursor-pointer select-none"
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        onSeek((e.clientX - rect.left) / rect.width);
      }}
    >
      <div className="absolute inset-0 flex items-center gap-[3px]">
        {bars.map((h, i) => {
          const isPlayed = i / bars.length < progress;
          return (
            <motion.span
              key={i}
              animate={{ scaleY: h }}
              transition={{ duration: 0.16, ease: "easeOut" }}
              className={[
                "flex-1 origin-center rounded-full",
                isPlayed
                  ? "bg-gradient-to-b from-ember-400 to-lore-violet"
                  : "bg-white/15",
              ].join(" ")}
              style={{ height: "100%" }}
            />
          );
        })}
      </div>
    </div>
  );
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="white">
      <path d="M7 5.14v13.72c0 .79.87 1.27 1.54.84l10.78-6.86a1 1 0 0 0 0-1.68L8.54 4.3C7.87 3.87 7 4.35 7 5.14Z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="white">
      <rect x="6" y="5" width="4" height="14" rx="1.4" />
      <rect x="14" y="5" width="4" height="14" rx="1.4" />
    </svg>
  );
}

function formatTime(s: number) {
  if (!Number.isFinite(s)) return "0:00";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60).toString().padStart(2, "0");
  return `${m}:${sec}`;
}
