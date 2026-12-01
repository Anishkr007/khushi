import { useRef } from 'react';
import {
  Download,
  Maximize2,
  Monitor,
  RotateCcw,
  Sparkles,
  Upload,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  CharacterMode,
  ColorThemeId,
  PortraitSettings,
  RevealEffect,
} from '../types/portrait';
import { THEME_PALETTES } from '../lib/themes';

const MODES: { id: CharacterMode; label: string }[] = [
  { id: 'drone', label: 'Drone' },
  { id: 'binary', label: '01 Binary' },
  { id: 'ascii', label: 'ASCII' },
];

const REVEAL_EFFECTS: { id: RevealEffect; label: string }[] = [
  { id: 'swarm', label: 'Swarm' },
  { id: 'matrix', label: 'Matrix' },
  { id: 'scanline', label: 'Scan' },
  { id: 'quantum', label: 'Quantum' },
  { id: 'radial', label: 'Radial' },
];

interface ControlDockProps {
  settings: PortraitSettings;
  isCustomImage: boolean;
  onUpdateSettings: (patch: Partial<PortraitSettings>) => void;
  onSelectMode: (mode: CharacterMode) => void;
  onSelectRevealEffect: (effect: RevealEffect) => void;
  onUploadFile: (file: File) => void;
  onResetSample: () => void;
  onReplayReveal: () => void;
  onToggleFullscreen: () => void;
  onDownloadPng: () => void;
}

