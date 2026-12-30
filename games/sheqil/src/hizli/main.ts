// The fast trial's page: one endless round against your own record. Rules are in rules.ts.
import { sound } from './sound';
import { COLORS } from '../tiles';
import { GOLD, PAPER, palette, usePalette } from '../palette';
import { randomSeed } from '../rng';
import { Effects, type Pt } from './effects';
import { BIG, BOARD, BURST, FastGame, cellAt, isTurned, TILE_POINTS, type Outcome, type Piece, type Spot } from './rules';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const BEST_KEY = 'sheqil.hizli.best4'; // 4: turned pieces score half
const HELP_KEY = 'sheqil.hizli.help3'; // 3: turned pieces score half
/** Set once the player has been told on the board what turning costs. */
const HALF_KEY = 'sheqil.hizli.half';

const stage = $('#stage');
const canvas = $<HTMLCanvasElement>('#board');
const ctx = canvas.getContext('2d')!;
const slotEls = [...document.querySelectorAll<HTMLButtonElement>('.slot')];
const dragEl = $('#drag');
const dragCanvas = dragEl.querySelector('canvas')!;
const modal = $('#modal');

let game: FastGame;
let best = Number(localStorage.getItem(BEST_KEY)) || 0;
let bestAtStart = best;
let startedAt = 0;
let ended = false;
let endTimer = 0;

// ---------------------------------------------------------------- drawing

interface Tri { x: number; y: number; poly: Pt[]; color: number; nb: (string | null)[]; k: string }

const dprNow = () => Math.min(window.devicePixelRatio || 1, 3);
/** Pixels per world unit, and where the board's centre is, in CSS px of the board canvas. */
let unit = 20;
let ox = 0;
let oy = 0;
const xs = BOARD.flatMap((c) => c.poly.map((p) => p.x));
const ys = BOARD.flatMap((c) => c.poly.map((p) => p.y));
const HALF_W = Math.max(...xs);
const HALF_H = Math.max(...ys);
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

interface Look { s: number; alpha: number; /** Tiles that move together share an object; its middle is where they scale from. */ with?: Pt }
type Map2 = (p: Pt) => Pt;

