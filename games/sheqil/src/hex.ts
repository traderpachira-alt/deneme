// Axial hex coordinates, pointy-top layout.
// Edge/wedge i faces direction DIRS[i]; on screen (y down) the angle of edge i is 60*i degrees:
// 0 = east, 1 = south-east, 2 = south-west, 3 = west, 4 = north-west, 5 = north-east.

export interface Hex {
  q: number;
  r: number;
}

export const DIRS: readonly Hex[] = [
  { q: 1, r: 0 },
  { q: 0, r: 1 },
  { q: -1, r: 1 },
  { q: -1, r: 0 },
  { q: 0, r: -1 },
  { q: 1, r: -1 },
];

export const SQRT3 = Math.sqrt(3);

export const key = (q: number, r: number): string => `${q},${r}`;

export const opposite = (d: number): number => (d + 3) % 6;

export function hexDist(q: number, r: number): number {
  return (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
}

/** All hexes at exactly distance n from the origin. */
export function ring(n: number): Hex[] {
  if (n === 0) return [{ q: 0, r: 0 }];
  const out: Hex[] = [];
  // Start at direction 4 (north-west) scaled by n, then walk each of the 6 sides.
  let q = DIRS[4].q * n;
  let r = DIRS[4].r * n;
  for (let side = 0; side < 6; side++) {
    for (let step = 0; step < n; step++) {
      out.push({ q, r });
      q += DIRS[side].q;
      r += DIRS[side].r;
    }
  }
  return out;
}

export function hexToPixel(q: number, r: number, size: number): { x: number; y: number } {
  return { x: size * SQRT3 * (q + r / 2), y: size * 1.5 * r };
}

export function pixelToHex(x: number, y: number, size: number): Hex {
  const fq = ((SQRT3 / 3) * x - y / 3) / size;
  const fr = ((2 / 3) * y) / size;
  // cube rounding
  const fs = -fq - fr;
  let q = Math.round(fq);
  let r = Math.round(fr);
  const s = Math.round(fs);
  const dq = Math.abs(q - fq);
  const dr = Math.abs(r - fr);
  const ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return { q, r };
}

/** Corner i of a hex (pointy-top). Wedge/edge i lies between corner i and corner i+1. */
export function corner(i: number, size: number): { x: number; y: number } {
  const a = ((60 * i - 30) * Math.PI) / 180;
  return { x: size * Math.cos(a), y: size * Math.sin(a) };
}
