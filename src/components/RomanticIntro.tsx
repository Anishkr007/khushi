import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

interface RomanticIntroProps {
  onComplete: () => void;
}

const TARGET_TEXT = 'Initializing something special...';

export function RomanticIntro({ onComplete }: RomanticIntroProps) {
  const [typedLength, setTypedLength] = useState(0);
  const [phase, setPhase] = useState<'typing' | 'binary' | 'fadeout'>('typing');
  const [binaryLines, setBinaryLines] = useState<string[]>([]);

  // Typewriter effect for "Initializing something special..."
  useEffect(() => {
    if (phase !== 'typing') return;
    if (typedLength < TARGET_TEXT.length) {
      const delay = 42 + Math.random() * 45;
      const timer = setTimeout(() => setTypedLength((n) => n + 1), delay);
      return () => clearTimeout(timer);
    }

    const pause = setTimeout(() => setPhase('binary'), 550);
    return () => clearTimeout(pause);
  }, [typedLength, phase]);

  // Brief subtle binary telemetry stream before revealing portrait
  useEffect(() => {
    if (phase !== 'binary') return;

    const makeBitLine = () =>
      Array.from({ length: 44 }, () => (Math.random() > 0.48 ? '1' : '0')).join('');

    setBinaryLines([makeBitLine()]);

    let count = 0;
    const interval = setInterval(() => {
      count += 1;
      setBinaryLines((prev) => [...prev.slice(-4), makeBitLine()]);
      if (count >= 10) {
        clearInterval(interval);
        setPhase('fadeout');
      }
    }, 95);

    return () => clearInterval(interval);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'fadeout') return;
    const timer = setTimeout(onComplete, 480);
    return () => clearTimeout(timer);
  }, [phase, onComplete]);

  return (
    <motion.div
      initial={{ opacity: 1 }}
      animate={{ opacity: phase === 'fadeout' ? 0 : 1 }}
      transition={{ duration: 0.45, ease: 'easeInOut' }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black px-6 select-none"
    >
      {/* Subtle CRT scanline texture */}
      <div className="pointer-events-none absolute inset-0 crt-scanlines opacity-25" />

      <div className="relative z-10 flex max-w-md flex-col items-center text-center">
        <div className="font-mono-tech flex items-center gap-1.5 text-sm tracking-wider text-zinc-200 sm:text-base">
          <span className="text-zinc-500">&gt;</span>
          <span>{TARGET_TEXT.slice(0, typedLength)}</span>
          <motion.span
            animate={{ opacity: [1, 0, 1] }}
            transition={{ duration: 0.85, repeat: Infinity, ease: 'linear' }}
            className="inline-block h-4 w-2 bg-white shadow-[0_0_10px_rgba(255,255,255,0.85)]"
          />
        </div>

        {/* Short binary pulse lines */}
        <div className="mt-6 h-24 overflow-hidden font-mono-tech text-[10px] leading-relaxed tracking-[0.2em] text-zinc-500/80 sm:text-xs">
          {binaryLines.map((line, i) => (
            <motion.div
              key={`${i}-${line.slice(0, 6)}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: i === binaryLines.length - 1 ? 0.85 : 0.35, y: 0 }}
              transition={{ duration: 0.18 }}
            >
              {line}
            </motion.div>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={onComplete}
        className="font-mono-tech absolute bottom-8 right-8 text-[11px] tracking-widest text-zinc-600 uppercase transition-colors hover:text-zinc-300"
      >
        Skip intro →
      </button>
    </motion.div>
  );
}
