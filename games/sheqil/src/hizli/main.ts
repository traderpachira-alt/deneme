// The game's page: one endless round against your own record. Rules are in rules.ts.
import { sound } from './sound';
import { drawPiece, paint, paintJoker, pieceTris, sizeCanvas, trace, triOf, type Map2, type Tri } from './draw';
import { GOLD, PAPER, palette, usePalette } from '../palette';
import { randomSeed } from '../rng';
import { Effects, type Pt } from './effects';
import { look, refresh } from './update';
import { version } from '../../game.json';
import { $, button, closeSheet, helpBody, ICON, openSheet, sheetOpen, sureButton, tools } from './ui';
import { LineGame } from './lines';
import { BOARD, FastGame, cellAt, isTurned, type Outcome, type Piece, type Spot } from './rules';

/** sira.html, the trial where full rows burst instead of colours. It keeps its own record. */
const ROWS = document.body.dataset.rules === 'sira';
const newGame = (seed: string): FastGame => (ROWS ? new LineGame(seed) : new FastGame(seed));
const BEST_KEY = ROWS ? 'sheqil.sira.best1' : 'sheqil.hizli.best4'; // 4: turned pieces score half
const HELP_KEY = ROWS ? 'sheqil.sira.help1' : 'sheqil.hizli.help4'; // 4: jokers
/** Set once the player has been told on the board what turning costs. */
const HALF_KEY = 'sheqil.hizli.half';

const stage = $('#stage');
const canvas = $<HTMLCanvasElement>('#board');
const ctx = canvas.getContext('2d')!;
const slotEls = [...document.querySelectorAll<HTMLButtonElement>('.slot')];
const jokerEl = $('#joker');
/** The joker's place among the slots, for dragging and playing it. */
const JOKER = slotEls.length;
const holder = (slot: number): HTMLElement => slotEls[slot] ?? jokerEl;
const dragEl = $('#drag');
const dragCanvas = dragEl.querySelector('canvas')!;

let game: FastGame;
let best = Number(localStorage.getItem(BEST_KEY)) || 0;
let bestAtStart = best;
let ended = false;
let endTimer = 0;
/** On the first screen the board plays by itself behind the logo: no sound, no points. */
let demo = true;
/** The round left for the first screen, to come back to. */
let held: { game: FastGame; bestAtStart: number } | null = null;

// ---------------------------------------------------------------- drawing

/** Pixels per world unit, and where the board's centre is, in CSS px of the board canvas. */
let unit = 20;
let ox = 0;
let oy = 0;
const xs = BOARD.flatMap((c) => c.poly.map((p) => p.x));
const ys = BOARD.flatMap((c) => c.poly.map((p) => p.y));
const HALF_W = Math.max(...xs);
const HALF_H = Math.max(...ys);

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

function drawJoker(): void {
  const c = jokerEl.querySelector('canvas')!;
  const w = c.clientWidth, h = c.clientHeight, u = w / 3.1;
  paintJoker(sizeCanvas(c, w, h), w / 2, h / 2 + u * 0.32, u);
  jokerEl.querySelector('b')!.textContent = String(game.jokers);
  jokerEl.querySelector('span')!.textContent = `${game.nextJoker} puanda`;
  jokerEl.setAttribute('aria-label', `Joker, elinde ${game.jokers} tane. Sıradaki ${game.nextJoker} puanda`);
  jokerEl.classList.toggle('none', !game.jokers);
  jokerEl.classList.toggle('call', game.stuck && !game.over);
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
  const w = stage.clientWidth;
  sizeCanvas(canvas, w, stage.clientHeight);
  const portrait = innerHeight >= innerWidth;
  const rect = (q: string) => $(q).getBoundingClientRect();
  // offsets, not rects: the panel may still be sliding in
  const brand = $('.brand'), panel = $('.home-panel');
  const left = portrait ? 0 : demo ? $('#home').offsetWidth : rect('.side').right;
  const top = !portrait ? 0 : demo ? brand.offsetTop + brand.offsetHeight + 4 : rect('.hud').bottom + 6;
  const h = portrait && demo ? panel.offsetTop : stage.clientHeight;
  const pad = portrait ? 12 : 16;
  unit = Math.min((w - left - pad * 2) / (HALF_W * 2 + 0.64), (h - top - pad * 2) / (HALF_H * 2 + 0.56));
  ox = left + (w - left) / 2;
  oy = top + (h - top) / 2;
  const score = $('#score').getBoundingClientRect(), r = canvas.getBoundingClientRect();
  fx.target = { x: score.left - r.left + (portrait ? score.width : Math.min(score.width, 60)) / 2, y: score.top - r.top + score.height / 2 };
  boardTop = { y: portrait ? Math.max(top + 24, oy - HALF_H * unit - 30) : oy - HALF_H * unit * 0.6, x: ox };
  if (!demo) { drawTray(); drawJoker(); }
  redraw();
}