/** Add the rounded outline of joined triangles to the path. Returns its top and bottom. */
function trace(c: CanvasRenderingContext2D, group: Tri[], map: Map2, u: number, s = 1, mid: Pt = group[0]): [number, number] {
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
function paint(c: CanvasRenderingContext2D, tris: Tri[], at: (t: Tri) => Look, map: Map2, u: number): void {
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

const triOf = (k: string, color: number): Tri => {
  const g = cellAt(k);
  return { k, x: g.x, y: g.y, poly: g.poly, nb: g.nb, color };
};

/** A piece as triangles, with its middle and size. */
function pieceTris(p: Piece): { tris: Tri[]; cx: number; cy: number; w: number; h: number } {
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

function sizeCanvas(c: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const d = dprNow();
  c.width = Math.round(w * d);
  c.height = Math.round(h * d);
  const x = c.getContext('2d')!;
  x.setTransform(d, 0, 0, d, 0, 0);
  return x;
}

function drawPiece(c: HTMLCanvasElement, p: Piece, w: number, h: number, u: number): void {
  const x = sizeCanvas(c, w, h);
  const m = pieceTris(p);
  paint(x, m.tris, () => ({ s: 1, alpha: 1 }), (v) => ({ x: w / 2 + (v.x - m.cx) * u, y: h / 2 + (v.y - m.cy) * u }), u);
}

function drawTray(): void {
  slotEls.forEach((el, i) => {
    const p = game.tray[i];
    const c = el.querySelector('canvas')!;
    const w = c.clientWidth, h = c.clientHeight;
    if (!p) { sizeCanvas(c, w, h); return; }
    const m = pieceTris(p);
    // one scale for all pieces, unless one is too long for its slot
    drawPiece(c, p, w, h, Math.min(w / 5, w / m.w, h / m.h));
    el.setAttribute('aria-label', `Parça ${i + 1}, döndürmek için dokun${isTurned(p) ? ', yarım puan' : ''}`);
    el.classList.toggle('half', isTurned(p));
    el.classList.toggle('nofit', !game.fits(p));
    // it only fits after a turn: say so
    el.classList.toggle('turnme', !game.fitsNow(p) && game.fits(p));
  });
}

// what is moving right now
interface Leaving { tri: Tri; from: number; turn: number }
interface Landing { keys: string[]; mid: Pt; from: number }
interface Glint { keys: string[]; from: number }
const fx = new Effects();
let leaving: Leaving[] = [];
let landings: Landing[] = [];
let glints: Glint[] = [];
let fading = 0;
let intro = 0;
/** The rim of the board glows while a streak is alive. */
let heat = { from: 0, to: 0, at: 0 };
let ghost: { piece: Piece; spot: Spot; out: Outcome; at: number } | null = null;
let raf = 0;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** Bursting triangles stand still in white for a moment (HOLD), then go one after the other from the drop point. */
const HOLD = 70;
const STEP = 20;
const LEAVE = 210;
const LAND = 190;
const GLINT = 420;
const INTRO = 320;
const HEAT = 350;

const X = (x: number) => ox + x * unit;
const Y = (y: number) => oy + y * unit;
const ramp = (now: number, from: number, ms: number) => Math.max(0, Math.min(1, (now - from) / ms));

function platePath(grow = 0): void {
  const r = HALF_W + 0.32 + grow;
  const corner = (i: number) => ({ x: X(r * Math.cos((i * Math.PI) / 3)), y: Y(r * Math.sin((i * Math.PI) / 3)) });
  ctx.beginPath();
  const a = corner(5), b = corner(0);
  ctx.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2);
  for (let i = 0; i < 6; i++) ctx.arcTo(corner(i).x, corner(i).y, corner(i + 1).x, corner(i + 1).y, unit * 0.7);
  ctx.closePath();
}

const heatNow = (now: number) => heat.from + (heat.to - heat.from) * ramp(now, heat.at, HEAT);
function setHeat(streak: number, now: number): void {
  heat = { from: heatNow(now), to: streak < 2 ? 0 : Math.min(1, 0.25 + (streak - 2) * 0.15), at: now };
}

/** The board itself: one quiet shape without cells. */
function plate(now: number): void {
  const h = heatNow(now);
  if (h > 0.01) {
    // one short swell when the streak grows, then a steady glow
    const swell = heat.to > heat.from && !calm.matches ? Math.sin(Math.PI * ramp(now, heat.at, HEAT)) : 0;
    ctx.strokeStyle = GOLD;
    ctx.lineJoin = 'round';
    for (const [w, a] of [[1.7, 0.03], [1.45, 0.035], [1.2, 0.04], [0.97, 0.05], [0.75, 0.06], [0.55, 0.08], [0.36, 0.12], [0.14, 0.8]]) {
      platePath(0.02);
      ctx.globalAlpha = Math.min(1, a * h * (1 + swell * 0.9));
      ctx.lineWidth = unit * w * (0.6 + 0.4 * h) * (1 + swell * 0.5);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  platePath();
  ctx.fillStyle = palette().deep;
  ctx.fill();
}

function frame(now: number): void {
  raf = 0;
  fx.tidy(now);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  const jolt = fx.offset(now);
  ctx.translate(jolt.x, jolt.y);
  const open = ramp(now, intro, INTRO);
  if (open < 1) {
    const s = 0.92 + 0.08 * (1 - (1 - open) ** 3);
    ctx.translate(ox * (1 - s), oy * (1 - s));
    ctx.scale(s, s);
  }
  plate(now);
  ctx.save();
  platePath();
  ctx.clip();
  fx.under(ctx, now);
  ctx.restore();

  const map: Map2 = (p) => fx.warp({ x: X(p.x), y: Y(p.y) }, now);
  const tris = [...game.board].map(([k, c]) => triOf(k, c));
  const g = ghost;
  const burst = new Set(g?.out.groups.flatMap((x) => x.keys));
  if (g) g.spot.keys.forEach((k, i) => tris.push(triOf(k, g.piece.cells[i].color)));
  const ghostKeys = new Set(g?.spot.keys);
  landings = landings.filter((l) => now - l.from < LAND);
  const landing = new Map(landings.flatMap((l) => l.keys.map((k) => [k, l] as const)));
  paint(ctx, tris, (t) => {
    const alpha = ghostKeys.has(t.k) && !burst.has(t.k) ? 0.6 : 1;
    const l = landing.get(t.k);
    if (!l) return { s: 1, alpha };
    // comes down from above its size, presses in, settles
    const p = ramp(now, l.from, LAND);
    return { s: p < 0.4 ? 1.14 - 0.22 * (p / 0.4) : 0.92 + 0.08 * Math.sin((Math.PI / 2) * ((p - 0.4) / 0.6)), alpha, with: l.mid };
  }, map, unit);
  for (const l of landings) {
    ctx.beginPath();
    l.keys.forEach((k) => trace(ctx, [triOf(k, 0)], map, unit, 1.04));
    ctx.globalAlpha = 0.5 * (1 - ramp(now, l.from, LAND)) ** 2;
    ctx.fillStyle = PAPER;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // the end: a shade comes down over the board
  if (fading && now > fading) {
    const span = HALF_H * unit * 2, edge = oy - span * 0.8 + span * 1.8 * ramp(now, fading, 650);
    const f = ctx.createLinearGradient(0, edge - span * 0.25, 0, edge + span * 0.05);
    f.addColorStop(0, palette().deep);
    f.addColorStop(1, `${palette().deep}00`);
    platePath();
    ctx.globalAlpha = 0.68;
    ctx.fillStyle = f;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // a group one triangle short of bursting catches the light once
  glints = glints.filter((l) => now - l.from < GLINT);
  for (const l of glints) {
    const p = ramp(now, l.from, GLINT);
    const group = l.keys.filter((k) => game.board.has(k)).map((k) => triOf(k, game.board.get(k)!));
    if (!group.length) continue;
    const gx = group.flatMap((t) => t.poly.map((q) => X(q.x))), x0 = Math.min(...gx) - unit * 2, x1 = Math.max(...gx) + unit * 2, x = x0 + (x1 - x0) * p;
    ctx.beginPath();
    trace(ctx, group, map, unit);
    const y = Y(group[0].y);
    const f = ctx.createLinearGradient(x - unit, y - unit * 0.6, x + unit, y + unit * 0.6);
    f.addColorStop(0, 'rgba(255,255,255,0)');
    f.addColorStop(0.5, 'rgba(255,255,255,0.6)');
    f.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = f;
    ctx.fill();
  }

  // what would burst glows and breathes while the piece is held over the spot
  if (g && burst.size) {
    const pulse = calm.matches ? 0.5 : 0.5 - 0.5 * Math.cos((now - g.at) / 130);
    for (const o of g.out.groups) {
      ctx.beginPath();
      trace(ctx, o.keys.map((k) => triOf(k, o.color)), map, unit);
      ctx.fillStyle = ctx.strokeStyle = PAPER;
      ctx.globalAlpha = 0.2 + 0.26 * pulse;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = Math.max(2, unit * 0.12);
      ctx.stroke();
    }
  }

  leaving = leaving.filter((l) => now - l.from < LEAVE);
  for (const l of leaving) {
    const p = ramp(now, l.from, LEAVE);
    // held: white and a little larger; then it turns and shrinks away
    const s = p > 0 ? 1.12 * (1 - p * p) : 1.12;
    const a = l.turn * p, mid = map(l.tri), cos = Math.cos(a), sin = Math.sin(a);
    const spin: Map2 = (q) => {
      const v = map(q), dx = v.x - mid.x, dy = v.y - mid.y;
      return { x: mid.x + dx * cos - dy * sin, y: mid.y + dx * sin + dy * cos };
    };
    paint(ctx, [l.tri], () => ({ s, alpha: 1 }), spin, unit);
    ctx.beginPath();
    trace(ctx, [l.tri], spin, unit, s);
    ctx.fillStyle = PAPER;
    ctx.globalAlpha = 0.85 * (1 - p);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  fx.over(ctx, now);
  ctx.restore();
  const counting = count(now);
  const pulsing = !!burst.size && !calm.matches;
  if (fx.active || leaving.length || landings.length || glints.length || counting || pulsing || open < 1 || now - heat.at < HEAT || (fading && now - fading < 1000)) redraw();
}
function redraw(): void {
  if (!raf) raf = requestAnimationFrame(frame);
}

function layoutBoard(): void {
  const w = stage.clientWidth, h = stage.clientHeight;
  sizeCanvas(canvas, w, h);
  const portrait = innerHeight >= innerWidth;
  const box = $('.side').getBoundingClientRect(), hud = $('.hud').getBoundingClientRect();
  const left = portrait ? 0 : box.right, top = portrait ? hud.bottom + 6 : 0;
  const pad = portrait ? 12 : 16;
  unit = Math.min((w - left - pad * 2) / (HALF_W * 2 + 0.64), (h - top - pad * 2) / (HALF_H * 2 + 0.56));
  ox = left + (w - left) / 2;
  oy = top + (h - top) / 2;
  const score = $('#score').getBoundingClientRect(), r = canvas.getBoundingClientRect();
  fx.target = { x: score.left - r.left + Math.min(score.width, 60) / 2, y: score.top - r.top + score.height / 2 };
  boardTop = { y: portrait ? Math.max(top + 24, oy - HALF_H * unit - 30) : oy - HALF_H * unit * 0.6, x: ox };
  drawTray();
  redraw();
}

// ---------------------------------------------------------------- a move

/** Headlines sit above the board where there is room, so they do not cover the next move. */
let boardTop: Pt = { x: 0, y: 0 };
const PRAISE = ['Güzel!', 'Harika!', 'Muhteşem!', 'İnanılmaz!'];
/** How good a burst was, 0-4: its size, extra groups and the streak. Only for show; points come from the rules. */
function praise(tiles: number, groups: number, streak: number): number {
  const q = tiles + 3 * (groups - 1) + Math.min(6, streak - 1);
  return q >= 13 ? 4 : q >= 10 ? 3 : q >= 8 ? 2 : q >= 6 ? 1 : 0;
}

/** Android only; iOS Safari has no vibration for web pages. */
const buzz = (pattern: number | number[]) => { if (!sound.isMuted()) navigator.vibrate?.(pattern); };

function commit(slot: number, spot: Spot): void {
  const p = game.tray[slot]!;
  const before = new Map(game.board);
  spot.keys.forEach((k, i) => before.set(k, p.cells[i].color));
  const hadRecord = bestAtStart > 0 && game.score > bestAtStart;
  const out = game.play(slot, spot.keys);
  const now = performance.now();
  if (!startedAt) startedAt = now;
  const move = !calm.matches;
  const mid = (keys: string[]): Pt => {
    const c = keys.map(cellAt);
    return { x: c.reduce((a, q) => a + q.x, 0) / c.length, y: c.reduce((a, q) => a + q.y, 0) / c.length };
  };
  const drop = mid(spot.keys);
  const pan = Math.max(-0.6, Math.min(0.6, drop.x / HALF_W));
  sound.place(spot.keys.length, pan);
  buzz(8);
  const stay = spot.keys.filter((k) => game.board.has(k));
  if (move) {
    if (stay.length) landings.push({ keys: stay, mid: mid(stay), from: now });
    if (!out.groups.length) fx.thump(X(drop.x), Y(drop.y), unit, now);
    for (const k of stay) {
      const g = game.group(k);
      if (g.length === BURST - 1 && !glints.some((l) => l.keys.includes(k))) glints.push({ keys: g, from: now + LAND });
    }
  }

  let arrive = now;
  const tiles = out.groups.reduce((a, g) => a + g.keys.length, 0);
  const few = tiles > 14 ? 4 : 7;
  for (const g of out.groups) {
    const c = mid(g.keys);
    const px = { x: X(c.x), y: Y(c.y) };
    if (move) {
      const order = g.keys.map((k) => triOf(k, before.get(k)!)).sort((a, b) => Math.hypot(a.x - drop.x, a.y - drop.y) - Math.hypot(b.x - drop.x, b.y - drop.y));
      order.forEach((tri, i) => {
        const from = now + HOLD + i * STEP;
        const d = Math.hypot(tri.x - c.x, tri.y - c.y) || 1;
        leaving.push({ tri, from, turn: (i % 2 ? 1 : -1) * 0.9 });
        fx.pop(X(tri.x), Y(tri.y), unit, tri.color, from + 30, { x: (tri.x - c.x) / d, y: (tri.y - c.y) / d }, few);
      });
      fx.blast(px.x, px.y, unit, g.color, out.half ? g.keys.length / 2 : g.keys.length, now + HOLD);
      arrive = fx.orbit(order.slice(0, out.half ? Math.ceil(order.length / 2) : undefined).map((t) => ({ x: X(t.x), y: Y(t.y) })), g.color, now + HOLD + 130);
    }
    const whole = g.keys.length * TILE_POINTS * (g.keys.length >= BIG ? 2 : 1);
    fx.text({ ...px, text: `+${out.half && move ? whole : g.points}`, half: out.half && move ? `+${g.points}` : undefined, from: now + (move ? HOLD : 0), size: g.points >= 36 ? 42 : 30, life: out.half ? 1150 : 800, color: PAPER, rise: move ? 30 : 1 });
  }
  if (tiles) {
    const level = praise(tiles, out.groups.length, game.streak);
    const beat = bestAtStart > 0 && !hadRecord && game.score > bestAtStart;
    const clean = !game.board.size;
    sound.burst(game.streak, tiles, level, pan, HOLD / 1000);
    buzz(level > 1 ? [18, 30, 26] : 18);
    if (move && level > 1 && !out.half) {
      fx.addRays(X(drop.x), Y(drop.y), unit * (7 + level * 1.5), GOLD, now + HOLD);
      fx.shake(Math.min(6, 1 + level * 1.2), now + HOLD);
    }
    const word = beat ? 'Yeni rekor!' : clean ? 'Tertemiz!' : level ? PRAISE[level - 1] : '';
    if (word) fx.headline({ ...boardTop, text: word, from: now + HOLD + 60, size: beat || level > 2 ? 46 : 38, life: beat ? 1500 : 950, color: beat || clean || level > 1 ? GOLD : PAPER });
    if (beat || clean) {
      if (move) fx.confetti(canvas.clientWidth, unit, now + 150);
      sound.celebrate();
    }
  }
  turns[slot] = 0;
  setHeat(game.streak, now);
  sound.setHeat(game.streak < 2 ? 0 : Math.min(1, game.streak / 6));
  tally = { from: shown, to: game.score, at: arrive };
  hud(tiles > 0);
  drawTray();
  const el = slotEls[slot];
  el.classList.remove('arrive', 'whole');
  void el.offsetWidth;
  el.classList.add('arrive');
  redraw();
  if (game.over) finish();
}

/** Restart a CSS animation. */
function replay(el: HTMLElement, name: string): void {
  el.classList.remove(name);
  void el.offsetWidth;
  el.classList.add(name);
}

/** The score on screen runs up to the real one when the lights reach it. */
let shown = 0;
let tally = { from: 0, to: 0, at: 0 };
const TALLY = 320;
function count(now: number): boolean {
  if (shown === tally.to) return false;
  const p = ramp(now, tally.at, calm.matches ? 1 : TALLY);
  if (p > 0 && shown === tally.from) replay($('#score'), 'pop');
  shown = p >= 1 ? tally.to : Math.max(shown, Math.round(tally.from + (tally.to - tally.from) * p));
  if (p > 0 && shown === tally.from) shown++;
  $('#score').textContent = String(shown);
  return shown !== tally.to;
}

function hud(burst = false): void {
  const st = $('#streak');
  st.hidden = game.streak < 2;
  st.textContent = `Seri ${game.streak}`;
  st.style.setProperty('--hot', String(Math.min(1, game.streak / 6)));
  if (burst && game.streak >= 2) replay(st, 'bump');
  const beaten = bestAtStart > 0 && game.score > bestAtStart;
  $('.record').classList.toggle('beaten', beaten);
  $('#record').textContent = !bestAtStart ? 'İlk tur' : beaten ? 'Yeni rekor' : `Rekor ${bestAtStart}`;
  $('#record-fill').style.width = bestAtStart ? `${Math.min(100, (game.score / bestAtStart) * 100)}%` : '0';
}

function start(seed = randomSeed()): void {
  clearTimeout(endTimer);
  game = new FastGame(seed);
  ended = false;
  bestAtStart = best;
  startedAt = 0;
  fading = 0;
  leaving = []; landings = []; glints = [];
  fx.clear();
  heat = { from: 0, to: 0, at: 0 };
  intro = calm.matches ? 0 : performance.now();
  shown = 0;
  tally = { from: 0, to: 0, at: 0 };
  $('#score').textContent = '0';
  dropGhost();
  modal.hidden = true;
  sound.far(false);
  sound.setHeat(0);
  hud();
  layoutBoard();
}

function finish(): void {
  ended = true;
  const record = game.score > bestAtStart;
  const secs = Math.round((performance.now() - startedAt) / 1000);
  if (record) {
    best = game.score;
    localStorage.setItem(BEST_KEY, String(best));
  }
  fading = performance.now() + 350;
  redraw();
  endTimer = window.setTimeout(() => {
    if (record && bestAtStart) sound.celebrate(); else sound.over();
    sound.far(true);
    const short = bestAtStart - game.score;
    const line = record ? (bestAtStart ? `Yeni rekor! Eskisi ${bestAtStart} idi.` : 'İlk rekorun bu.') : short ? `Rekorun ${bestAtStart}, ${short} puan geride kaldın.` : 'Rekorunu yakaladın ama geçemedin.';
    const time = secs >= 60 ? `${Math.floor(secs / 60)} dk ${secs % 60} sn` : `${secs} sn`;
    show(
      `<h2>Yer kalmadı</h2><b class="over-score${record ? ' best' : ''}">${game.score}</b><p class="over-line">${line}</p><p class="over-facts">${game.moves} hamle, ${time}, en uzun seri ${game.bestStreak}</p>`,
      [['Bir tur daha', () => start(), true]],
      true,
    );
  }, 1050);
}

// ---------------------------------------------------------------- cards

function show(html: string, buttons: [string, () => void, boolean?][], over = false): void {
  cancelDrag();
  $('#modal-body').innerHTML = html;
  const box = $('#modal-buttons');
  box.classList.toggle('stack', buttons.length > 2);
  modal.classList.toggle('over', over);
  box.replaceChildren(...buttons.map(([text, run, primary]) => {
    const b = document.createElement('button');
    b.textContent = text;
    if (primary) b.className = 'primary';
    b.onclick = run;
    return b;
  }));
  modal.hidden = false;
}
const hide = () => { modal.hidden = true; };

function help(): void {
  show(
    `<h2>Nasıl oynanır</h2><ul><li>Parçayı sürükle, sığdığı herhangi bir yere bırak. Renklerin uyması gerekmez.</li><li>Döndürmek için parçaya <b>dokun</b>. Döndürülmüş parça <b>yarım puan</b> verir, ilk haline çevirirsen tam puan.</li><li>Aynı renkten <b>${BURST} üçgen</b> birleşince patlar ve yerleri açılır.</li><li>Art arda patlatırsan serin büyür, her patlama daha çok puan verir.</li><li>Hiçbir parça sığmayınca tur biter.</li></ul>`,
    [['Başla', () => { localStorage.setItem(HELP_KEY, '1'); hide(); }, true]],
  );
}

function menu(): void {
  if (ended) return;
  show('<h2>Hızlı tahta</h2><p class="muted">Sheqil denemesi</p>', [
    ['Devam et', hide, true],
    ['Baştan başla', () => start()],
    [sound.isMuted() ? 'Sesi aç' : 'Sesi kapat', () => { sound.toggle(); menu(); }],
    [sound.hasMusic() ? 'Müziği kapat' : 'Müziği aç', () => { sound.toggleMusic(); menu(); }],
    ['Nasıl oynanır', help],
  ]);
}
$('#btn-menu').onclick = menu;
modal.addEventListener('click', (e) => { if (e.target === modal && !ended) hide(); });

// ---------------------------------------------------------------- dragging

interface Drag { slot: number; id: number; spots: Spot[]; sx: number; sy: number; x: number; y: number; moved: boolean; touch: boolean; cx: number; cy: number }
let drag: Drag | null = null;
/** Turns of each slot's piece, for the rising notes. */
const turns = [0, 0, 0];

function dropGhost(): void {
  ghost = null;
  dragEl.classList.remove('snapped');
}

function cancelDrag(): void {
  if (!drag) return;
  slotEls[drag.slot].classList.remove('lifted', 'pressed');
  dragEl.hidden = true;
  drag = null;
  dropGhost();
  redraw();
}

/** The nearest spot whose piece middle is close to a point of the page. */
function nearest(p: Piece, spots: Spot[], px: number, py: number, reach: number): Spot | null {
  const m = pieceTris(p);
  const r = canvas.getBoundingClientRect();
  const wx = (px - r.left - ox) / unit - m.cx, wy = (py - r.top - oy) / unit - m.cy;
  let out: Spot | null = null, bd = reach;
  for (const s of spots) {
    const d = Math.hypot(s.x - wx, s.y - wy);
    if (d < bd) { bd = d; out = s; }
  }
  return out;
}

/** Turn a piece one step, in the tray or in the air. */
function turn(slot: number): void {
  if (ended || !game.tray[slot]) return;
  const was = isTurned(game.tray[slot]!);
  const p = game.turn(slot);
  const half = isTurned(p);
  sound.turn(turns[slot]++);
  buzz(5);
  drawTray();
  if (was && !half) { sound.whole(); replay(slotEls[slot], 'whole'); }
  if (half && !localStorage.getItem(HALF_KEY)) {
    localStorage.setItem(HALF_KEY, '1');
    fx.headline({ ...boardTop, text: 'Döndürünce yarım puan', from: performance.now(), size: 26, life: 2200, color: PAPER });
    redraw();
  }
  const held = drag?.slot === slot && drag.moved;
  if (held) {
    drag!.spots = game.spots(p);
    liftPiece(p);
    // same place, new shape: look for a spot again
    dropGhost();
    follow();
  }
  if (!calm.matches) (held ? dragCanvas : slotEls[slot].querySelector('canvas')!).animate([{ transform: 'rotate(-60deg)' }, { transform: 'rotate(6deg)', offset: 0.7 }, { transform: 'none' }], { duration: 170, easing: 'ease-out' });
}

function liftPiece(p: Piece): void {
  const m = pieceTris(p);
  const w = m.w * unit + 8, h = m.h * unit + 8;
  dragCanvas.style.width = `${w}px`;
  dragCanvas.style.height = `${h}px`;
  drawPiece(dragCanvas, p, w, h, unit);
  dragEl.classList.toggle('half', isTurned(p));
  drag!.cx = w / 2;
  drag!.cy = h / 2;
}

function follow(): void {
  const d = drag!;
  const p = game.tray[d.slot]!;
  // a finger would cover the piece, so it floats above it
  const x = d.x, y = d.y - (d.touch ? d.cy + 34 : 0);
  dragEl.style.transform = `translate(${x - d.cx}px, ${y - d.cy}px)`;
  const s = nearest(p, d.spots, x, y, 1.25);
  if (s !== (ghost?.spot ?? null)) {
    dropGhost();
    if (s) {
      ghost = { piece: p, spot: s, out: game.preview(p, s.keys), at: performance.now() };
      dragEl.classList.add('snapped');
    }
  }
  redraw();
}

function moveDrag(e: PointerEvent): void {
  const d = drag!;
  d.x = e.clientX;
  d.y = e.clientY;
  if (!d.moved) {
    if (Math.hypot(d.x - d.sx, d.y - d.sy) < 8) return;
    d.moved = true;
    liftPiece(game.tray[d.slot]!);
    dragEl.hidden = false;
    slotEls[d.slot].classList.add('lifted');
  }
  follow();
}

// drag to place, tap to turn
slotEls.forEach((el, slot) => {
  el.addEventListener('pointerdown', (e) => {
    if (drag || ended || !modal.hidden || e.button) return;
    const p = game.tray[slot];
    if (!p) return;
    e.preventDefault();
    drag = { slot, id: e.pointerId, spots: game.spots(p), sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false, touch: e.pointerType !== 'mouse', cx: 0, cy: 0 };
    el.setPointerCapture(e.pointerId);
    el.classList.add('pressed');
  });
  el.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    moveDrag(e);
    // a second mouse button arrives as a move of the same pointer
    if (e.button === 2 && e.buttons & 2 && drag.moved) turn(slot);
  });
  el.addEventListener('pointerup', (e) => {
    if (drag?.id !== e.pointerId) return;
    const { moved } = drag;
    const g = ghost;
    cancelDrag();
    if (g) commit(slot, g.spot); else if (!moved) turn(slot);
  });
  el.addEventListener('pointercancel', (e) => { if (drag?.id === e.pointerId) cancelDrag(); });
  // keyboard: Enter or Space turns the piece
  el.addEventListener('click', (e) => { if (e.detail === 0 && modal.hidden) turn(slot); });
});
// while a piece is held: a second finger, the right button, the wheel or R turns it
window.addEventListener('pointerdown', (e) => { if (drag?.moved && e.pointerId !== drag.id) turn(drag.slot); });
window.addEventListener('keydown', (e) => { if (drag?.moved && !e.repeat && e.key.toLowerCase() === 'r') turn(drag.slot); });
let wheelAt = 0;
window.addEventListener('wheel', (e) => {
  if (!drag?.moved || Math.abs(e.deltaY) < 4 || e.timeStamp - wheelAt < 130) return;
  wheelAt = e.timeStamp;
  turn(drag.slot);
}, { passive: true });

document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());
window.addEventListener('resize', layoutBoard);
new ResizeObserver(layoutBoard).observe(stage);

usePalette('tri');
start();
void document.fonts?.ready.then(layoutBoard);
if (!localStorage.getItem(HELP_KEY)) help();

// for the automatic checks
Object.assign(window, {
  hizli: {
    get game() { return game; },
    start,
    commit,
    middle: (slot: number, s: Spot) => { const m = pieceTris(game.tray[slot]!); const r = canvas.getBoundingClientRect(); return { x: r.left + X(s.x + m.cx), y: r.top + Y(s.y + m.cy), h: m.h * unit }; },
  },
});
