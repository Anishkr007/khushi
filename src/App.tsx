import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Minimize2, Play, Sparkles } from 'lucide-react';
import type {
  CharacterMode,
  PortraitGrid,
  PortraitSettings,
  RevealEffect,
} from './types/portrait';
import {
  buildPortraitGrid,
  exportPortraitPng,
  loadImageElement,
} from './lib/binaryEngine';
import { RomanticIntro } from './components/RomanticIntro';
import { BinaryPortraitCanvas } from './components/BinaryPortraitCanvas';
import { RomanticMessage } from './components/RomanticMessage';
import { ControlDock } from './components/ControlDock';

const DEFAULT_IMAGE_URL = '/default-portrait.jpg';

const INITIAL_SETTINGS: PortraitSettings = {
  density: 95,
  brightness: 0,
  contrast: 1.18,
  mode: 'drone',
  theme: 'color',
  revealEffect: 'swarm',
  animationSpeed: 1,
  crtEffects: true,
  flickerIntensity: 0.7,
};

export function App() {
  const [showIntro, setShowIntro] = useState(true);
  const [settings, setSettings] = useState<PortraitSettings>(INITIAL_SETTINGS);
  const [loadedImage, setLoadedImage] = useState<HTMLImageElement | null>(null);
  const [isCustomImage, setIsCustomImage] = useState(false);
  const [revealKey, setRevealKey] = useState(1);
  const [revealComplete, setRevealComplete] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [romanticMsg, setRomanticMsg] = useState(
    'In a universe of endless noise, every signal still traces back to you.'
  );
  const [romanticSub, setRomanticSub] = useState('01 // AERIAL SWARM MEMORY');
  const [uploadError, setUploadError] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const loadFromUrl = useCallback(async (url: string, custom: boolean) => {
    try {
      setUploadError(null);
      const img = await loadImageElement(url);
      setLoadedImage(img);
      setIsCustomImage(custom);
      setRevealComplete(false);
      setRevealKey((k) => k + 1);
    } catch {
      setUploadError('Could not load the selected image.');
    }
  }, []);

  useEffect(() => {
    loadFromUrl(DEFAULT_IMAGE_URL, false);
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
    };
  }, [loadFromUrl]);

  const handleUploadFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith('image/')) {
        setUploadError('Please choose a valid image file (JPG, PNG, WebP).');
        return;
      }
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
      const nextUrl = URL.createObjectURL(file);
      objectUrlRef.current = nextUrl;
      loadFromUrl(nextUrl, true);
    },
    [loadFromUrl]
  );

  const handleResetSample = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    loadFromUrl(DEFAULT_IMAGE_URL, false);
  }, [loadFromUrl]);

  const grid: PortraitGrid | null = useMemo(() => {
    if (!loadedImage) return null;
    return buildPortraitGrid(loadedImage, {
      density: settings.density,
      brightness: settings.brightness,
      contrast: settings.contrast,
      mode: settings.mode,
    });
  }, [
    loadedImage,
    settings.density,
    settings.brightness,
    settings.contrast,
    settings.mode,
  ]);

  const handleUpdateSettings = useCallback((patch: Partial<PortraitSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSelectMode = useCallback((mode: CharacterMode) => {
    setSettings((prev) => {
      let nextDensity = prev.density;
      if (mode === 'drone' && prev.density > 130) {
        nextDensity = 95;
      } else if (mode !== 'drone' && prev.density < 115) {
        nextDensity = 150;
      }
      return { ...prev, mode, density: nextDensity };
    });
  }, []);

  const handleReplayReveal = useCallback(() => {
    setRevealComplete(false);
    setRevealKey((k) => k + 1);
  }, []);

  const handleSelectRevealEffect = useCallback((effect: RevealEffect) => {
    setSettings((prev) => ({ ...prev, revealEffect: effect }));
    setRevealComplete(false);
    setRevealKey((k) => k + 1);
  }, []);

  const handleReplayIntro = useCallback(() => {
    setRevealComplete(false);
    setShowIntro(true);
    setRevealKey((k) => k + 1);
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      try {
        if (stageRef.current && stageRef.current.requestFullscreen) {
          await stageRef.current.requestFullscreen();
        }
      } catch {
        // Viewport overlay fallback handles fullscreen cleanly
      }
    } else {
      setIsFullscreen(false);
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // Ignore
        }
      }
    }
  }, [isFullscreen]);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  const handleDownloadPng = useCallback(() => {
    if (!grid) return;
    exportPortraitPng(grid, settings, revealComplete ? romanticMsg : undefined);
  }, [grid, settings, revealComplete, romanticMsg]);

  return (
    <div className="relative min-h-screen bg-black text-zinc-100">
      <AnimatePresence>
        {showIntro && (
          <RomanticIntro
            onComplete={() => {
              setShowIntro(false);
              setRevealComplete(false);
              setRevealKey((k) => k + 1);
            }}
          />
        )}
      </AnimatePresence>

      {!isFullscreen && (
        <header className="mx-auto flex w-full max-w-[1360px] items-center justify-between px-5 pt-5 pb-3 sm:px-8">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-zinc-950">
              <Sparkles className="h-3.5 w-3.5 text-zinc-200" />
            </div>
            <div>
              <h1 className="font-mono-tech text-xs font-medium tracking-[0.22em] text-zinc-100 uppercase">
                Drone &amp; Binary Portrait
              </h1>
              <p className="font-mono-tech hidden text-[10px] tracking-[0.14em] text-zinc-500 sm:block">
                COLOR PIXEL SWARM &amp; CRT SIGNAL SYNTHESIS
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReplayIntro}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-zinc-950 px-3 py-1.5 font-mono-tech text-[10px] tracking-[0.16em] text-zinc-400 uppercase transition hover:border-white/25 hover:text-zinc-100"
            >
              <Play className="h-2.5 w-2.5" />
              Romantic Intro
            </button>
          </div>
        </header>
      )}

      <main
        className={
          isFullscreen
            ? 'fixed inset-0 z-40 flex flex-col items-center justify-center bg-black p-4'
            : 'mx-auto flex w-full max-w-[1360px] flex-col items-center gap-6 px-4 pt-2 pb-10 sm:px-8 lg:flex-row lg:items-start lg:justify-center lg:gap-8'
        }
      >
        <div
          ref={stageRef}
          className={`flex w-full flex-col items-center justify-center ${
            isFullscreen ? 'h-full bg-black' : 'flex-1'
          }`}
        >
          {isFullscreen && (
            <button
              type="button"
              onClick={handleToggleFullscreen}
              className="fixed top-5 right-5 z-50 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/75 px-3.5 py-1.5 font-mono-tech text-[11px] tracking-wider text-zinc-200 backdrop-blur-md transition hover:border-white/35 hover:text-white"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              Exit Fullscreen
            </button>
          )}

          {uploadError && (
            <div className="mb-3 rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-1.5 font-mono-tech text-xs text-red-300">
              {uploadError}
            </div>
          )}

          {!showIntro && (
            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
              className="flex w-full flex-col items-center"
            >
              <BinaryPortraitCanvas
                grid={grid}
                settings={settings}
                revealKey={revealKey}
                isFullscreen={isFullscreen}
                onRevealComplete={() => setRevealComplete(true)}
                onFileDrop={handleUploadFile}
              />

              {!isFullscreen && (
                <RomanticMessage
                  visible={revealComplete}
                  message={romanticMsg}
                  subtitle={romanticSub}
                  onChangeMessage={setRomanticMsg}
                  onChangeSubtitle={setRomanticSub}
                />
              )}
            </motion.div>
          )}
        </div>

        {!isFullscreen && !showIntro && (
          <motion.div
            initial={{ opacity: 0, x: 14 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.55, delay: 0.15 }}
            className="w-full lg:w-auto"
          >
            <ControlDock
              settings={settings}
              isCustomImage={isCustomImage}
              onUpdateSettings={handleUpdateSettings}
              onSelectMode={handleSelectMode}
              onSelectRevealEffect={handleSelectRevealEffect}
              onUploadFile={handleUploadFile}
              onResetSample={handleResetSample}
              onReplayReveal={handleReplayReveal}
              onToggleFullscreen={handleToggleFullscreen}
              onDownloadPng={handleDownloadPng}
            />
          </motion.div>
        )}
      </main>
    </div>
  );
}

export default App;
