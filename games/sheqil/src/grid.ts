// Board layouts. Every layout is a set of convex polygon cells in world units (y down). Most use one shape;
// the mixed layout (snub square) has squares and triangles, told apart by their edge count.
// A cell's corners run clockwise on screen; edge/wedge i lies between corner i and corner i+1.
// Corners are numbered the same way in every cell (from the same corner of the shape), so a tile's
// wedge i always lands on the same part of the shape, whichever way the cell is turned.
// The game only needs: each edge's neighbour cell and which of the neighbour's edges touches it.
import { corner, hexToPixel, SQRT3 } from './hex';

export type GridKind = 'hex' | 'square' | 'tri' | 'rhomb' | 'snub';

export interface Pt {
  x: number;
  y: number;
}

export interface GridCell {
  k: string;
  /** Centre (average of the corners) in world units. */
  x: number;
  y: number;
  /** Corners in world units, absolute. */
  poly: Pt[];
  /** Shortest distance from the centre to an edge. */
  inr: number;
  /** Neighbour across edge i (null at the lattice edge), and the neighbour's edge index that touches it. */
  nb: (string | null)[];
  nbEdge: number[];
  /** Distance from the centre in rings (0 = centre). */
  ring: number;
}

export interface ZoneDef {
  minRing: number;
  maxRing: number;
  value: number;
  name: string;
}

/** One tile shape of a layout. */
export interface ShapeDef {
  edges: number;
  /** Turns that map the shape onto itself (in edge steps). A hexagon has 0..5, a rhombus 0 and 2. */
  rotations: number[];
  /** As the tray shows it: corners relative to the centre, world units. */
  pts: Pt[];
}

export interface Layout {
  kind: GridKind;
  name: string;
  /** Edges (and wedges) of the layout's main (largest) shape. */
  edges: number;
  /** Turns of the main shape. */
  rotations: number[];
  /** Every shape the layout has, by edge count (one entry for all but the mixed layout). */
  shapes: Map<number, ShapeDef>;
  /** Zones from the centre outwards. */
  zones: ZoneDef[];
  /** Cell the game starts with a tile on. */
  start: string;
  cells: Map<string, GridCell>;
  /** The tile shape as the tray shows it: corners relative to the centre, world units. */
  shape: Pt[];
}

/** Rings beyond the base zones that "continue" can open. */
export const EXTRA_RINGS = 6;

const zones3 = (a: number, b: number, c: number): ZoneDef[] => [
  // Rings only gate where tiles may go (each opens when the one inside is full enough); every slice is worth 1.
  { minRing: 0, maxRing: a, value: 1, name: 'Merkez' },
  { minRing: a + 1, maxRing: b, value: 1, name: 'Orta halka' },
  { minRing: b + 1, maxRing: c, value: 1, name: 'Dış halka' },
];

const ZONES: Record<GridKind, ZoneDef[]> = {
  hex: zones3(1, 3, 4),
  square: zones3(1, 2, 3),
  tri: zones3(1, 2, 3),
  rhomb: zones3(1, 2, 3),
  snub: zones3(1, 2, 3),
};

export const GRID_KINDS: GridKind[] = ['hex', 'square', 'tri', 'rhomb', 'snub'];

export const LAYOUT_NAMES: Record<GridKind, string> = {
  hex: 'Altıgen',
  square: 'Kare',
  tri: 'Üçgen',
  rhomb: 'Baklava',
  snub: 'Kare + üçgen',
};