// ---------------------------------------------------------------- a move

/** Headlines sit above the board where there is room, so they do not cover the next move. */
let boardTop: Pt = { x: 0, y: 0 };
const PRAISE = ['Güzel!', 'Harika!', 'Muhteşem!', 'İnanılmaz!'];
/** How good a burst was, 0-4: its size, extra groups and the streak. Only for show; points come from the rules. */
function praise(tiles: number, groups: number, streak: number): number {
  // a single full row is the ordinary case, whatever its length
  const q = (ROWS ? 5 + groups - 1 : tiles) + 3 * (groups - 1) + Math.min(6, streak - 1);
  return q >= 13 ? 4 : q >= 10 ? 3 : q >= 8 ? 2 : q >= 6 ? 1 : 0;
}

/** Android only; iOS Safari has no vibration for web pages. */
const buzz = (pattern: number | number[]) => { if (!demo && !sound.isMuted()) navigator.vibrate?.(pattern); };

function commit(slot: number, spot: Spot): void {
  const free = slot === JOKER;
  const p = free ? game.joker(spot.keys[0]) : game.tray[slot]!;
  const earned = game.earned;
  const before = new Map(game.board);
  spot.keys.forEach((k, i) => before.set(k, p.cells[i].color));
  const hadRecord = bestAtStart > 0 && game.score > bestAtStart;
  const out = free ? game.playJoker(spot.keys[0]) : game.play(slot, spot.keys);
  const now = performance.now();
  const move = !calm.matches;
  const mid = (keys: string[]): Pt => {
    const c = keys.map(cellAt);
    return { x: c.reduce((a, q) => a + q.x, 0) / c.length, y: c.reduce((a, q) => a + q.y, 0) / c.length };
  };
  const drop = mid(spot.keys);
  const pan = Math.max(-0.6, Math.min(0.6, drop.x / HALF_W));
  if (!demo) sound.place(spot.keys.length, pan);
  buzz(8);
  const stay = spot.keys.filter((k) => game.board.has(k));
  if (move) {
    if (stay.length) landings.push({ keys: stay, mid: mid(stay), from: now });
    if (!out.groups.length) fx.thump(X(drop.x), Y(drop.y), unit, now);
    for (const keys of game.near(stay)) glints.push({ keys, from: now + LAND });
  }

  let arrive = now;
  const tiles = new Set(out.groups.flatMap((g) => g.keys)).size;
  const gone = new Set<string>();
  const few = tiles > 14 ? 4 : 7;
  for (const g of out.groups) {
    const c = mid(g.keys);
    const px = { x: X(c.x), y: Y(c.y) };
    if (move) {
      // a triangle where two rows cross goes once
      const order = g.keys.filter((k) => !gone.has(k)).map((k) => triOf(k, before.get(k)!)).sort((a, b) => Math.hypot(a.x - drop.x, a.y - drop.y) - Math.hypot(b.x - drop.x, b.y - drop.y));
      order.forEach((tri, i) => {
        gone.add(tri.k);
        const from = now + HOLD + i * STEP;
        const d = Math.hypot(tri.x - c.x, tri.y - c.y) || 1;
        leaving.push({ tri, from, turn: (i % 2 ? 1 : -1) * 0.9 });
        fx.pop(X(tri.x), Y(tri.y), unit, tri.color, from + 30, { x: (tri.x - c.x) / d, y: (tri.y - c.y) / d }, few);
      });
      fx.blast(px.x, px.y, unit, g.color, out.half ? g.keys.length / 2 : g.keys.length, now + HOLD);
      if (!demo) arrive = fx.orbit(order.slice(0, out.half ? Math.ceil(order.length / 2) : undefined).map((t) => ({ x: X(t.x), y: Y(t.y) })), g.color, now + HOLD + 130);
    }
    if (!demo) fx.text({ ...px, text: `+${out.half && move ? g.whole : g.points}`, half: out.half && move ? `+${g.points}` : undefined, from: now + (move ? HOLD : 0), size: g.points >= 36 ? 42 : 30, life: out.half ? 1150 : 800, color: PAPER, rise: move ? 30 : 1 });
  }
  const won = game.earned > earned;
  if (tiles && !demo) {
    const level = praise(tiles, out.groups.length, game.streak);
    const beat = bestAtStart > 0 && !hadRecord && game.score > bestAtStart;
    const clean = !game.board.size;
    sound.burst(game.streak, tiles, level, pan, HOLD / 1000);
    buzz(level > 1 ? [18, 30, 26] : 18);
    if (move && level > 1 && !out.half) {
      fx.addRays(X(drop.x), Y(drop.y), unit * (7 + level * 1.5), GOLD, now + HOLD);
      fx.shake(Math.min(6, 1 + level * 1.2), now + HOLD);
    }
    const word = beat ? 'Yeni rekor!' : clean ? 'Tertemiz!' : won ? 'Joker kazandın!' : level ? PRAISE[level - 1] : '';
    if (word) fx.headline({ ...boardTop, text: word, from: now + HOLD + 60, size: beat || (level > 2 && !won) ? 46 : 38, life: beat || won ? 1500 : 950, color: beat || clean || won || level > 1 ? GOLD : PAPER });
    if (beat || clean) {
      if (move) fx.confetti(canvas.clientWidth, unit, now + 150);
      sound.celebrate();
    }
  }
  if (demo) { redraw(); return; }
  setHeat(game.streak, now);
  sound.setHeat(game.streak < 2 ? 0 : Math.min(1, game.streak / 6));
  tally = { from: shown, to: game.score, at: arrive };
  hud(tiles > 0);
  drawTray();
  drawJoker();
  jokerEl.classList.remove('won');
  if (won) {
    sound.whole();
    if (!game.stuck) replay(jokerEl, 'won');
  }
  if (!free) {
    turns[slot] = 0;
    slotEls[slot].classList.remove('whole');
    replay(slotEls[slot], 'arrive');
  }
  // nothing fits any more, but a joker still does
  if (game.stuck && !game.over) {
    const { moves } = game, round = game;
    window.setTimeout(() => {
      if (demo || game !== round || game.moves !== moves) return;
      fx.headline({ ...boardTop, text: 'Jokerini kullan!', from: performance.now(), size: 38, life: 2000, color: GOLD });
      redraw();
    }, tiles ? 1400 : 250);
  }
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
  $('.hud').classList.toggle('beaten', beaten);
  $('.hud').classList.toggle('first', !bestAtStart);
  $('#record').textContent = String(beaten ? game.score : bestAtStart);
  // the streak takes the place of the small label
  const note = $('#record-note');
  note.hidden = !st.hidden;
  note.textContent = !bestAtStart ? 'İlk tur' : beaten ? 'Yeni rekor' : 'Rekor';
  $('#record-fill').style.width = bestAtStart ? `${Math.min(100, (game.score / bestAtStart) * 100)}%` : '0';
}

