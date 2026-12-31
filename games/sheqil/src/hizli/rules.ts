// Rules of the game (index.html), without any drawing: pieces of 2-6 joined triangles can be turned and go
// anywhere they fit by shape, and four or more joined triangles of one colour leave the board. Scores earn jokers: single
// triangles that go into any gap. The round ends when no piece in the tray fits and no joker is left.
import { FIFTH } from './colors';
import { getLayout, type GridCell } from '../grid';
import { makeRng, type Rng } from '../rng';
import { MULTI_BONUS, STREAK_BONUS, STREAK_BONUS_MAX } from '../game';

/** Joined triangles of one colour that burst. */
export const BURST = 4;
/** Groups of at least this many triangles count double. */
export const BIG = 6;
/** One point per slice, as in the 15-level game. */
export const TILE_POINTS = 3;
/** Colours at the start. */
const COLORS = FIFTH;
/** From this score on a fifth colour joins the round. It starts at FIFTH_START of a full share and reaches it in FIFTH_RAMP moves. */
export const FIFTH_AT = 400;
const FIFTH_START = 0.25;
const FIFTH_RAMP = 80;
const RINGS = 2;
/** Share of pieces of 1 to 6 triangles (single ones only come as jokers) up to move HOLD, and from move HOLD + RAMP on. */
const EASY = [0, 3, 4, 2, 0, 0];
const HARD = [0, 1, 2, 4, 3, 1];
const HOLD = 10;
const RAMP = 80;
/** Share of pieces of up to three triangles that are a single colour. More of these empties the board quickly. */
const PLAIN = 0;
/** Between these moves pieces go from two clear blocks of colour to scattered colours. This is what ends rounds. */
const MIX_FROM = 15;
const MIX_FULL = 80;
/** The tray always holds a piece of at most this many triangles, so a round ends on a full board and not on big pieces. */
const SMALL = 2;
/** Score of the first joker, the way from there to the second, and how much longer each next way is. */
const JOKER_FIRST = 100;
const JOKER_GAP = 150;
const JOKER_MORE = 50;
/** Up to this move a new piece is redrawn if otherwise nothing in the tray would fit. */
const SAFE_MOVES = 15;

export interface PieceCell { dx: number; dy: number; color: number }
/** home: how the piece looked when it came. */
export interface Piece { id: number; up: boolean; cells: PieceCell[]; home: string }
export interface Spot { keys: string[]; x: number; y: number }
export interface Group { color: number; keys: string[]; points: number }
export interface Outcome { groups: Group[]; points: number; bonus: number; half: boolean }

const layout = getLayout('tri');
const all = [...layout.cells.values()];
/** The board: a hexagon of 54 triangles. */
export const BOARD: GridCell[] = all.filter((c) => c.ring <= RINGS);
export const cellAt = (k: string): GridCell => layout.cells.get(k)!;
const posKey = (x: number, y: number) => `${Math.round(x * 50)},${Math.round(y * 50)}`;
const byPos = new Map(BOARD.map((c) => [posKey(c.x, c.y), c.k]));
const inner = all.filter((c) => c.ring <= 1);
/** A triangle with its point at the top has two corners below its centre. */
const pointsUp = (c: GridCell) => c.poly.filter((p) => p.y < c.y).length === 1;

/** How many of these cells hang together with the first one. */
function joined(cells: GridCell[]): number {
  const seen = new Set(cells.slice(0, 1));
  for (const a of seen) for (const c of cells) if (a.nb.includes(c.k)) seen.add(c);
  return seen.size;
}

/** A name for how a piece looks, wherever its first triangle is. */
function look(cells: PieceCell[]): string {
  const x = Math.min(...cells.map((c) => c.dx)), y = Math.min(...cells.map((c) => c.dy));
  return cells.map((c) => `${Math.round((c.dx - x) * 20)},${Math.round((c.dy - y) * 20)},${c.color}`).sort().join(' ');
}

/**
 * Does the piece look different from how it came? Then its move scores half. Turning it back, or to a side that looks
 * the same, costs nothing.
 */
export const isTurned = (p: Piece): boolean => look(p.cells) !== p.home;

/** The piece turned 60 degrees clockwise around its first triangle, which then points the other way. */
export function turned(p: Piece): Piece {
  const c = 0.5, s = Math.sqrt(3) / 2;
  return { ...p, up: !p.up, cells: p.cells.map((q) => ({ ...q, dx: q.dx * c - q.dy * s, dy: q.dx * s + q.dy * c })) };
}

export class FastGame {
  readonly rng: Rng;
  /** Colours on the board by cell key. */
  board = new Map<string, number>();
  tray: (Piece | null)[] = [null, null, null];
  score = 0;
  moves = 0;
  /** Bursting moves in a row. */
  streak = 0;
  bestStreak = 0;
  burstTiles = 0;
  /** Jokers in hand, how many were earned so far, and the score that brings the next one. */
  jokers = 0;
  earned = 0;
  nextJoker = JOKER_FIRST;
  /** The move at which the fifth colour joined; -1 before that. */
  fifthFrom = -1;
  private ids = 0;

