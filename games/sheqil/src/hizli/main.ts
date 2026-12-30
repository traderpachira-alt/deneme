// The fast trial's page: one endless round against your own record. Rules are in rules.ts.
import { sfx } from '../audio';
import { COLORS } from '../tiles';
import { PAPER, palette, usePalette } from '../palette';
import { randomSeed } from '../rng';
import { BOARD, BURST, FastGame, cellAt, type Outcome, type Piece, type Spot } from './rules';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const BEST_KEY = 'sheqil.hizli.best';
const HELP_KEY = 'sheqil.hizli.help';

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

interface Pt { x: number; y: number }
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

/** Triangles with rounded corners; joined triangles of one colour are drawn as one shape, so groups read at a glance. */
function paint(c: CanvasRenderingContext2D, tris: Tri[], at: (t: Tri) => { s: number; alpha: number }, toX: (x: number) => number, toY: (y: number) => number, u: number): void {
  const has = new Map(tris.map((t) => [t.k, t]));
  const done = new Set<Tri>();
  for (const t0 of tris) {
    if (done.has(t0)) continue;
    const { s, alpha } = at(t0);
    const group = [t0];
    done.add(t0);
    // a triangle that is moving or see-through is drawn apart from its neighbours
    if (s === 1) for (const t of group) for (const k of t.nb) {
      const o = k ? has.get(k) : undefined;
      if (!o || done.has(o) || o.color !== t0.color) continue;
      const q = at(o);
      if (q.s !== 1 || q.alpha !== alpha) continue;
      done.add(o);
      group.push(o);
    }
    if (s <= 0 || alpha <= 0) continue;
    c.globalAlpha = alpha;
    c.fillStyle = colorOf(t0.color);
    c.beginPath();
    for (const loop of outline(group)) {
      const pts = shrink(loop, GAP).map((p) => ({ x: toX(t0.x + (p.x - t0.x) * s), y: toY(t0.y + (p.y - t0.y) * s) }));
      const n = pts.length;
      c.moveTo((pts[n - 1].x + pts[0].x) / 2, (pts[n - 1].y + pts[0].y) / 2);
      pts.forEach((p, i) => c.arcTo(p.x, p.y, pts[(i + 1) % n].x, pts[(i + 1) % n].y, 0.17 * u * s));
      c.closePath();
    }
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
  paint(x, m.tris, () => ({ s: 1, alpha: 1 }), (v) => w / 2 + (v - m.cx) * u, (v) => h / 2 + (v - m.cy) * u, u);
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
    el.classList.toggle('nofit', !game.fits(p));
  });
}

// what is moving right now
interface Leaving { tri: Tri; from: number }
interface Bit { x: number; y: number; vx: number; vy: number; r: number; color: string; from: number }
interface Pop { x: number; y: number; text: string; from: number; big: boolean }
let leaving: Leaving[] = [];
let bits: Bit[] = [];
let pops: Pop[] = [];
let landed = new Map<string, number>();
let fading = 0;
let ghost: { piece: Piece; spot: Spot; out: Outcome } | null = null;
let raf = 0;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const LEAVE = 260;
const LAND = 150;
const BIT_LIFE = 480;
const POP_LIFE = 800;

const X = (x: number) => ox + x * unit;
const Y = (y: number) => oy + y * unit;

function plate(): void {
  // the board itself: one quiet shape without cells
  const r = HALF_W + 0.32;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3, b = ((i + 1) * Math.PI) / 3;
    const p = { x: X(r * Math.cos(a)), y: Y(r * Math.sin(a)) }, q = { x: X(r * Math.cos(b)), y: Y(r * Math.sin(b)) };
    if (!i) { const z = (5 * Math.PI) / 3; ctx.moveTo((p.x + X(r * Math.cos(z))) / 2, (p.y + Y(r * Math.sin(z))) / 2); }
    ctx.arcTo(p.x, p.y, q.x, q.y, unit * 0.7);
  }
  ctx.closePath();
  ctx.fillStyle = palette().deep;
  ctx.fill();
}