/** Show a round on a still board: a new one, one that was left, or the one that plays by itself. */
function view(round: FastGame, screen: 'home' | 'play'): void {
  clearTimeout(endTimer);
  clearTimeout(demoTimer);
  cancelDrag();
  game = round;
  demo = screen === 'home';
  document.body.dataset.screen = screen;
  ended = false;
  fading = 0;
  leaving = []; landings = []; glints = [];
  turns.fill(0);
  fx.clear();
  heat = { from: 0, to: 0, at: 0 };
  intro = calm.matches ? 0 : performance.now();
  shown = demo ? 0 : round.score;
  tally = { from: shown, to: shown, at: 0 };
  $('#score').textContent = String(shown);
  closeSheet();
  sound.far(demo);
  if (!demo) {
    setHeat(round.streak, performance.now());
    hud();
  }
  sound.setHeat(demo || round.streak < 2 ? 0 : Math.min(1, round.streak / 6));
  layoutBoard();
}

function start(seed = randomSeed()): void {
  held = null;
  bestAtStart = best;
  view(newGame(seed), 'play');
}

/** The play button: a new round, after the rules if they were never seen. */
function play(): void {
  const go = () => { start(); sound.go(); };
  if (localStorage.getItem(HELP_KEY)) go(); else help(go, 'Başla');
}