  constructor(seed: string) {
    this.rng = makeRng(`hizli:${seed}`);
    this.open();
    for (let i = 0; i < this.tray.length; i++) this.tray[i] = this.draw();
  }

  /** A round opens with a small random shape in the middle. */
  private open(): void {
    const middle = BOARD.filter((c) => Math.hypot(c.x, c.y) < 3);
    const ring = middle.filter((c) => Math.hypot(c.x, c.y) < 1.5);
    let at = ring[Math.floor(this.rng() * ring.length)];
    const c1 = Math.floor(this.rng() * COLORS);
    const c2 = (c1 + 1 + Math.floor(this.rng() * (COLORS - 1))) % COLORS;
    for (let i = 0; i < 40 && this.board.size < 6; i++) {
      if (!this.board.has(at.k)) this.board.set(at.k, this.board.size < 3 ? c1 : c2);
      const next = at.nb[Math.floor(this.rng() * 3)];
      if (next && middle.includes(cellAt(next))) at = cellAt(next);
    }
  }

  /** How far the round is between two moves, 0-1. */
  private late(from: number, to: number): number {
    return Math.max(0, Math.min(1, (this.moves - from) / (to - from)));
  }

  private randomPiece(most = EASY.length): Piece {
    const t = this.late(HOLD, HOLD + RAMP);
    const share = EASY.map((e, i) => (i && i < most ? e + (HARD[i] - e) * t + 0.01 : 0));
    let x = this.rng() * share.reduce((a, b) => a + b, 0);
    let size = 1;
    while (size < share.length && (x -= share[size - 1]) >= 0) size++;
    const first = inner[Math.floor(this.rng() * inner.length)];
    const cells = [first];
    while (cells.length < size) {
      const k = cells[Math.floor(this.rng() * cells.length)].nb[Math.floor(this.rng() * 3)];
      const c = k ? layout.cells.get(k) : undefined;
      if (c && !cells.includes(c)) cells.push(c);
    }
    const fifth = this.fifthFrom < 0 ? 0 : FIFTH_START + (1 - FIFTH_START) * this.late(this.fifthFrom, this.fifthFrom + FIFTH_RAMP);
    const pick = () => Math.floor(this.rng() * (COLORS + fifth));
    // the piece that comes with the news shows the new colour
    const c1 = this.fifthFrom === this.moves ? FIFTH : pick();
    let c2 = pick();
    while (c2 === c1) c2 = pick();
    const part = this.rng() < this.late(MIX_FROM, MIX_FULL) ? this.scatter(cells) : this.halves(cells);
    const colors = cells.map((c) => (part.has(c) ? c1 : c2));
    const placed = cells.map((c, i) => ({ dx: c.x - first.x, dy: c.y - first.y, color: colors[i] }));
    return { id: ++this.ids, up: pointsUp(first), cells: placed, home: look(placed) };
  }

  /**
   * The cells of a piece's first colour. Both colours hang together and neither can burst on its own, so a big piece
   * is two clear blocks and not a patchwork.
   */
  private halves(cells: GridCell[]): Set<GridCell> {
    const n = cells.length;
    const whole = n < BURST && this.rng() < PLAIN;
    const share = whole ? n : n <= 3 ? n - 1 : Math.min(BURST - 1, Math.ceil(n / 2) + (n === 4 && this.rng() < 0.5 ? 1 : 0));
    let best = new Set(cells.slice(0, share));
    for (let i = 0; i < 12; i++) {
      const part = new Set([cells[Math.floor(this.rng() * n)]]);
      for (const a of part) for (const c of cells) if (part.size < share && a.nb.includes(c.k)) part.add(c);
      best = part;
      const rest = cells.filter((c) => !part.has(c));
      if (part.size === share && joined(rest) === rest.length) break;
    }
    return best;
  }

  /** Any split of the cells into two colours in which neither can burst on its own. */
  private scatter(cells: GridCell[]): Set<GridCell> {
    if (cells.length < 2) return new Set(cells);
    const calm = (x: GridCell[]) => x.every((c) => joined([c, ...x]) < BURST);
    for (;;) {
      const part = cells.filter(() => this.rng() < 0.5);
      if (part.length && part.length < cells.length && calm(part) && calm(cells.filter((c) => !part.includes(c)))) return new Set(part);
    }
  }

  private draw(): Piece {
    const most = this.tray.some((q) => q && q.cells.length <= SMALL) ? undefined : SMALL;
    let p = this.randomPiece(most);
    if (this.moves < SAFE_MOVES && !this.tray.some((q) => q && this.fits(q))) {
      for (let i = 0; i < 60 && !this.fits(p); i++) p = this.randomPiece(most);
    }
    return p;
  }