function frame(now: number): void {
  raf = 0;
  ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
  plate();
  const fade = fading ? Math.min(1, (now - fading) / 700) : 0;
  const tris = [...game.board].map(([k, c]) => triOf(k, c));
  const g = ghost;
  const burst = new Set(g?.out.groups.flatMap((x) => x.keys));
  if (g) g.spot.keys.forEach((k, i) => tris.push(triOf(k, g.piece.cells[i].color)));
  const ghostKeys = new Set(g?.spot.keys);
  paint(ctx, tris, (t) => {
    const l = landed.get(t.k);
    const p = l === undefined ? 1 : Math.min(1, (now - l) / LAND);
    return { s: p < 1 ? 0.8 + 0.2 * p : 1, alpha: (ghostKeys.has(t.k) && !burst.has(t.k) ? 0.6 : 1) * (1 - 0.65 * fade) };
  }, X, Y, unit);
  // triangles that would burst light up
  if (burst.size) {
    const lit = tris.filter((t) => burst.has(t.k));
    ctx.fillStyle = PAPER;
    ctx.globalAlpha = 0.42;
    ctx.beginPath();
    for (const t of lit) {
      t.poly.forEach((p, i) => {
        const x = X(t.x + (p.x - t.x) * 0.5), y = Y(t.y + (p.y - t.y) * 0.5);
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      });
      ctx.closePath();
    }
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  leaving = leaving.filter((l) => now - l.from < LEAVE);
  for (const l of leaving) {
    const p = Math.max(0, (now - l.from) / LEAVE);
    const s = p < 0.3 ? 1 + 0.4 * p : 1.12 * (1 - (p - 0.3) / 0.7);
    paint(ctx, [l.tri], () => ({ s, alpha: 1 }), X, Y, unit);
  }
  bits = bits.filter((b) => now - b.from < BIT_LIFE);
  for (const b of bits) {
    const t = (now - b.from) / BIT_LIFE;
    if (t < 0) continue;
    ctx.globalAlpha = 1 - t;
    ctx.fillStyle = b.color;
    const x = b.x + b.vx * t, y = b.y + b.vy * t + 40 * t * t, r = b.r * (1 - 0.5 * t);
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
  pops = pops.filter((p) => now - p.from < POP_LIFE);
  for (const p of pops) {
    const t = (now - p.from) / POP_LIFE;
    ctx.globalAlpha = t < 0.7 ? 1 : (1 - t) / 0.3;
    ctx.font = `800 ${p.big ? 40 : 30}px Gabarito, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 7;
    ctx.strokeStyle = palette().deep;
    const y = p.y - 26 * (1 - (1 - t) ** 3);
    ctx.strokeText(p.text, p.x, y);
    ctx.fillStyle = PAPER;
    ctx.fillText(p.text, p.x, y);
    ctx.globalAlpha = 1;
  }
  for (const [k, at] of landed) if (now - at > LAND) landed.delete(k);
  if (leaving.length || bits.length || pops.length || landed.size || (fading && fade < 1)) redraw();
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
  drawTray();
  redraw();
}

// ---------------------------------------------------------------- a move

function commit(slot: number, spot: Spot): void {
  const p = game.tray[slot]!;
  const before = new Map(game.board);
  spot.keys.forEach((k, i) => before.set(k, p.cells[i].color));
  const out = game.play(slot, spot.keys);
  const now = performance.now();
  if (!startedAt) startedAt = now;
  sfx.place();
  if (!calm.matches) for (const k of spot.keys) if (game.board.has(k)) landed.set(k, now);
  out.groups.forEach((g, gi) => {
    let sx = 0, sy = 0;
    g.keys.forEach((k, i) => {
      const t = triOf(k, before.get(k)!);
      sx += X(t.x); sy += Y(t.y);
      if (calm.matches) return;
      leaving.push({ tri: t, from: now + i * 14 });
      for (let j = 0; j < 4; j++) {
        const a = Math.random() * Math.PI * 2, v = 30 + Math.random() * 55;
        bits.push({ x: X(t.x), y: Y(t.y), vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 2 + Math.random() * 3, color: colorOf(t.color), from: now + 90 + i * 14 });
      }
    });
    pops.push({ x: sx / g.keys.length, y: sy / g.keys.length, text: `+${g.points}`, from: now, big: g.points >= 36 });
    sfx.region(g.color, g.keys.length, gi);
  });
  if (out.groups.length) {
    sfx.clear(out.groups.reduce((a, g) => a + g.keys.length, 0));
    const s = $('#score');
    s.classList.remove('pop');
    void s.offsetWidth;
    s.classList.add('pop');
  }
  hud();
  drawTray();
  const el = slotEls[slot];
  el.classList.remove('arrive');
  void el.offsetWidth;
  el.classList.add('arrive');
  redraw();
  if (game.over) finish();
}

function hud(): void {
  $('#score').textContent = String(game.score);
  const st = $('#streak');
  st.hidden = game.streak < 2;
  st.textContent = `Seri ${game.streak}`;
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
  leaving = []; bits = []; pops = []; landed = new Map();
  dropGhost();
  modal.hidden = true;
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
    if (record && bestAtStart) sfx.fanfare(); else sfx.fail();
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
    `<h2>Nasıl oynanır</h2><ul><li>Parçayı sürükle, sığdığı herhangi bir yere bırak. Renklerin uyması gerekmez.</li><li>Aynı renkten <b>${BURST} üçgen</b> birleşince patlar ve yerleri açılır.</li><li>Art arda patlatırsan serin büyür, her patlama daha çok puan verir.</li><li>Hiçbir parça sığmayınca tur biter.</li></ul>`,
    [['Başla', () => { localStorage.setItem(HELP_KEY, '1'); hide(); }, true]],
  );
}

function menu(): void {
  if (ended) return;
  show('<h2>Hızlı tahta</h2><p class="muted">Sheqil denemesi</p>', [
    ['Devam et', hide, true],
    ['Baştan başla', () => start()],
    [sfx.isMuted() ? 'Sesi aç' : 'Sesi kapat', () => { sfx.toggle(); menu(); }],
    ['Nasıl oynanır', help],
  ]);
}
$('#btn-menu').onclick = menu;
modal.addEventListener('click', (e) => { if (e.target === modal && !ended) hide(); });

// ---------------------------------------------------------------- dragging

interface Drag { slot: number; id: number; spots: Spot[]; sx: number; sy: number; moved: boolean; touch: boolean; cx: number; cy: number }
let drag: Drag | null = null;
let selected = -1;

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

function select(slot: number): void {
  selected = selected === slot ? -1 : slot;
  slotEls.forEach((e, i) => e.classList.toggle('selected', i === selected));
}

function moveDrag(e: PointerEvent): void {
  const d = drag!;
  const p = game.tray[d.slot]!;
  if (!d.moved) {
    if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
    d.moved = true;
    const m = pieceTris(p);
    const w = m.w * unit + 8, h = m.h * unit + 8;
    dragCanvas.style.width = `${w}px`;
    dragCanvas.style.height = `${h}px`;
    drawPiece(dragCanvas, p, w, h, unit);
    d.cx = w / 2;
    d.cy = h / 2;
    dragEl.hidden = false;
    slotEls[d.slot].classList.add('lifted');
  }
  // a finger would cover the piece, so it floats above it
  const x = e.clientX, y = e.clientY - (d.touch ? d.cy + 34 : 0);
  dragEl.style.transform = `translate(${x - d.cx}px, ${y - d.cy}px)`;
  const s = nearest(p, d.spots, x, y, 1.25);
  if (s === (ghost?.spot ?? null)) return;
  dropGhost();
  if (s) {
    ghost = { piece: p, spot: s, out: game.preview(p, s.keys) };
    dragEl.classList.add('snapped');
    sfx.snap();
  }
  redraw();
}

slotEls.forEach((el, slot) => {
  el.addEventListener('pointerdown', (e) => {
    if (drag || ended || !modal.hidden || e.button) return;
    const p = game.tray[slot];
    if (!p) return;
    e.preventDefault();
    drag = { slot, id: e.pointerId, spots: game.spots(p), sx: e.clientX, sy: e.clientY, moved: false, touch: e.pointerType !== 'mouse', cx: 0, cy: 0 };
    el.setPointerCapture(e.pointerId);
    el.classList.add('pressed');
    sfx.select();
  });
  el.addEventListener('pointermove', (e) => { if (drag?.id === e.pointerId) moveDrag(e); });
  el.addEventListener('pointerup', (e) => {
    if (drag?.id !== e.pointerId) return;
    const { moved } = drag;
    const g = ghost;
    cancelDrag();
    if (g) { selected = -1; slotEls.forEach((s) => s.classList.remove('selected')); commit(slot, g.spot); } else if (!moved) select(slot);
  });
  el.addEventListener('pointercancel', (e) => { if (drag?.id === e.pointerId) cancelDrag(); });
  // keyboard: Enter or Space picks the piece
  el.addEventListener('click', (e) => { if (e.detail === 0 && !ended) select(slot); });
});

// tap a piece, then tap the board
canvas.addEventListener('pointerup', (e) => {
  if (selected < 0 || ended || !modal.hidden) return;
  const p = game.tray[selected]!;
  const s = nearest(p, game.spots(p), e.clientX, e.clientY, 2);
  if (!s) { sfx.invalid(); return; }
  const slot = selected;
  select(slot);
  commit(slot, s);
});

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