function finish(): void {
  ended = true;
  const { score, moves, bestStreak, burstTiles } = game;
  const record = score > bestAtStart;
  if (record) {
    best = score;
    localStorage.setItem(BEST_KEY, String(best));
  }
  fading = performance.now() + 350;
  redraw();
  endTimer = window.setTimeout(() => {
    if (record && bestAtStart) sound.celebrate(); else sound.over();
    sound.far(true);
    const short = bestAtStart - score;
    const line = record ? (bestAtStart ? `Eski rekorun ${bestAtStart} idi` : 'İlk rekorun bu') : short ? `Rekora ${short} puan kaldı` : score ? 'Rekorunu yakaladın' : 'İlk rekorun seni bekliyor';
    const fact = (n: number, name: string) => `<div><b>${n}</b><span>${name}</span></div>`;
    openSheet(
      `over${record ? ' won' : ''}`,
      [`<div class="over-head">${record && bestAtStart ? ICON.crown : ''}<h2>${record && bestAtStart ? 'Yeni rekor!' : 'Yer kalmadı'}</h2></div><b class="over-score">${score}</b><p class="over-line">${line}</p><div class="facts">${fact(moves, 'Hamle')}${fact(bestStreak, 'En uzun seri')}${fact(burstTiles, 'Patlayan üçgen')}</div>`],
      [button('Ana ekran', ICON.home, goHome, 'square'), button('Tekrar oyna', ICON.again, () => { if (refresh()) return; start(); sound.go(); }, 'primary')],
      null,
    );
    runUp($('.over-score'), score);
  }, 1050);
}

/** A number that runs up to its value. */
function runUp(el: HTMLElement, to: number): void {
  if (calm.matches || document.hidden) return;
  const from = performance.now();
  const step = (now: number) => {
    const p = ramp(now, from, 700);
    el.textContent = String(Math.round(to * (1 - (1 - p) ** 3)));
    if (p < 1 && el.isConnected) requestAnimationFrame(step);
  };
  step(from);
}

// ---------------------------------------------------------------- first screen, pause, help

function help(then: () => void, label = 'Tamam'): void {
  const done = () => { localStorage.setItem(HELP_KEY, '1'); closeSheet(); then(); };
  openSheet('help', ['<h2>Nasıl oynanır</h2>', helpBody(ROWS)], [button(label, '', done, 'primary')], done);
}

function pause(): void {
  if (ended || demo) return;
  cancelDrag();
  openSheet(
    'pause',
    ['<h2>Duraklatıldı</h2>', tools(() => help(pause))],
    [
      sureButton('Yeniden başla', 'Emin misin?', ICON.again, () => { start(); sound.go(); }),
      button('Ana ekran', ICON.home, goHome),
      button('Devam et', ICON.play, closeSheet, 'primary'),
    ],
    closeSheet,
  );
}
$('#btn-menu').onclick = pause;

