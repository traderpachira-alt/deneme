import type { Rng } from './rng';

/** A tile is one wedge colour per edge; index i = the wedge on edge i. */
export type Tile = number[];

export const COLORS = [
  { name: 'Su', base: '#0b6fb2', dark: '#064a78', light: '#7cc0ee' },
  { name: 'Orman', base: '#088c66', dark: '#045c43', light: '#6fd6b2' },
  { name: 'Tarla', base: '#d6930b', dark: '#8f6205', light: '#f5cf74' },
  { name: 'Toprak', base: '#c4560a', dark: '#833905', light: '#f2a46c' },
] as const;

export const NUM_COLORS = COLORS.length;

/** Rotate clockwise by `rot` steps: wedge at index i moves to index i+rot. Works for any edge count. */
export function rotateTile(tile: Tile, rot: number): Tile {
  const n = tile.length;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) out[(i + rot) % n] = tile[i];
  return out;
}

// How many contiguous colour runs a tile has, and how likely each is (per edge count).
const RUN_WEIGHTS: Record<number, Array<[number, number]>> = {
  6: [[1, 0.1], [2, 0.45], [3, 0.35], [4, 0.1]],
  5: [[1, 0.1], [2, 0.48], [3, 0.32], [4, 0.1]],
  4: [[1, 0.12], [2, 0.5], [3, 0.3], [4, 0.08]],
  3: [[1, 0.2], [2, 0.5], [3, 0.3]],
};

function weighted(rng: Rng, n: number): number {
  const table = RUN_WEIGHTS[n] ?? RUN_WEIGHTS[6];
  let x = rng();
  for (const [v, w] of table) {
    if (x < w) return Math.min(v, n);
    x -= w;
  }
  return Math.min(table[table.length - 1][0], n);
}

/** A tile with `n` wedges made of a few contiguous colour runs (neighbouring runs differ). */
export function generateTile(rng: Rng, n = 6, numColors = NUM_COLORS): Tile {
  const runs = weighted(rng, n);
  // Random composition of n into `runs` positive parts.
  const cuts = new Set<number>();
  while (cuts.size < runs - 1) cuts.add(1 + Math.floor(rng() * (n - 1)));
  const points = [0, ...[...cuts].sort((a, b) => a - b), n];
  const lengths: number[] = [];
  for (let i = 0; i < runs; i++) lengths.push(points[i + 1] - points[i]);

  const colors: number[] = [];
  for (let i = 0; i < runs; i++) {
    let c: number;
    let guard = 0;
    do {
      c = Math.floor(rng() * numColors);
      guard++;
    } while (guard < 50 && ((i > 0 && c === colors[i - 1]) || (i === runs - 1 && runs > 1 && c === colors[0])));
    colors.push(c);
  }

  const tile: Tile = [];
  lengths.forEach((len, i) => {
    for (let j = 0; j < len; j++) tile.push(colors[i]);
  });
  return rotateTile(tile, Math.floor(rng() * n));
}
