// Rules of the fast trial (hizli.html), without any drawing: pieces of 1-6 joined triangles can be turned and go
// anywhere they fit by shape, and four or more joined triangles of one colour leave the board. The round ends when no piece in the tray fits.
import { getLayout, type GridCell } from '../grid';
import { makeRng, type Rng } from '../rng';
import { MULTI_BONUS, STREAK_BONUS, STREAK_BONUS_MAX } from '../game';

/** Joined triangles of one colour that burst. */
export const BURST = 4;
/** Groups of at least this many triangles count double. */
export const BIG = 6;
/** One point per slice, as in the main game. */
export const TILE_POINTS = 3;
const COLORS = 4;
const RINGS = 2;
/** How a round gets harder. Colours decide it far more than sizes: clear blocks burst easily, scattered ones rarely. */
interface Pace {
  /** Share of pieces of 1 to 6 triangles up to move `hold`, and from move `hold + ramp` on. */
  easy: number[]; hard: number[]; hold: number; ramp: number;
  /** Share of pieces of up to three triangles that are a single colour. */
  plain: number;
  /** Between these moves pieces go from two clear blocks of colour to scattered colours. This is what ends rounds. */
  mix: [number, number];
}
const TURNING: Pace = { easy: [1, 3, 4, 2, 0, 0], hard: [0, 1, 2, 4, 3, 1], hold: 10, ramp: 80, plain: 0.1, mix: [30, 130] };
/** Without turning far fewer places fit, so everything comes more slowly. */
const FIXED: Pace = { easy: [2, 4, 3, 1, 0, 0], hard: [0, 1, 2, 4, 3, 1], hold: 20, ramp: 150, plain: 0.5, mix: [60, 200] };
/** The tray always holds a piece of at most this many triangles, so a round ends on a full board and not on big pieces. */
const SMALL = 2;
/** Up to this move a new piece is redrawn if otherwise nothing in the tray would fit. */
const SAFE_MOVES = 15;

export interface PieceCell { dx: number; dy: number; color: number }
export interface Piece { id: number; up: boolean; cells: PieceCell[] }
export interface Spot { keys: string[]; x: number; y: number }
export interface Group { color: number; keys: string[]; points: number }
export interface Outcome { groups: Group[]; points: number; bonus: number }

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
  private ids = 0;
  private pace: Pace;

  /** turning: may the player turn pieces? */
  constructor(seed: string, readonly turning = true) {
    this.pace = turning ? TURNING : FIXED;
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

  private randomPiece(most = 6): Piece {
    const { easy, hard, hold, ramp, mix } = this.pace;
    const t = this.late(hold, hold + ramp);
    const share = easy.map((e, i) => (i < most ? e + (hard[i] - e) * t + 0.01 : 0));
    let x = this.rng() * share.reduce((a, b) => a + b, 0);
    let size = 1;
    while (size < share.length && (x -= share[size - 1]) > 0) size++;
    const first = inner[Math.floor(this.rng() * inner.length)];
    const cells = [first];
    while (cells.length < size) {
      const k = cells[Math.floor(this.rng() * cells.length)].nb[Math.floor(this.rng() * 3)];
      const c = k ? layout.cells.get(k) : undefined;
      if (c && !cells.includes(c)) cells.push(c);
    }
    const c1 = Math.floor(this.rng() * COLORS);
    const c2 = (c1 + 1 + Math.floor(this.rng() * (COLORS - 1))) % COLORS;
    const part = this.rng() < this.late(...mix) ? this.scatter(cells) : this.halves(cells);
    const colors = cells.map((c) => (part.has(c) ? c1 : c2));
    return {
      id: ++this.ids,
      up: pointsUp(first),
      cells: cells.map((c, i) => ({ dx: c.x - first.x, dy: c.y - first.y, color: colors[i] })),
    };
  }

  /**
   * The cells of a piece's first colour. Both colours hang together and neither can burst on its own, so a big piece
   * is two clear blocks and not a patchwork.
   */
  private halves(cells: GridCell[]): Set<GridCell> {
    const n = cells.length;
    const whole = n < BURST && this.rng() < this.pace.plain;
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

  /** Any split of the cells in which neither colour can burst on its own. */
  private scatter(cells: GridCell[]): Set<GridCell> {
    const calm = (x: GridCell[]) => x.every((c) => joined([c, ...x]) < BURST);
    for (;;) {
      const part = cells.filter(() => this.rng() < 0.5);
      if (calm(part) && calm(cells.filter((c) => !part.includes(c)))) return new Set(part);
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

  /** Does it fit in any direction the player can turn it to? */
  fits(p: Piece): boolean {
    if (!this.turning) return this.fitsNow(p);
    let q = p;
    for (let i = 0; i < 6; i++, q = turned(q)) if (this.fitsNow(q)) return true;
    return false;
  }

  /** Turn a tray piece one step (60 degrees) clockwise. */
  turn(slot: number): Piece {
    return (this.tray[slot] = turned(this.tray[slot]!));
  }

  get over(): boolean {
    return !this.tray.some((p) => p && this.fits(p));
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
    const bonus = groups.length ? MULTI_BONUS * (groups.length - 1) + Math.min(STREAK_BONUS_MAX, STREAK_BONUS * this.streak) : 0;
    return { groups, bonus, points: groups.reduce((a, g) => a + g.points, bonus) };
  }

  /** Put the piece down, take the bursting groups off and draw a new piece for the slot. */
  play(slot: number, keys: string[]): Outcome {
    const p = this.tray[slot]!;
    const out = this.preview(p, keys);
    keys.forEach((k, i) => this.board.set(k, p.cells[i].color));
    for (const g of out.groups) for (const k of g.keys) this.board.delete(k);
    this.burstTiles += out.groups.reduce((a, g) => a + g.keys.length, 0);
    this.streak = out.groups.length ? this.streak + 1 : 0;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.score += out.points;
    this.moves++;
    this.tray[slot] = null;
    this.tray[slot] = this.draw();
    return out;
  }
}