function goHome(): void {
  held = !ended && !demo && game.moves ? { game, bestAtStart } : null;
  $('#home-best').innerHTML = best ? `${ICON.crown}<b>${best}</b><span>Rekor</span>` : `<p>${ROWS ? 'Bir sırayı baştan sona doldur, patlat.' : 'Aynı renkten dört üçgeni birleştir, patlat.'}</p>`;
  $('#home-actions').replaceChildren(...(held
    ? [button('Devam et', ICON.play, resume, 'primary'), sureButton('Yeni oyun', 'Emin misin?', ICON.again, play)]
    : [button('Oyna', ICON.play, play, 'primary')]));
  view(newGame(randomSeed()), 'home');
  // without motion: a still picture of a round
  if (calm.matches) for (let i = 0; i < 9; i++) demoMove();
  else demoTimer = window.setTimeout(demoStep, 900);
  if (!held) refresh();
}

function resume(): void {
  const h = held!;
  held = null;
  bestAtStart = h.bestAtStart;
  view(h.game, 'play');
}

let demoTimer = 0;
/** The best of some random moves: bursts first, then big pieces. */
function demoMove(): void {
  let pick: { slot: number; p: Piece; spot: Spot; v: number } | null = null;
  for (let i = 0; i < 24; i++) {
    const slot = Math.floor(Math.random() * 3);
    const p = game.turn(slot);
    const spots = game.spots(p);
    if (!spots.length) continue;
    const spot = spots[Math.floor(Math.random() * spots.length)];
    const v = game.preview(p, spot.keys).groups.length * 10 + p.cells.length;
    if (!pick || v > pick.v) pick = { slot, p, spot, v };
  }
  if (!pick) return;
  game.tray[pick.slot] = pick.p;
  commit(pick.slot, pick.spot);
}
function demoStep(): void {
  if (!demo) return;
  if (!document.hidden && !sheetOpen()) {
    if (game.moves > 40 || game.stuck) view(newGame(randomSeed()), 'home');
    else demoMove();
  }
  demoTimer = window.setTimeout(demoStep, 1150);
}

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
  holder(drag.slot).classList.remove('lifted', 'pressed');
  dragEl.hidden = true;
  drag = null;
  dropGhost();
  redraw();
}

