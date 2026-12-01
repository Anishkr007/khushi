export type CharacterMode = 'drone' | 'binary' | 'ascii';

export type ColorThemeId = 'color' | 'mono' | 'green' | 'blue';

export type RevealEffect = 'swarm' | 'matrix' | 'scanline' | 'quantum' | 'radial';

export interface ThemePalette {
  id: ColorThemeId;
  label: string;
  swatch: string;
  primaryRgb: [number, number, number];
  highlightRgb: [number, number, number];
  shadowRgb: [number, number, number];
  glowColor: string;
  accentHex: string;
}

export interface PortraitSettings {
  density: number; // Columns count, e.g. 50 to 230
  brightness: number; // -50 to +50
  contrast: number; // 0.5 to 2.0
  mode: CharacterMode;
  theme: ColorThemeId;
  revealEffect: RevealEffect;
  animationSpeed: number; // 0 (paused/instant) to 3
  crtEffects: boolean;
  flickerIntensity: number; // 0 to 1
}

export interface CellData {
  lum: number; // Normalized 0..1 after brightness/contrast/edge boost
  r: number; // 0..255 true pixel red (adjusted for brightness/contrast/vibrance)
  g: number; // 0..255 true pixel green
  b: number; // 0..255 true pixel blue
  baseChar: string;
  altChar: string;
  weight: 300 | 400 | 600 | 700;
  phase: number; // Deterministic 0..1 phase for reveal & flicker
  bucket: number; // Quantized tonal bucket 0..23 for fast monochrome rendering
}

export interface PortraitGrid {
  cols: number;
  rows: number;
  aspectRatio: number; // source width / height
  mode: CharacterMode;
  cells: CellData[];
}
