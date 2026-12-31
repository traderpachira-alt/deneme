// Rules of the game (index.html), without any drawing: pieces of 2-6 joined triangles from a fixed set of shapes can be
// turned and go anywhere they fit by shape, and four or more joined triangles of one colour leave the board. Scores earn jokers: single
// triangles that go into any gap. The round ends when no piece in the tray fits and no joker is left.
import { getLayout, type GridCell } from '../grid';
import { makeRng, type Rng } from '../rng';
import { MULTI_BONUS, STREAK_BONUS, STREAK_BONUS_MAX } from '../game';

/** Joined triangles of one colour that burst. */
export const BURST = 4;
/** Groups of at least this many triangles count double. */
export const BIG = 6;
/** One point per slice, as in the 15-level game. */
export const TILE_POINTS = 3;
const COLORS = 4;
const RINGS = 2;
/**
 * The set of pieces: six shapes, each in two fixed colour layouts, so that a player soon knows them at a glance.
 * at: cells in steps of half a side across and a third of a triangle's height down; the first one points up.
 * clear: two blocks of colour. mixed: colours take turns. No colour has more than three triangles, so none bursts alone.
 */
export const SHAPES = [
  { name: 'baklava', at: [[0, 0], [1, -1]], clear: 'AB', mixed: 'AB' },
  { name: 'yamuk', at: [[0, 0], [1, -1], [2, 0]], clear: 'AAB', mixed: 'ABA' },
  { name: 'üçgen', at: [[0, 0], [0, 2], [-1, 3], [1, 3]], clear: 'ABBB', mixed: 'ABAA' },
  { name: 'şerit', at: [[0, 0], [1, -1], [2, 0], [3, -1]], clear: 'AABB', mixed: 'ABAB' },
  { name: 'uzun şerit', at: [[0, 0], [1, -1], [2, 0], [3, -1], [4, 0]], clear: 'AAABB', mixed: 'ABABA' },
  { name: 'altıgen', at: [[-1, -1], [0, -2], [1, -1], [1, 1], [0, 2], [-1, 1]], clear: 'AAABBB', mixed: 'ABABAB' },
];
/** Share of each shape up to move HOLD, and from move HOLD + RAMP on. */
const EASY = [2, 4, 2, 1, 0, 0];
const HARD = [1, 3, 2, 2, 2, 1];
const HOLD = 10;
const RAMP = 80;
/** Between these moves the share of mixed layouts grows to MIX. This is what ends rounds. */
const MIX_FROM = 15;
const MIX_FULL = 80;
const MIX = 0.5;
/** Ways a new piece can lie: turned by 0 or 180 degrees, so a shape always comes lying flat. */
const WAYS = [0, 3];
/** The tray always holds a piece of at most this many triangles, so a round ends on a full board and not on big pieces. */
const SMALL = 3;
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
/** Steps of the shapes: a triangle's side is 2.2. */
const STEP_X = 1.1;
const STEP_Y = (1.1 * Math.sqrt(3)) / 3;
/** A triangle with its point at the top has two corners below its centre. */
const pointsUp = (c: GridCell) => c.poly.filter((p) => p.y < c.y).length === 1;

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
  private ids = 0;

  constructor(seed: string) {
    this.rng = makeRng(`hizli:${seed}`);
    this.open();
    for (let i = 0; i < this.tray.length; i++) this.tray[i] = this.draw();
  }

  /** A round opens with one of the bigger shapes in the middle. */
  private open(): void {
    const middle = BOARD.filter((c) => Math.hypot(c.x, c.y) < 1.5);
    const big = SHAPES.slice(2);
    for (;;) {
      let p = this.make(big[Math.floor(this.rng() * big.length)], false);
      for (let i = Math.floor(this.rng() * 6); i > 0; i--) p = turned(p);
      // as close to the middle as it goes
      const far = (s: Spot) => { const c = s.keys.map(cellAt); return Math.hypot(c.reduce((a, q) => a + q.x, 0), c.reduce((a, q) => a + q.y, 0)); };
      const spot = this.spots(p).filter((s) => s.keys.some((k) => middle.includes(cellAt(k)))).sort((a, b) => far(a) - far(b))[0];
      if (!spot) continue;
      spot.keys.forEach((k, i) => this.board.set(k, p.cells[i].color));
      return;
    }
  }

  /** How far the round is between two moves, 0-1. */
  private late(from: number, to: number): number {
    return Math.max(0, Math.min(1, (this.moves - from) / (to - from)));
  }

  private make(shape: (typeof SHAPES)[number], mixed: boolean): Piece {
    const a = Math.floor(this.rng() * COLORS);
    const b = (a + 1 + Math.floor(this.rng() * (COLORS - 1))) % COLORS;
    const layout = mixed ? shape.mixed : shape.clear;
    const [x0, y0] = shape.at[0];
    const cells = shape.at.map(([x, y], i) => ({ dx: (x - x0) * STEP_X, dy: (y - y0) * STEP_Y, color: layout[i] === 'A' ? a : b }));
    return { id: ++this.ids, up: true, cells, home: look(cells) };
  }

  private randomPiece(most = 6): Piece {
    const t = this.late(HOLD, HOLD + RAMP);
    const share = SHAPES.map((s, i) => (s.at.length <= most ? EASY[i] + (HARD[i] - EASY[i]) * t : 0));
    let x = this.rng() * share.reduce((a, b) => a + b, 0);
    let i = 0;
    while (i < share.length - 1 && (x -= share[i]) >= 0) i++;
    let p = this.make(SHAPES[i], this.rng() < MIX * this.late(MIX_FROM, MIX_FULL));
    for (let n = WAYS[Math.floor(this.rng() * WAYS.length)]; n > 0; n--) p = turned(p);
    return { ...p, home: look(p.cells) };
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
