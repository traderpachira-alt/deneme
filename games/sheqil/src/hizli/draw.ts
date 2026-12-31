// Drawing of triangles and pieces: joined triangles of one colour are one rounded shape. Used by the board, the tray
// and the pictures in the help.
import { COLORS } from './colors';
import type { Pt } from './effects';
import { cellAt, type Piece } from './rules';

export interface Tri { x: number; y: number; poly: Pt[]; color: number; nb: (string | null)[]; k: string }

const dprNow = () => Math.min(window.devicePixelRatio || 1, 3);
/** Space between shapes, in world units. */
const GAP = 0.055;

const colorOf = (i: number) => COLORS[i].base;

/** The outline of joined triangles as closed loops, walked edge by edge (all triangles wind the same way). */
function outline(group: Tri[]): Pt[][] {
  const has = new Map(group.map((t) => [t.k, t]));
  const joined = (t: Tri, e: number) => (t.nb[e] ? has.get(t.nb[e]!) : undefined);
  const seen = new Set<string>();
  const loops: Pt[][] = [];
  for (const t0 of group) for (let e0 = 0; e0 < 3; e0++) {
    if (joined(t0, e0) || seen.has(`${t0.k}|${e0}`)) continue;
    const loop: Pt[] = [];
    let t = t0, e = e0;
    do {
      seen.add(`${t.k}|${e}`);
      loop.push(t.poly[e]);
      e = (e + 1) % 3;
      for (let o = joined(t, e); o; o = joined(t, e)) {
        e = (o.nb.indexOf(t.k) + 1) % 3;
        t = o;
      }
    } while (t !== t0 || e !== e0);
    // corners only: points in the middle of a straight side would spoil the rounding
    loops.push(loop.filter((p, i) => {
      const a = loop[(i + loop.length - 1) % loop.length], b = loop[(i + 1) % loop.length];
      return Math.abs((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) > 1e-6;
    }));
  }
  return loops;
}

/** Move a loop's sides inwards by d. Triangles wind clockwise on screen, so inside is to the right of a side. */
function shrink(loop: Pt[], d: number): Pt[] {
  const n = loop.length;
  const dir = loop.map((p, i) => {
    const q = loop[(i + 1) % n], len = Math.hypot(q.x - p.x, q.y - p.y);
    return { x: (q.x - p.x) / len, y: (q.y - p.y) / len };
  });
  return loop.map((p, i) => {
    const u = dir[(i + n - 1) % n], v = dir[i];
    const cross = u.x * v.y - u.y * v.x;
    return { x: p.x + (d / cross) * (v.x - u.x), y: p.y + (d / cross) * (v.y - u.y) };
  });
}

export interface Look { s: number; alpha: number; /** Tiles that move together share an object; its middle is where they scale from. */ with?: Pt }
export type Map2 = (p: Pt) => Pt;

/** Add the rounded outline of joined triangles to the path. Returns its top and bottom. */
export function trace(c: CanvasRenderingContext2D, group: Tri[], map: Map2, u: number, s = 1, mid: Pt = group[0]): [number, number] {
  let top = Infinity, bottom = -Infinity;
  for (const loop of outline(group)) {
    const pts = shrink(loop, GAP).map((p) => map({ x: mid.x + (p.x - mid.x) * s, y: mid.y + (p.y - mid.y) * s }));
    const n = pts.length;
    c.moveTo((pts[n - 1].x + pts[0].x) / 2, (pts[n - 1].y + pts[0].y) / 2);
    pts.forEach((p, i) => {
      c.arcTo(p.x, p.y, pts[(i + 1) % n].x, pts[(i + 1) % n].y, 0.17 * u * s);
      top = Math.min(top, p.y);
      bottom = Math.max(bottom, p.y);
    });
    c.closePath();
  }
  return [top, bottom];
}

/** Joined triangles of one colour are drawn as one shape, lit from above, so groups read at a glance. */
export function paint(c: CanvasRenderingContext2D, tris: Tri[], at: (t: Tri) => Look, map: Map2, u: number): void {
  const has = new Map(tris.map((t) => [t.k, t]));
  const done = new Set<Tri>();
  for (const t0 of tris) {
    if (done.has(t0)) continue;
    const { s, alpha, with: mate } = at(t0);
    const group = [t0];
    done.add(t0);
    // a triangle that is moving or see-through is drawn apart from its neighbours
    if (s === 1 || mate) for (const t of group) for (const k of t.nb) {
      const o = k ? has.get(k) : undefined;
      if (!o || done.has(o) || o.color !== t0.color) continue;
      const q = at(o);
      if (q.s !== s || q.alpha !== alpha || q.with !== mate) continue;
      done.add(o);
      group.push(o);
    }
    if (s <= 0 || alpha <= 0) continue;
    c.globalAlpha = alpha;
    c.fillStyle = colorOf(t0.color);
    c.beginPath();
    const [top, bottom] = trace(c, group, map, u, s, mate ?? t0);
    c.fill();
    const shine = c.createLinearGradient(0, top, 0, bottom);
    shine.addColorStop(0, 'rgba(255,255,255,0.2)');
    shine.addColorStop(0.45, 'rgba(255,255,255,0)');
    shine.addColorStop(1, 'rgba(0,0,0,0.14)');
    c.fillStyle = shine;
    c.fill();
  }
  c.globalAlpha = 1;
}

export const triOf = (k: string, color: number): Tri => {
  const g = cellAt(k);
  return { k, x: g.x, y: g.y, poly: g.poly, nb: g.nb, color };
};

/** A piece as triangles, with its middle and size. */
export function pieceTris(p: Piece): { tris: Tri[]; cx: number; cy: number; w: number; h: number } {
  const H = 1.1 * Math.sqrt(3);
  const up = (dy: number) => { // rows of centres are H apart for one direction, H/3 off for the other
    const r = ((dy / H) % 1 + 1) % 1;
    return r < 0.1 || r > 0.9 ? p.up : !p.up;
  };
  const tris = p.cells.map((q, i): Tri => {
    const d = up(q.dy) ? 1 : -1;
    return { k: String(i), x: q.dx, y: q.dy, color: q.color, nb: [null, null, null], poly: [{ x: q.dx, y: q.dy - (d * H * 2) / 3 }, { x: q.dx + d * 1.1, y: q.dy + (d * H) / 3 }, { x: q.dx - d * 1.1, y: q.dy + (d * H) / 3 }] };
  });
  const key = (a: Pt, b: Pt) => `${Math.round((a.x + b.x) * 20)},${Math.round((a.y + b.y) * 20)}`;
  const edges = new Map<string, [Tri, number]>();
  for (const t of tris) for (let e = 0; e < 3; e++) {
    const k = key(t.poly[e], t.poly[(e + 1) % 3]);
    const o = edges.get(k);
    if (o) { t.nb[e] = o[0].k; o[0].nb[o[1]] = t.k; } else edges.set(k, [t, e]);
  }
  const px = tris.flatMap((t) => t.poly.map((q) => q.x)), py = tris.flatMap((t) => t.poly.map((q) => q.y));
  const [x0, x1, y0, y1] = [Math.min(...px), Math.max(...px), Math.min(...py), Math.max(...py)];
  return { tris, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}

export function sizeCanvas(c: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const d = dprNow();
  c.width = Math.round(w * d);
  c.height = Math.round(h * d);
  const x = c.getContext('2d')!;
  x.setTransform(d, 0, 0, d, 0, 0);
  return x;
}

/** The joker: one triangle in three colours, as it can become any. (x, y): its middle; u: pixels per world unit. */
export function paintJoker(c: CanvasRenderingContext2D, x: number, y: number, u: number): void {
  const tri = pieceTris({ id: 0, up: true, home: '', cells: [{ dx: 0, dy: 0, color: 0 }] }).tris;
  const map: Map2 = (p) => ({ x: x + p.x * u, y: y + p.y * u });
  const [top, right, left] = tri[0].poly.map(map);
  const half = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  c.save();
  c.beginPath();
  const [y0, y1] = trace(c, tri, map, u);
  c.clip();
  [[top, half(top, right), half(left, top)], [right, half(right, left), half(top, right)], [left, half(left, top), half(right, left)]].forEach(([a, b, d], i) => {
    c.beginPath();
    for (const p of [a, b, { x, y }, d]) c.lineTo(p.x, p.y);
    c.closePath();
    c.fillStyle = colorOf([2, 0, 1][i]);
    c.fill();
  });
  const shine = c.createLinearGradient(0, y0, 0, y1);
  shine.addColorStop(0, 'rgba(255,255,255,0.2)');
  shine.addColorStop(0.45, 'rgba(255,255,255,0)');
  shine.addColorStop(1, 'rgba(0,0,0,0.14)');
  c.fillStyle = shine;
  c.fillRect(left.x, top.y, right.x - left.x, left.y - top.y);
  c.restore();
}

export function drawPiece(c: HTMLCanvasElement, p: Piece, w: number, h: number, u: number): void {
  const x = sizeCanvas(c, w, h);
  const m = pieceTris(p);
  paint(x, m.tris, () => ({ s: 1, alpha: 1 }), (v) => ({ x: w / 2 + (v.x - m.cx) * u, y: h / 2 + (v.y - m.cy) * u }), u);
}