/** The nearest spot whose piece middle is close to a point of the page. */
function nearest(p: Piece | null, spots: Spot[], px: number, py: number, reach: number): Spot | null {
  const m = p ? pieceTris(p) : { cx: 0, cy: 0 };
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

function liftJoker(): void {
  const w = 2.2 * unit + 8, h = 1.91 * unit + 8;
  dragCanvas.style.width = `${w}px`;
  dragCanvas.style.height = `${h}px`;
  paintJoker(sizeCanvas(dragCanvas, w, h), w / 2, 4 + 1.27 * unit, unit);
  dragEl.classList.remove('half');
  drag!.cx = w / 2;
  drag!.cy = h / 2;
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
  // the joker has no colour or direction of its own: both come from the gap it is over
  const own = d.slot === JOKER ? null : game.tray[d.slot]!;
  // a finger would cover the piece, so it floats above it
  const x = d.x, y = d.y - (d.touch ? d.cy + 34 : 0);
  dragEl.style.transform = `translate(${x - d.cx}px, ${y - d.cy}px)`;
  const s = nearest(own, d.spots, x, y, own ? 1.25 : 1.6);
  if (s !== (ghost?.spot ?? null)) {
    dropGhost();
    if (s) {
      const p = own ?? game.joker(s.keys[0]);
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
    if (d.slot === JOKER) liftJoker(); else liftPiece(game.tray[d.slot]!);
    dragEl.hidden = false;
    holder(d.slot).classList.add('lifted');
  }
  follow();
}

/** A tap on the joker says what it is for. */
function tellJoker(): void {
  if (ended) return;
  fx.headline({ ...boardTop, text: game.jokers ? 'Bir boşluğa sürükle' : `Joker ${game.nextJoker} puanda`, from: performance.now(), size: 28, life: 1600, color: PAPER });
  redraw();
}

const tapped = (slot: number): void => { if (slot === JOKER) tellJoker(); else turn(slot); };

// drag to place, tap to turn
[...slotEls, jokerEl].forEach((el, slot) => {
  const tap = () => tapped(slot);
  el.addEventListener('pointerdown', (e) => {
    if (drag || ended || sheetOpen() || e.button) return;
    const p = game.tray[slot];
    if (slot === JOKER ? !game.jokers : !p) { tap(); return; }
    e.preventDefault();
    drag = { slot, id: e.pointerId, spots: p ? game.spots(p) : game.gaps(), sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false, touch: e.pointerType !== 'mouse', cx: 0, cy: 0 };
    el.setPointerCapture(e.pointerId);
    el.classList.add('pressed');
  });
  // keyboard: Enter or Space turns the piece
  el.addEventListener('click', (e) => { if (e.detail === 0 && !sheetOpen()) tap(); });
});
// heard on the window: a click of the right button makes browsers forget which element had the pointer
window.addEventListener('pointermove', (e) => {
  if (drag?.id !== e.pointerId) return;
  moveDrag(e);
  // a second mouse button arrives as a move of the same pointer
  if (e.button === 2 && e.buttons & 2 && drag.moved) turn(drag.slot);
});
window.addEventListener('pointerup', (e) => {
  if (drag?.id !== e.pointerId) return;
  const { moved, slot } = drag;
  const g = ghost;
  cancelDrag();
  if (g) commit(slot, g.spot); else if (!moved) tapped(slot);
});
window.addEventListener('pointercancel', (e) => { if (drag?.id === e.pointerId) cancelDrag(); });
jokerEl.addEventListener('animationend', () => jokerEl.classList.remove('won'));
// while a piece is held: a second finger, the right button, the wheel or R turns it
window.addEventListener('pointerdown', (e) => { if (drag?.moved && e.pointerId !== drag.id) turn(drag.slot); });
window.addEventListener('keydown', (e) => { if (drag?.moved && !e.repeat && e.key.toLowerCase() === 'r') turn(drag.slot); });
let wheelAt = 0;
window.addEventListener('wheel', (e) => {
  if (!drag?.moved || Math.abs(e.deltaY) < 4 || e.timeStamp - wheelAt < 130) return;
  wheelAt = e.timeStamp;
  turn(drag.slot);
}, { passive: true });

// every button answers with the same soft knock
document.addEventListener('click', (e) => { if ((e.target as Element).closest?.('.btn, .tool, .icon-btn')) sound.tap(); });
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());
window.addEventListener('resize', layoutBoard);
new ResizeObserver(layoutBoard).observe(stage);

usePalette('tri');
$('#version').textContent = `${ROWS ? 'Sıra denemesi ' : ''}v${version}`;
$('#home-tools').append(tools(() => help(() => {})));
goHome();
/** Nothing to lose: the first screen, with no round waiting and nothing open. */
const free = () => demo && !held && !sheetOpen();
const lookForUpdate = () => void look(free);
lookForUpdate();
document.addEventListener('visibilitychange', lookForUpdate);
window.addEventListener('pageshow', lookForUpdate);
void document.fonts?.ready.then(layoutBoard);

// for the automatic checks
Object.assign(window, {
  hizli: {
    get game() { return game; },
    start,
    home: goHome,
    commit,
    gap: (s: Spot) => { const r = canvas.getBoundingClientRect(); return { x: r.left + X(s.x), y: r.top + Y(s.y), u: unit }; },
    middle: (slot: number, s: Spot) => { const m = pieceTris(game.tray[slot]!); const r = canvas.getBoundingClientRect(); return { x: r.left + X(s.x + m.cx), y: r.top + Y(s.y + m.cy), h: m.h * unit }; },
  },
});
