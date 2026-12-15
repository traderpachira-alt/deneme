import type { Rng } from './rng';

/** A tile is 6 wedge colors, index i = wedge facing direction i. */
export type Tile = number[];

export const COLORS = [
  { name: 'Su', base: '#3ea6e2', dark: '#2a78b0', light: '#9ad6f7' },
  { name: 'Orman', base: '#3f9d50', dark: '#2b6e3b', light: '#8fd49a' },
  { name: 'Tarla', base: '#f1c34a', dark: '#c4922a', light: '#fbe6a0' },
  { name: 'Taş', base: '#a99e96', dark: '#76695f', light: '#ddd5cf' },
] as const;

export const NUM_COLORS = COLORS.length;

/** Rotate clockwise by `rot` steps: wedge at index i moves to index i+rot. */
export function rotateTile(tile: Tile, rot: number): Tile {
  const out = new Array<number>(6);
  for (let i = 0; i < 6; i++) out[(i + rot) % 6] = tile[i];
  return out;
}

// How many contiguous color runs a tile has, and how likely each is.
const RUN_WEIGHTS: Array<[number, number]> = [
  [1, 0.1],
  [2, 0.45],
  [3, 0.35],
  [4, 0.1],
];

function weighted(rng: Rng): number {
  let x = rng();
  for (const [v, w] of RUN_WEIGHTS) {
    if (x < w) return v;
    x -= w;
  }
  return RUN_WEIGHTS[RUN_WEIGHTS.length - 1][0];
}

export function generateTile(rng: Rng, numColors = NUM_COLORS): Tile {
  const runs = weighted(rng);
  // Random composition of 6 into `runs` positive parts.
  const cuts = new Set<number>();
  while (cuts.size < runs - 1) cuts.add(1 + Math.floor(rng() * 5));
  const points = [0, ...[...cuts].sort((a, b) => a - b), 6];
  const lengths: number[] = [];
  for (let i = 0; i < runs; i++) lengths.push(points[i + 1] - points[i]);

  // Colors: neighbouring runs differ (cyclically).
  const colors: number[] = [];
  for (let i = 0; i < runs; i++) {
    let c: number;
    let guard = 0;
    do {
      c = Math.floor(rng() * numColors);
      guard++;
    } while (
      guard < 50 &&
      ((i > 0 && c === colors[i - 1]) || (i === runs - 1 && runs > 1 && c === colors[0]))
    );
    colors.push(c);
  }

  const tile: Tile = [];
  lengths.forEach((len, i) => {
    for (let j = 0; j < len; j++) tile.push(colors[i]);
  });
  return rotateTile(tile, Math.floor(rng() * 6));
}