/** The shape a tile with `edges` wedges takes in this layout. */
export function shapeFor(layout: Layout, edges: number): ShapeDef {
  return layout.shapes.get(edges) ?? layout.shapes.get(layout.edges)!;
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const vkey = (p: Pt) => `${r4(p.x)},${r4(p.y)}`;

type RawCell = Pt[];

/** Hexagon centres of a pointy-top lattice with radius `R`, out to `extent` rings. */
function hexCentres(extent: number, R: number): Pt[] {
  const out: Pt[] = [];
  for (let q = -extent; q <= extent; q++)
    for (let r = -extent; r <= extent; r++) if (Math.abs(q + r) <= extent) out.push(hexToPixel(q, r, R));
  return out;
}

function rawCells(kind: GridKind, extent: number): RawCell[] {
  const out: RawCell[] = [];
  const at = (c: Pt, p: Pt): Pt => ({ x: c.x + p.x, y: c.y + p.y });
  if (kind === 'hex') {
    for (const c of hexCentres(extent, 1)) out.push(Array.from({ length: 6 }, (_, i) => at(c, corner(i, 1))));
  } else if (kind === 'square') {
    const s = 1.6; // side: about the same area as a hexagon of radius 1
    const h = s / 2;
    for (let i = -extent; i <= extent; i++)
      for (let j = -extent; j <= extent; j++) {
        const x = i * s;
        const y = j * s;
        out.push([
          { x: x - h, y: y - h },
          { x: x + h, y: y - h },
          { x: x + h, y: y + h },
          { x: x - h, y: y + h },
        ]);
      }
  } else if (kind === 'tri') {
    const L = 2.2; // side
    const v = (i: number, j: number): Pt => ({ x: i * L + (j * L) / 2, y: (j * L * SQRT3) / 2 });
    for (let i = -2 * extent; i <= 2 * extent; i++)
      for (let j = -2 * extent; j <= 2 * extent; j++) {
        out.push([v(i, j), v(i + 1, j), v(i, j + 1)]);
        out.push([v(i + 1, j), v(i + 1, j + 1), v(i, j + 1)]);
      }
  } else if (kind === 'rhomb') {
    // every hexagon split into three 60°/120° rhombi from its centre ("baklava")
    const R = 1.73;
    for (const c of hexCentres(extent, R)) {
      const v = (i: number) => at(c, corner(i, R));
      for (const i of [0, 2, 4]) out.push([c, v(i), v(i + 1), v(i + 2)]);
    }
  } else if (kind === 'snub') {
    // snub square tiling (3.3.4.3.4): squares on a square lattice, turned +15° and −15° in a checkerboard,
    // touching only at corners; the gaps between them are equilateral triangles
    const a = 1.7; // side
    const d = a * Math.sqrt(2 + Math.sqrt(3)); // lattice period: area of 2 squares + 4 triangles
    const phi = Math.PI / 12;
    const sq = (cx: number, cy: number, rot: number): Pt[] =>
      Array.from({ length: 4 }, (_, k) => {
        const t = rot + Math.PI / 4 + (k * Math.PI) / 2;
        return { x: cx + (Math.cos(t) * a) / Math.SQRT2, y: cy + (Math.sin(t) * a) / Math.SQRT2 };
      });
    const squares: Pt[][] = [];
    for (let i = -extent; i <= extent; i++)
      for (let j = -extent; j <= extent; j++) squares.push(sq(i * d, j * d, phi), sq((i + 0.5) * d, (j + 0.5) * d, -phi));
    out.push(...squares);
    // triangles: three corners at unit (side) distance from each other
    const verts = new Map<string, Pt>();
    for (const s of squares) for (const p of s) verts.set(vkey(p), p);
    const vs = [...verts.values()];
    const near = (p: Pt, q: Pt) => Math.abs(Math.hypot(p.x - q.x, p.y - q.y) - a) < 1e-6;
    const tris = new Set<string>();
    for (const p of vs) {
      const ns = vs.filter((q) => q !== p && near(p, q));
      for (let x = 0; x < ns.length; x++)
        for (let y = x + 1; y < ns.length; y++) {
          if (!near(ns[x], ns[y])) continue;
          const tri = [p, ns[x], ns[y]];
          const key = tri.map(vkey).sort().join('|');
          if (tris.has(key)) continue;
          tris.add(key);
          out.push(tri);
        }
    }
  }
  // make every polygon clockwise on screen (positive signed area with y down)
  for (const poly of out) {
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      s += p.x * q.y - q.x * p.y;
    }
    if (s < 0) poly.reverse();
  }
  return out;
}