export function ControlDock({
  settings,
  isCustomImage,
  onUpdateSettings,
  onSelectMode,
  onSelectRevealEffect,
  onUploadFile,
  onResetSample,
  onReplayReveal,
  onToggleFullscreen,
  onDownloadPng,
}: ControlDockProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isDrone = settings.mode === 'drone';

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadFile(file);
      e.target.value = '';
    }
  };

  return (
    <aside className="w-full rounded-2xl border border-white/[0.08] bg-zinc-950/85 p-4 backdrop-blur-xl lg:w-[332px] lg:shrink-0 lg:p-5">
      <div className="mb-4 flex items-center justify-between border-b border-white/[0.06] pb-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
          <span className="font-mono-tech text-[11px] font-medium tracking-[0.2em] text-zinc-300 uppercase">
            Signal Controls
          </span>
        </div>
        <span className="font-mono-tech text-[10px] text-zinc-500">
          {settings.density} {isDrone ? 'NODES' : 'COLS'}
        </span>
      </div>

      {/* Upload Section */}
      <div className="mb-5 space-y-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2.5 font-mono-tech text-xs font-medium tracking-wider text-white transition hover:border-white/30 hover:bg-white/[0.11]"
        >
          <Upload className="h-3.5 w-3.5" />
          Upload Photograph
        </button>

        <div className="flex items-center justify-between px-0.5">
          <span className="font-mono-tech text-[10px] text-zinc-500">
            or drag & drop onto sky canvas
          </span>
          {isCustomImage && (
            <button
              type="button"
              onClick={onResetSample}
              className="font-mono-tech text-[10px] text-zinc-400 underline underline-offset-2 transition hover:text-white"
            >
              Use sample
            </button>
          )}
        </div>
      </div>

      {/* Mode, Color Palette & Arrival Effect */}
      <div className="mb-5 grid grid-cols-1 gap-4">
        <div>
          <label className="font-mono-tech mb-1.5 block text-[10px] tracking-[0.18em] text-zinc-400 uppercase">
            Display Style
          </label>
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-white/[0.06] bg-black/60 p-1">
            {MODES.map((m) => {
              const active = settings.mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectMode(m.id)}
                  className={`rounded-lg py-1.5 font-mono-tech text-[10px] tracking-wider uppercase transition ${
                    active
                      ? 'bg-white text-black font-semibold shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="font-mono-tech mb-1.5 block text-[10px] tracking-[0.18em] text-zinc-400 uppercase">
            Pixel Palette
          </label>
          <div className="grid grid-cols-4 gap-1.5">
            {(Object.keys(THEME_PALETTES) as ColorThemeId[]).map((themeId) => {
              const palette = THEME_PALETTES[themeId];
              const active = settings.theme === themeId;
              const shortLabel =
                themeId === 'color'
                  ? 'Color'
                  : themeId === 'mono'
                    ? 'Mono'
                    : themeId === 'green'
                      ? 'Green'
                      : 'Blue';
              return (
                <button
                  key={themeId}
                  type="button"
                  onClick={() => onUpdateSettings({ theme: themeId })}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border px-1.5 py-1.5 font-mono-tech text-[10px] tracking-wide transition ${
                    active
                      ? 'border-white/40 bg-white/10 text-white'
                      : 'border-white/[0.06] bg-black/40 text-zinc-500 hover:border-white/15 hover:text-zinc-300'
                  }`}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{
                      background: palette.swatch,
                      boxShadow: active ? `0 0 8px ${palette.accentHex}` : 'none',
                    }}
                  />
                  <span>{shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="font-mono-tech mb-1.5 block text-[10px] tracking-[0.18em] text-zinc-400 uppercase">
            Arrival Effect
          </label>
          <div className="grid grid-cols-5 gap-1">
            {REVEAL_EFFECTS.map((ef) => {
              const active = settings.revealEffect === ef.id;
              return (
                <button
                  key={ef.id}
                  type="button"
                  onClick={() => onSelectRevealEffect(ef.id)}
                  className={`rounded-lg border py-1.5 font-mono-tech text-[9px] tracking-wide transition ${
                    active
                      ? 'border-white/40 bg-white/10 text-white'
                      : 'border-white/[0.06] bg-black/40 text-zinc-500 hover:border-white/15 hover:text-zinc-300'
                  }`}
                >
                  {ef.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Sliders */}
      <div className="mb-5 space-y-3.5">
        <SliderRow
          label={isDrone ? 'Swarm Density' : 'Character Density'}
          valueLabel={`${settings.density}`}
          min={45}
          max={220}
          step={5}
          value={settings.density}
          onChange={(v) => onUpdateSettings({ density: v })}
        />
        <SliderRow
          label="Brightness"
          valueLabel={`${settings.brightness > 0 ? '+' : ''}${settings.brightness}`}
          min={-40}
          max={40}
          step={1}
          value={settings.brightness}
          onChange={(v) => onUpdateSettings({ brightness: v })}
        />
        <SliderRow
          label="Contrast"
          valueLabel={`${settings.contrast.toFixed(2)}x`}
          min={0.6}
          max={2.0}
          step={0.05}
          value={settings.contrast}
          onChange={(v) => onUpdateSettings({ contrast: v })}
        />
        <SliderRow
          label="Flight / Reveal Speed"
          valueLabel={settings.animationSpeed === 0 ? 'Static' : `${settings.animationSpeed.toFixed(1)}x`}
          min={0}
          max={3}
          step={0.25}
          value={settings.animationSpeed}
          onChange={(v) => onUpdateSettings({ animationSpeed: v })}
        />
      </div>

      {/* Toggles */}
      <div className="mb-5 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onUpdateSettings({ crtEffects: !settings.crtEffects })}
          className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 font-mono-tech text-[10px] tracking-wider uppercase transition ${
            settings.crtEffects
              ? 'border-white/25 bg-white/[0.08] text-zinc-100'
              : 'border-white/[0.06] bg-black/40 text-zinc-500 hover:text-zinc-300'
          }`}
        >
          <Monitor className="h-3 w-3" />
          {isDrone ? 'LED Glow' : 'CRT Glow'}
        </button>
        <button
          type="button"
          onClick={() =>
            onUpdateSettings({ flickerIntensity: settings.flickerIntensity > 0 ? 0 : 0.7 })
          }
          className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 font-mono-tech text-[10px] tracking-wider uppercase transition ${
            settings.flickerIntensity > 0
              ? 'border-white/25 bg-white/[0.08] text-zinc-100'
              : 'border-white/[0.06] bg-black/40 text-zinc-500 hover:text-zinc-300'
          }`}
        >
          <Sparkles className="h-3 w-3" />
          {isDrone ? 'Twinkle' : 'Flicker'}
        </button>
      </div>

      {/* Actions */}
      <div className="grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-4">
        <button
          type="button"
          onClick={onReplayReveal}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-black/60 px-3 py-2 font-mono-tech text-[11px] text-zinc-300 transition hover:border-white/20 hover:text-white"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Replay
        </button>
        <button
          type="button"
          onClick={onToggleFullscreen}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-black/60 px-3 py-2 font-mono-tech text-[11px] text-zinc-300 transition hover:border-white/20 hover:text-white"
        >
          <Maximize2 className="h-3.5 w-3.5" />
          Fullscreen
        </button>
        <button
          type="button"
          onClick={onDownloadPng}
          className="col-span-2 flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 font-mono-tech text-xs font-semibold tracking-wider text-black transition hover:bg-zinc-200"
        >
          <Download className="h-3.5 w-3.5" />
          Download PNG Artwork
        </button>
      </div>
    </aside>
  );
}

interface SliderRowProps {
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
}

function SliderRow({
  label,
  valueLabel,
  min,
  max,
  step,
  value,
  onChange,
}: SliderRowProps) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="font-mono-tech text-[10px] tracking-[0.14em] text-zinc-400 uppercase">
          {label}
        </span>
        <span className="font-mono-tech text-[10px] text-zinc-300">{valueLabel}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="studio-slider w-full"
      />
    </div>
  );
}
