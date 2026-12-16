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
  /** Decorations drawn on placed tiles: a sprite atlas, and which sprites may appear on each colour. */
  decor?: {
    atlas: string;
    byColor: readonly (readonly string[])[];
    clouds: readonly string[];
    /** Per colour: what grows on a closed region, and how tall (in cell inradii). */
    landmarks: readonly (readonly { name: string; h: number }[])[];
  };
}

export const THEMES: readonly Theme[] = [
  { id: 'sade', name: 'Sade', desc: 'Düz, canlı renkler', colors: COLORS },
  {
    id: 'ada',
    name: 'Ada',
    desc: 'Deniz, çimen, çalılar ve kayalar',
    // averages of the textures, for particles, score pop-ups and swatches
    colors: [
      { base: '#47aba9', dark: '#2b6f6d', light: '#a8eae2' },
      { base: '#61a963', dark: '#3c6e3e', light: '#bfe9a8' },
      { base: '#cca541', dark: '#86681f', light: '#f6df92' },
      { base: '#8c6044', dark: '#5a3b28', light: '#e2b48e' },
    ],
    textures: ['su', 'orman', 'tarla', 'toprak'].map((n) => `${import.meta.env.BASE_URL}themes/ada/${n}.png`),
    decor: {
      atlas: `${import.meta.env.BASE_URL}themes/ada/decor.png`,
      byColor: [
        ['wrock1', 'wrock2', 'wrock3', 'wrock4', 'wrock1', 'wrock3', 'duck'],
        ['bush2', 'bush3', 'bush4', 'bush2'],
        ['bush1', 'bush1', 'rock1'],
        ['rock1', 'rock2', 'rock3', 'rock4'],
      ],
      clouds: ['cloud1', 'cloud2', 'cloud3', 'cloud4', 'cloud5', 'cloud6', 'cloud7', 'cloud8'],
      landmarks: [
        [{ name: 'duck', h: 0.45 }, { name: 'wrock4', h: 0.6 }, { name: 'duck', h: 0.45 }],
        [{ name: 'tree1', h: 1.35 }, { name: 'tree2', h: 1.5 }, { name: 'tree3', h: 1.15 }, { name: 'tree4', h: 1.0 }],
        [{ name: 'sheep', h: 0.62 }],
        [{ name: 'gold3', h: 0.6 }, { name: 'gold4', h: 0.65 }, { name: 'gold5', h: 0.8 }, { name: 'gold6', h: 0.8 }],
      ],
    },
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
  const srcs = [...t.textures, ...(t.decor ? [t.decor.atlas] : [])];
  let left = srcs.length;
  const imgs = srcs.map((src) => {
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
  return loaded.has(t.id) ? images.get(t.id)!.slice(0, t.textures!.length) : null;
}

/** The theme's decoration atlas once loaded. */
export function decorImage(t: Theme = current): HTMLImageElement | null {
  load(t);
  return t.decor && loaded.has(t.id) ? images.get(t.id)![t.textures!.length] : null;
}

load(current);
