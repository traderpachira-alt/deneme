// Board layouts. Every layout is a set of convex polygon cells in world units (y down).
// A cell's corners run clockwise on screen; edge/wedge i lies between corner i and corner i+1.
// The game only needs: each edge's neighbour cell and which of the neighbour's edges touches it.
import { corner, hexToPixel, SQRT3 } from './hex';

export type GridKind = 'hex' | 'square' | 'tri';

export interface Pt {
  x: number;
  y: number;
}

export interface GridCell {
  k: string;
  /** Centre (incentre) in world units. */
  x: number;
  y: number;
  /** Corners in world units, absolute. */
  poly: Pt[];
  /** Inradius: distance from the centre to every edge (the cells are regular polygons). */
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

export interface Layout {
  kind: GridKind;
  name: string;
  /** Edges (and wedges) per cell. */
  edges: number;
  /** Zones from the centre outwards. */
  zones: ZoneDef[];
  /** Cell the game starts with a tile on. */
  start: string;
  cells: Map<string, GridCell>;
  /** Unit tile shape for tray icons, centred on (0,0), circumradius 1. */
  icon: Pt[];
}

/** Rings beyond the base zones that "continue" can open. */
export const EXTRA_RINGS = 6;

const ZONES: Record<GridKind, ZoneDef[]> = {
  hex: [
    { minRing: 0, maxRing: 1, value: 3, name: 'Merkez' },
    { minRing: 2, maxRing: 3, value: 2, name: 'Orta halka' },
    { minRing: 4, maxRing: 4, value: 1, name: 'Dış halka' },
  ],
  square: [
    { minRing: 0, maxRing: 1, value: 3, name: 'Merkez' },
    { minRing: 2, maxRing: 2, value: 2, name: 'Orta halka' },
    { minRing: 3, maxRing: 3, value: 1, name: 'Dış halka' },
  ],
  tri: [
    { minRing: 0, maxRing: 1, value: 3, name: 'Merkez' },
    { minRing: 2, maxRing: 2, value: 2, name: 'Orta halka' },
    { minRing: 3, maxRing: 3, value: 1, name: 'Dış halka' },
  ],
};

export const LAYOUT_NAMES: Record<GridKind, string> = { hex: 'Altıgen', square: 'Kare', tri: 'Üçgen' };

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const vkey = (p: Pt) => `${r4(p.x)},${r4(p.y)}`;

interface RawCell {
  poly: Pt[];
}

function regularIcon(n: number, startDeg: number): Pt[] {
  return Array.from({ length: n }, (_, i) => {
    const a = ((startDeg + (360 / n) * i) * Math.PI) / 180;
    return { x: Math.cos(a), y: Math.sin(a) };
  });
}

function rawCells(kind: GridKind, extent: number): RawCell[] {
  const out: RawCell[] = [];
  if (kind === 'hex') {
    for (let q = -extent; q <= extent; q++)
      for (let r = -extent; r <= extent; r++) {
        if (Math.abs(q + r) > extent) continue;
        const c = hexToPixel(q, r, 1);
        out.push({ poly: Array.from({ length: 6 }, (_, i) => corner(i, 1)).map((p) => ({ x: c.x + p.x, y: c.y + p.y })) });
      }
  } else if (kind === 'square') {
    const s = 1.6; // side: about the same area as a hexagon of radius 1
    const h = s / 2;
    for (let i = -extent; i <= extent; i++)
      for (let j = -extent; j <= extent; j++) {
        const x = i * s;
        const y = j * s;
        out.push({
          poly: [
            { x: x - h, y: y - h },
            { x: x + h, y: y - h },
            { x: x + h, y: y + h },
            { x: x - h, y: y + h },
          ],
        });
      }
  } else {
    const L = 2.2; // side
    const v = (i: number, j: number): Pt => ({ x: i * L + (j * L) / 2, y: (j * L * SQRT3) / 2 });
    for (let i = -2 * extent; i <= 2 * extent; i++)
      for (let j = -2 * extent; j <= 2 * extent; j++) {
        out.push({ poly: [v(i, j), v(i + 1, j), v(i, j + 1)] });
        out.push({ poly: [v(i + 1, j), v(i + 1, j + 1), v(i, j + 1)] });
      }
  }
  // make every polygon clockwise on screen (positive signed area with y down)
  for (const c of out) {
    let a = 0;
    for (let i = 0; i < c.poly.length; i++) {
      const p = c.poly[i];
      const q = c.poly[(i + 1) % c.poly.length];
      a += p.x * q.y - q.x * p.y;
    }
    if (a < 0) c.poly.reverse();
  }
  return out;
}

const cache = new Map<GridKind, Layout>();

export function getLayout(kind: GridKind): Layout {
  const hit = cache.get(kind);
  if (hit) return hit;
  const zones = ZONES[kind];
  const maxRing = zones[zones.length - 1].maxRing + EXTRA_RINGS;
  const raw = rawCells(kind, maxRing + 3);

  // centres and keys
  const cells: GridCell[] = raw.map((c) => {
    const n = c.poly.length;
    const x = c.poly.reduce((s, p) => s + p.x, 0) / n;
    const y = c.poly.reduce((s, p) => s + p.y, 0) / n;
    const a = c.poly[0];
    const b = c.poly[1];
    const inr = Math.abs((b.x - a.x) * (a.y - y) - (a.x - x) * (b.y - a.y)) / Math.hypot(b.x - a.x, b.y - a.y);
    return { k: `${r4(x)},${r4(y)}`, x, y, poly: c.poly, inr, nb: [], nbEdge: [], ring: -1 };
  });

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
  cells.forEach((c) => {
    for (let e = 0; e < c.poly.length; e++) if (c.nb[e] === undefined) (c.nb[e] = null), (c.nbEdge[e] = -1);
  });

  // rings: breadth-first over cells that share a corner, starting from the centre
  const byVertex = new Map<string, number[]>();
  cells.forEach((c, ci) => c.poly.forEach((p) => {
    const vk = vkey(p);
    if (!byVertex.has(vk)) byVertex.set(vk, []);
    byVertex.get(vk)!.push(ci);
  }));
  let frontier: number[];
  if (kind === 'tri') frontier = byVertex.get(vkey({ x: 0, y: 0 }))!; // the six triangles around the origin
  else frontier = [cells.reduce((best, c, i) => (Math.hypot(c.x, c.y) < Math.hypot(cells[best].x, cells[best].y) ? i : best), 0)];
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
  const map = new Map(kept.map((c) => [c.k, c]));
  // the start cell: the ring-0 cell closest to the origin (for triangles: the one pointing up, to the right)
  const ring0 = kept.filter((c) => c.ring === 0).sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y) || a.y - b.y || b.x - a.x);
  const edges = kept[0].poly.length;
  const layout: Layout = {
    kind,
    name: LAYOUT_NAMES[kind],
    edges,
    zones,
    start: ring0[0].k,
    cells: map,
    icon: kind === 'hex' ? regularIcon(6, -30) : kind === 'square' ? regularIcon(4, -135) : regularIcon(3, -90),
  };
  cache.set(kind, layout);
  return layout;
}