/** Per corner: interior angle and the length of the edge that starts there (rounded, as text). */
function signature(poly: Pt[]): string[] {
  const n = poly.length;
  return poly.map((p, i) => {
    const a = poly[(i + n - 1) % n];
    const b = poly[(i + 1) % n];
    const ang = Math.abs(Math.atan2(a.y - p.y, a.x - p.x) - Math.atan2(b.y - p.y, b.x - p.x));
    const deg = Math.round(((ang > Math.PI ? 2 * Math.PI - ang : ang) * 180) / Math.PI);
    const len = Math.round(Math.hypot(b.x - p.x, b.y - p.y) * 100);
    return `${String(deg).padStart(3, '0')}:${String(len).padStart(4, '0')}`;
  });
}

const rotated = <T>(xs: T[], r: number): T[] => xs.map((_, i) => xs[(i + r) % xs.length]);

/** Start the corner list at the same corner of the shape in every cell (the smallest signature, ties: lowest index). */
function canonical(poly: Pt[]): Pt[] {
  const sig = signature(poly);
  let best = 0;
  let bestKey = sig.join('|');
  for (let r = 1; r < poly.length; r++) {
    const key = rotated(sig, r).join('|');
    if (key < bestKey) {
      best = r;
      bestKey = key;
    }
  }
  return rotated(poly, best);
}

/**
 * The tile as the tray shows it. Any cell would do (corners are numbered the same way in all of them), so take the
 * orientation that sits best: lowest, then with its weight at the bottom (a triangle on its base, a flat rhombus).
 */
function trayShape(cells: GridCell[]): Pt[] {
  if (!cells.length) return [];
  const score = (c: GridCell) => {
    const ys = c.poly.map((p) => p.y);
    const h = Math.max(...ys) - Math.min(...ys);
    const low = c.y - (Math.max(...ys) + Math.min(...ys)) / 2; // > 0 when the centre sits low
    return Math.round(h * 100) * 1000 - Math.round(low * 100);
  };
  const best = cells.reduce((a, b) => (score(b) < score(a) ? b : a));
  return best.poly.map((p) => ({ x: p.x - best.x, y: p.y - best.y }));
}

/** Layouts whose cells all sit at a slant (the mixed board turns its squares by ±15°). */
const shapesTilted = (kind: GridKind) => kind === 'snub';

/** Turn a shape so that its lowest edge lies flat: a square stands square and a triangle sits on its base. */
function levelled(pts: Pt[]): Pt[] {
  const n = pts.length;
  let best = 0;
  for (let i = 1; i < n; i++) if (pts[i].y + pts[(i + 1) % n].y > pts[best].y + pts[(best + 1) % n].y) best = i;
  const a = pts[best];
  const b = pts[(best + 1) % n];
  // corners run clockwise on screen, so a bottom edge runs right to left: turn the edge to point that way
  const ang = Math.PI - Math.atan2(b.y - a.y, b.x - a.x);
  const cf = Math.cos(ang);
  const sf = Math.sin(ang);
  return pts.map((p) => ({ x: p.x * cf - p.y * sf, y: p.x * sf + p.y * cf }));
}

const cache = new Map<GridKind, Layout>();

