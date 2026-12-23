// Every tile shape has its own ground: one flat dark tone behind the board, with the shades the interface needs.
// The four terrain colours stay the only bright colours on screen; text and main buttons are "paper".
import type { GridKind } from './grid';

export interface Palette {
  /** Behind the board. */
  ground: string;
  /** Deeper field: tray, side panels, sheets. */
  deep: string;
  /** Raised or empty parts: quiet buttons, empty bars, unpainted tiles. */
  raised: string;
  /** Filler tiles of the level mosaic. */
  filler: string;
  /** Secondary text. */
  muted: string;
  /** Outlines. */
  line: string;
}

export const PAPER = '#f7f1e6';
export const GOLD = '#f5cf74';

export const PALETTES: Record<GridKind, Palette> = {
  tri: { ground: '#17283b', deep: '#0f1c2b', raised: '#2a4058', filler: '#1d3147', muted: '#adc1d6', line: '#456079' },
  square: { ground: '#2c1a2f', deep: '#211323', raised: '#412c45', filler: '#33203a', muted: '#c4b1c6', line: '#573f5b' },
  hex: { ground: '#10302f', deep: '#0a2423', raised: '#214745', filler: '#173a39', muted: '#a5c4c0', line: '#35605d' },
  rhomb: { ground: '#381c1d', deep: '#2a1314', raised: '#522f2f', filler: '#422424', muted: '#d6b7b2', line: '#6e4847' },
  snub: { ground: '#2a2a1a', deep: '#1e1e11', raised: '#42412c', filler: '#333220', muted: '#c6c4a6', line: '#5d5b41' },
};

let current: Palette = PALETTES.tri;
export const palette = (): Palette => current;

/** Use a shape's palette for the page and the board. */
export function usePalette(kind: GridKind): void {
  current = PALETTES[kind];
  const st = document.documentElement.style;
  for (const [k, v] of Object.entries(current)) st.setProperty(`--${k}`, v);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', current.ground);
}
