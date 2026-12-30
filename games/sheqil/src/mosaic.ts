// The level map: 15 levels as 15 tiles of one mosaic, each in its own shape. The five rows share edges of one
// length, so triangles stand on squares, squares on hexagons, and so on. Each star paints part of a level's tile;
// where two tiles touch, their edges have the same colour, as on the board.
import { LAYOUT_NAMES } from './grid';
import { LEVELS, SHAPE_ORDER } from './levels';
import { theme } from './theme';

type P = [number, number];
const H = Math.sqrt(3) / 2;
const [W, G, Y, O] = [0, 1, 2, 3];

/** A piece of a level's tile: its outline, the colour of each slice and the star that paints it. */
interface Piece {
  pts: P[];
  colors: number[];
  star: number[];
}

// Slice colours per level, in the order of the outline's edges (from the top or top right, clockwise).
const TRI = [[Y, G, O], [W, O, W], [G, W, Y]];
const SQUARE = [[G, Y, W, O], [O, W, G, G], [W, O, Y, O]];
const HEX = [[W, G, G, Y, Y, O], [G, G, O, O, W, W], [Y, Y, W, W, O, O]];
const RHOMB = [[Y, W, G, O], [O, G, Y, W], [W, Y, O, G]];
const KILIM = [[[G, O, W, Y], [W, Y, O]], [[Y, W, O, G], [O, G, W]], [[O, Y, G, W], [G, W, Y]]];

/** The pieces of level n's tile, with the middle of its top row at x = 0, y = 0 and edges of length 1. */
function pieces(n: number): Piece[] {
  const i = (n - 1) % 3;
  switch (SHAPE_ORDER[Math.floor((n - 1) / 3)]) {
    case 'tri':
      return [{ pts: [[0, 0], [0.5, H], [-0.5, H]], colors: TRI[i], star: [2, 1, 3] }];
    case 'square':
      return [{ pts: [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]], colors: SQUARE[i], star: [1, 2, 3, 3] }];
    case 'hex':
      return [{ pts: [[-0.5, 0], [0.5, 0], [1, H], [0.5, 2 * H], [-0.5, 2 * H], [-1, H]], colors: HEX[i], star: [1, 1, 2, 2, 3, 3] }];
    case 'rhomb':
      return [{ pts: [[-0.5, 0], [0.5, 0], [1, H], [0, H]], colors: RHOMB[i], star: [1, 2, 3, 3] }];
    default:
      return [
        { pts: [[0, 0], [1, 0], [1, 1], [0, 1]], colors: KILIM[i][0], star: [1, 1, 2, 2] },
        { pts: [[0, 1], [1, 1], [0.5, 1 + H]], colors: KILIM[i][1], star: [3, 3, 3] },
      ];
  }
}

/** Top of each row, and the whole mosaic's height, in edge lengths. */
const ROW_Y = [0, H, H + 1, 3 * H + 1, 4 * H + 1];
const ROW_H = [H, 1, 2 * H, H, 1 + H];
const HEIGHT = 5 * H + 2;
/** Distance between levels of a row. The trial has a single row, so its tiles sit closer and look larger. */
const ROWS = Math.ceil(LEVELS.length / 3);
const PITCH = ROWS > 1 ? 2 : 1.2;

const r1 = (x: number) => Math.round(x * 10) / 10;
const middle = (p: P[]): P => [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length];