export function getLayout(kind: GridKind): Layout {
  const hit = cache.get(kind);
  if (hit) return hit;
  const zones = ZONES[kind];
  const maxRing = zones[zones.length - 1].maxRing + EXTRA_RINGS;
  const raw = rawCells(kind, maxRing + 3).map(canonical);

  // centres and keys (the same cell can come out twice from neighbouring lattice pieces)
  const seen = new Set<string>();
  const cells: GridCell[] = [];
  for (const poly of raw) {
    const n = poly.length;
    const x = poly.reduce((s, p) => s + p.x, 0) / n;
    const y = poly.reduce((s, p) => s + p.y, 0) / n;
    const k = `${r4(x)},${r4(y)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    let inr = Infinity;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      inr = Math.min(inr, Math.abs((b.x - a.x) * (a.y - y) - (a.x - x) * (b.y - a.y)) / Math.hypot(b.x - a.x, b.y - a.y));
    }
    cells.push({ k, x, y, poly, inr, nb: [], nbEdge: [], ring: -1 });
  }

  // edges -> neighbours
  const edgeMap = new Map<string, Array<[number, number]>>();
  cells.forEach((c, ci) =>
    c.poly.forEach((p, e) => {
      const q = c.poly[(e + 1) % c.poly.length];
      const ek = [vkey(p), vkey(q)].sort().join('|');
      if (!edgeMap.has(ek)) edgeMap.set(ek, []);
      edgeMap.get(ek)!.push([ci, e]);
    }),
  );
  for (const list of edgeMap.values()) {
    for (const [ci, e] of list) {
      const other = list.find(([cj]) => cj !== ci);
      cells[ci].nb[e] = other ? cells[other[0]].k : null;
      cells[ci].nbEdge[e] = other ? other[1] : -1;
    }
  }

  // rings: breadth-first over cells that share a corner, starting from the centre
  const byVertex = new Map<string, number[]>();
  cells.forEach((c, ci) =>
    c.poly.forEach((p) => {
      const vk = vkey(p);
      if (!byVertex.has(vk)) byVertex.set(vk, []);
      byVertex.get(vk)!.push(ci);
    }),
  );
  // when the origin is a corner (triangles, rhombi) every cell around it is ring 0
  let frontier = byVertex.get(vkey({ x: 0, y: 0 })) ?? [];
  if (frontier.length < 2)
    frontier = [cells.reduce((best, c, i) => (Math.hypot(c.x, c.y) < Math.hypot(cells[best].x, cells[best].y) ? i : best), 0)];
  frontier.forEach((i) => (cells[i].ring = 0));
  for (let ring = 1; ring <= maxRing; ring++) {
    const next: number[] = [];
    for (const ci of frontier)
      for (const p of cells[ci].poly)
        for (const cj of byVertex.get(vkey(p))!) {
          if (cells[cj].ring !== -1) continue;
          cells[cj].ring = ring;
          next.push(cj);
        }
    frontier = next;
  }

  const kept = cells.filter((c) => c.ring !== -1 && c.ring <= maxRing);
  for (const c of kept) for (let e = 0; e < c.poly.length; e++) if (c.nb[e] === undefined) (c.nb[e] = null), (c.nbEdge[e] = -1);
  const map = new Map(kept.map((c) => [c.k, c]));
  // the start cell: the ring-0 cell closest to the origin, then the highest, then the rightmost
  const ring0 = kept.filter((c) => c.ring === 0).sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y) || a.y - b.y || b.x - a.x);
  const startCell = ring0[0];
  // one shape per edge count; tray orientation from the cells near the centre
  const shapes = new Map<number, ShapeDef>();
  for (const n of [...new Set(kept.map((c) => c.poly.length))].sort((x, y) => y - x)) {
    const ofN = kept.filter((c) => c.poly.length === n);
    const sig = signature(ofN[0].poly);
    const inner = ofN.filter((c) => c.ring === Math.min(...ofN.map((o) => o.ring)));
    shapes.set(n, {
      edges: n,
      rotations: Array.from({ length: n }, (_, r) => r).filter((r) => rotated(sig, r).join('|') === sig.join('|')),
      pts: shapesTilted(kind) ? levelled(trayShape(inner)) : trayShape(inner),
    });
  }
  const main = shapes.values().next().value!;
  const layout: Layout = {
    kind,
    name: LAYOUT_NAMES[kind],
    edges: main.edges,
    rotations: main.rotations,
    shapes,
    zones,
    start: startCell.k,
    cells: map,
    shape: main.pts,
  };
  cache.set(kind, layout);
  return layout;
}