  /** Every place on the board where the piece fits as it is turned now. x, y: where its first triangle's centre goes. */
  spots(p: Piece): Spot[] {
    const out: Spot[] = [];
    for (const c of BOARD) {
      if (this.board.has(c.k) || pointsUp(c) !== p.up) continue;
      const keys: string[] = [];
      for (const q of p.cells) {
        const k = byPos.get(posKey(c.x + q.dx, c.y + q.dy));
        if (!k || this.board.has(k)) break;
        keys.push(k);
      }
      if (keys.length === p.cells.length) out.push({ keys, x: c.x, y: c.y });
    }
    return out;
  }

  /** Does it fit the way it is turned now? */
  fitsNow(p: Piece): boolean {
    return this.spots(p).length > 0;
  }

  /** Does it fit in any of its six directions? */
  fits(p: Piece): boolean {
    let q = p;
    for (let i = 0; i < 6; i++, q = turned(q)) if (this.fitsNow(q)) return true;
    return false;
  }

  /** Turn a tray piece one step (60 degrees) clockwise. */
  turn(slot: number): Piece {
    return (this.tray[slot] = turned(this.tray[slot]!));
  }

  /** Nothing in the tray fits: only a joker helps now. */
  get stuck(): boolean {
    return !this.tray.some((p) => p && this.fits(p));
  }

  get over(): boolean {
    return this.stuck && (!this.jokers || this.board.size === BOARD.length);
  }

  /**
   * A joker for this gap: one triangle in the colour that helps most there. That is the neighbour's colour that bursts
   * the most, or else the one with the largest group.
   */
  joker(k: string): Piece {
    const c = cellAt(k);
    const single = (color: number): Piece => {
      const cells = [{ dx: 0, dy: 0, color }];
      return { id: 0, up: pointsUp(c), cells, home: look(cells) };
    };
    let best = single(0), most = -1;
    for (const n of c.nb) {
      const color = n ? this.board.get(n) : undefined;
      if (color === undefined) continue;
      const p = single(color);
      this.board.set(k, color);
      const size = this.group(k).length;
      this.board.delete(k);
      if (size > most) { most = size; best = p; }
    }
    return best;
  }

  /** Every gap on the board. */
  gaps(): Spot[] {
    return BOARD.filter((c) => !this.board.has(c.k)).map((c) => ({ keys: [c.k], x: c.x, y: c.y }));
  }

  /** Joined triangles of one colour around k. */
  group(k: string): string[] {
    const color = this.board.get(k);
    const seen = new Set([k]);
    for (const a of seen) for (const n of cellAt(a).nb) if (n && this.board.get(n) === color) seen.add(n);
    return [...seen];
  }

  /** What the move would burst and score; the board is left as it was. */
  preview(p: Piece, keys: string[]): Outcome {
    keys.forEach((k, i) => this.board.set(k, p.cells[i].color));
    const seen = new Set<string>();
    const groups: Group[] = [];
    for (const k of keys) {
      if (seen.has(k)) continue;
      const g = this.group(k);
      g.forEach((a) => seen.add(a));
      if (g.length >= BURST) groups.push({ color: this.board.get(k)!, keys: g, points: g.length * TILE_POINTS * (g.length >= BIG ? 2 : 1) });
    }
    keys.forEach((k) => this.board.delete(k));
    const half = isTurned(p);
    if (half) for (const g of groups) g.points = Math.ceil(g.points / 2);
    const full = groups.length ? MULTI_BONUS * (groups.length - 1) + Math.min(STREAK_BONUS_MAX, STREAK_BONUS * this.streak) : 0;
    const bonus = half ? Math.ceil(full / 2) : full;
    return { groups, bonus, half, points: groups.reduce((a, g) => a + g.points, bonus) };
  }

  /** Put the piece down, take the bursting groups off and draw a new piece for the slot. */
  play(slot: number, keys: string[]): Outcome {
    const out = this.put(this.tray[slot]!, keys);
    // only here, so that the news always comes with a piece that shows the new colour
    if (this.fifthFrom < 0 && this.score >= FIFTH_AT) this.fifthFrom = this.moves;
    this.tray[slot] = null;
    this.tray[slot] = this.draw();
    return out;
  }

  /** Put a joker into a gap. It counts as any other move. */
  playJoker(k: string): Outcome {
    this.jokers--;
    return this.put(this.joker(k), [k]);
  }

  private put(p: Piece, keys: string[]): Outcome {
    const out = this.preview(p, keys);
    keys.forEach((k, i) => this.board.set(k, p.cells[i].color));
    for (const g of out.groups) for (const k of g.keys) this.board.delete(k);
    this.burstTiles += out.groups.reduce((a, g) => a + g.keys.length, 0);
    this.streak = out.groups.length ? this.streak + 1 : 0;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.score += out.points;
    this.moves++;
    while (this.score >= this.nextJoker) {
      this.nextJoker += JOKER_GAP + JOKER_MORE * this.earned;
      this.earned++;
      this.jokers++;
    }
    return out;
  }
}
