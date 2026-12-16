import { COLORS } from './tiles';

/** How the four terrains look. The game logic only knows colour indices 0..3; a theme gives them a look. */
export type ThemeId = 'sade' | 'ada';

export interface Swatch {
  base: string;
  dark: string;
  light: string;
}

export interface Theme {
  id: ThemeId;
  name: string;
  desc: string;
  colors: readonly Swatch[];
  /** Seamless 64×64 pixel-art textures, one per colour (served from public/). */
  textures?: readonly string[];
}

export const THEMES: readonly Theme[] = [
  { id: 'sade', name: 'Sade', desc: 'Düz, canlı renkler', colors: COLORS },
  {
    id: 'ada',
    name: 'Ada',
    desc: 'Deniz, çimen ve toprak dokuları',
    // averages of the textures, for particles, score pop-ups and swatches
    colors: [
      { base: '#47aba9', dark: '#2b6f6d', light: '#a8eae2' },
      { base: '#61a963', dark: '#3c6e3e', light: '#bfe9a8' },
      { base: '#cca541', dark: '#86681f', light: '#f6df92' },
      { base: '#8c6044', dark: '#5a3b28', light: '#e2b48e' },
    ],
    textures: ['su', 'orman', 'tarla', 'toprak'].map((n) => `${import.meta.env.BASE_URL}themes/ada/${n}.png`),
  },
];

/** World units covered by one 64-texel texture tile (a hexagon is 2 units wide). */
export const TEXTURE_SPAN = 2;

const KEY = 'sheqil.theme';
const stored = localStorage.getItem(KEY);
let current: Theme = THEMES.find((t) => t.id === stored) ?? THEMES[0];

const images = new Map<ThemeId, HTMLImageElement[]>();
const loaded = new Set<ThemeId>();
const listeners: Array<() => void> = [];

/** Called when the look changes, or when a theme's textures have finished loading. */
export function onThemeChange(cb: () => void): void {
  listeners.push(cb);
}

function load(t: Theme): void {
  if (!t.textures || images.has(t.id)) return;
  let left = t.textures.length;
  const imgs = t.textures.map((src) => {
    const im = new Image();
    im.onload = () => {
      if (--left === 0) {
        loaded.add(t.id);
        listeners.forEach((f) => f());
      }
    };
    im.src = src;
    return im;
  });
  images.set(t.id, imgs);
}

export function theme(): Theme {
  return current;
}

export function setTheme(id: ThemeId): void {
  const t = THEMES.find((x) => x.id === id);
  if (!t || t === current) return;
  current = t;
  localStorage.setItem(KEY, id);
  load(t);
  listeners.forEach((f) => f());
}

/** The theme's texture images once they are loaded; null for flat themes (or while loading). */
export function textureImages(t: Theme = current): HTMLImageElement[] | null {
  load(t);
  return loaded.has(t.id) ? images.get(t.id)! : null;
}

load(current);