/** Pull an outline in by `by` on every side. */
function inset(p: P[], by: number): P[] {
  const c = middle(p);
  const inr = Math.min(
    ...p.map((a, i) => {
      const b = p[(i + 1) % p.length];
      return Math.abs((b[0] - a[0]) * (a[1] - c[1]) - (b[1] - a[1]) * (a[0] - c[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    }),
  );
  const s = 1 - by / inr;
  return p.map((q) => [c[0] + (q[0] - c[0]) * s, c[1] + (q[1] - c[1]) * s]);
}

/** SVG path of an outline with rounded corners. */
function rounded(p: P[], r: number): string {
  return `${p
    .map((q, i) => {
      const to = (z: P) => {
        const l = Math.hypot(z[0] - q[0], z[1] - q[1]);
        return `${r1(q[0] + ((z[0] - q[0]) * r) / l)},${r1(q[1] + ((z[1] - q[1]) * r) / l)}`;
      };
      return `${i ? 'L' : 'M'}${to(p[(i + p.length - 1) % p.length])}Q${r1(q[0])},${r1(q[1])} ${to(p[(i + 1) % p.length])}`;
    })
    .join('')}Z`;
}

let ids = 0;
/** One piece as SVG. Slices whose star is reached are painted; the others wait with class "wait" (see style.css). */
function pieceSvg(pc: Piece, at: (q: P) => P, unit: number, stars: number): string {
  const p = inset(pc.pts.map(at), unit * 0.014);
  const [cx, cy] = middle(p).map(r1);
  const d = rounded(p, unit * 0.075);
  const id = `mz${++ids}`;
  const colors = theme().colors;
  const slices = pc.colors
    .map((c, i) => {
      const a = p[i];
      const b = p[(i + 1) % p.length];
      const col = colors[c].base;
      return `<polygon class="slice${pc.star[i] <= stars ? '' : ' wait'}" data-star="${pc.star[i]}" points="${cx},${cy} ${r1(a[0])},${r1(a[1])} ${r1(b[0])},${r1(b[1])}" fill="${col}" stroke="${col}"/>`;
    })
    .join('');
  return `<clipPath id="${id}"><path d="${d}"/></clipPath><path class="blank" d="${d}"/><g clip-path="url(#${id})">${slices}</g><path class="rim" d="${d}"/>`;
}

export interface MosaicState {
  /** Stars per level (index n - 1). */
  stars: number[];
  open: boolean[];
  selected: number;
}

/** The whole mosaic. `names`: write the shape names beside the rows (wide screens). */
export function mosaicSvg(st: MosaicState, names: boolean): string {
  const u = 100;
  const at = (dx: number, dy: number) => (q: P): P => [(q[0] + dx + 3) * u, (q[1] + dy) * u];
  let filler = '';
  for (const x of ROWS > 1 ? [-1, 1] : []) {
    const [, sq, hx, rh, kl] = ROW_Y;
    const parts: P[][] = [
      [[-0.5, sq], [0.5, sq], [0.5, hx], [-0.5, hx]],
      [[-0.5, hx], [0.5, hx], [0, hx + H]],
      [[0, hx + H], [0.5, rh], [-0.5, rh]],
      [[-0.5, rh], [0.5, rh], [1, kl], [0, kl]],
      [[0, kl], [1, kl], [1, kl + 1], [0, kl + 1]],
    ];
    filler += parts.map((p) => `<path class="filler" d="${rounded(inset(p.map(at(x, 0)), 1.4), 6)}"/>`).join('');
  }
  let tiles = '';
  let front = '';
  for (const l of LEVELS) {
    const row = Math.floor((l.n - 1) / 3);
    const x = (((l.n - 1) % 3) - 1) * PITCH;
    const pcs = pieces(l.n);
    const to = at(x, ROW_Y[row]);
    const c = middle(pcs[0].pts.map(to));
    const s = st.stars[l.n - 1];
    const open = st.open[l.n - 1];
    const on = l.n === st.selected;
    const cls = `mz${open ? '' : ' locked'}${on ? ' on' : ''}${s ? ' won' : ''}`;
    const label = `Bölüm ${l.n}, ${LAYOUT_NAMES[l.kind]}, ${open ? `${s} yıldız` : 'kilitli'}`;
    // the touch area is the full column, wider than the small tiles
    const hit = `<rect class="hit" x="${r1((x + 3 - PITCH / 2) * u)}" y="${r1(ROW_Y[row] * u)}" width="${r1(PITCH * u)}" height="${r1(ROW_H[row] * u)}"/>`;
    const g = `<g class="${cls}" data-n="${l.n}" role="button" tabindex="0" aria-label="${label}" aria-pressed="${on}">${hit}${pcs
      .map((p) => pieceSvg(p, to, u, s))
      .join('')}${s ? `<circle class="hub" cx="${r1(c[0])}" cy="${r1(c[1])}" r="${row ? 25 : 20}"/>` : ''}<text x="${r1(c[0])}" y="${r1(c[1])}" dy=".35em" font-size="${row ? 33 : 29}">${l.n}</text></g>`;
    if (on) front = g;
    else tiles += g;
  }
  const label = names
    ? SHAPE_ORDER.slice(0, ROWS).map((k, i) => {
        const open = st.open[i * 3];
        return `<text class="row-name${open ? '' : ' locked'}" x="622" y="${r1((ROW_Y[i] + (i === 0 ? H * 0.62 : i === 4 ? 0.5 : ROW_H[i] / 2)) * u)}" dy=".35em">${LAYOUT_NAMES[k]}</text>`;
      }).join('')
    : '';
  if (ROWS === 1) return `<svg class="mosaic" viewBox="${r1((3 - PITCH * 1.5) * u)} -4 ${r1(PITCH * 3 * u)} ${r1(H * u + 8)}">${tiles}${front}</svg>`;
  // the last row leans half a tile to the right, inside the hexagons' width
  return `<svg class="mosaic" viewBox="-4 -4 ${names ? 716 : 608} ${r1(HEIGHT * u + 8)}">${filler}${tiles}${front}${label}</svg>`;
}

/** One level's tile on its own, large (end of a level). */
export function levelTileSvg(n: number, stars: number): string {
  const pcs = pieces(n);
  const all = pcs.flatMap((p) => p.pts);
  const x0 = Math.min(...all.map((q) => q[0]));
  const y0 = Math.min(...all.map((q) => q[1]));
  const w = Math.max(...all.map((q) => q[0])) - x0;
  const h = Math.max(...all.map((q) => q[1])) - y0;
  const u = 400 / Math.max(w, h);
  const at = (q: P): P => [(q[0] - x0) * u, (q[1] - y0) * u];
  return `<svg class="level-tile" viewBox="0 0 ${r1(w * u)} ${r1(h * u)}" role="img" aria-label="Bölüm ${n} karosu">${pcs.map((p) => pieceSvg(p, at, u, stars)).join('')}</svg>`;
}
