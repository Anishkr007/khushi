import type { ColorThemeId, ThemePalette } from '../types/portrait';

export const THEME_PALETTES: Record<ColorThemeId, ThemePalette> = {
  mono: {
    id: 'mono',
    label: 'Silver Mono',
    swatch: '#e4e4e7',
    primaryRgb: [228, 228, 234],
    highlightRgb: [255, 255, 255],
    shadowRgb: [46, 48, 54],
    glowColor: 'rgba(255, 255, 255, 0.35)',
    accentHex: '#f4f4f5',
  },
  green: {
    id: 'green',
    label: 'Phosphor Green',
    swatch: '#4ade80',
    primaryRgb: [74, 222, 128],
    highlightRgb: [220, 255, 235],
    shadowRgb: [10, 48, 24],
    glowColor: 'rgba(74, 222, 128, 0.4)',
    accentHex: '#4ade80',
  },
  blue: {
    id: 'blue',
    label: 'Ice Terminal',
    swatch: '#7dd3fc',
    primaryRgb: [125, 211, 252],
    highlightRgb: [236, 250, 255],
    shadowRgb: [14, 42, 68],
    glowColor: 'rgba(125, 211, 252, 0.4)',
    accentHex: '#7dd3fc',
  },
};
