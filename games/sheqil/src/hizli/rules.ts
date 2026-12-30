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
/** Share of pieces of 1 to 6 triangles at the start of a round and from move RAMP on. Turning makes room, bigger pieces take it back. */
const EASY = [2, 4, 3, 1, 0, 0];
const HARD = [0, 0, 1, 3, 4, 3];
const RAMP = 60;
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

/** How many cells of a piece hang together in the colour of cell i. */
function joined(cells: GridCell[], colors: number[], i: number): number {
  const seen = new Set([i]);
  for (const a of seen) cells.forEach((c, j) => { if (colors[j] === colors[i] && cells[a].nb.includes(c.k)) seen.add(j); });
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

  constructor(seed: string) {
    this.rng = makeRng(`hizli:${seed}`);
    this.open();
    this.tray = this.tray.map(() => this.draw());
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

  private randomPiece(): Piece {
    const t = Math.min(1, this.moves / RAMP);
    const share = EASY.map((e, i) => e + (HARD[i] - e) * t);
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
    const colors = cells.map(() => (this.rng() < 0.6 ? c1 : c2));
    // a piece must not burst on its own
    for (let i = 0; i < size && size >= BURST; i++) if (joined(cells, colors, i) >= BURST) colors[i] = colors[i] === c1 ? c2 : c1;
    return {
      id: ++this.ids,
      up: pointsUp(first),
      cells: cells.map((c, i) => ({ dx: c.x - first.x, dy: c.y - first.y, color: colors[i] })),
    };
  }

  private draw(): Piece {
    let p = this.randomPiece();
    if (this.moves < SAFE_MOVES && !this.tray.some((q) => q && this.fits(q))) {
      for (let i = 0; i < 60 && !this.fits(p); i++) p = this.randomPiece();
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
