// The trial with lines (sira.html): the same board, pieces and turning, but
// colours do not matter and there are no jokers. A row of
// triangles that is full from edge to edge leaves the board, in any of the hexagon's three directions.
import { MULTI_BONUS, STREAK_BONUS, STREAK_BONUS_MAX } from '../game';
import { BOARD, FastGame, isTurned, SHAPES, type Group, type Outcome, type Piece } from './rules';

/** Points for a triangle of a full row; one where two rows cross counts in both. */
const LINE_POINTS = 2;
/** Moves without a full row that a streak survives. */
const PATIENCE = 2;
/** A row this close to full catches the light. */
const NEAR = 1;
const H = 1.1 * Math.sqrt(3);

/** The 18 rows of the board, 7 to 11 triangles long, six in each direction. */
export const LINES: string[][] = [0, 60, 120].flatMap((deg) => {
  const a = (deg * Math.PI) / 180;
  const rows = new Map<number, string[]>();
  for (const c of BOARD) {
    const row = Math.floor((c.y * Math.cos(a) - c.x * Math.sin(a)) / H + 1e-6);
    rows.set(row, [...(rows.get(row) ?? []), c.k]);
  }
  return [...rows.values()];
});
export const linesAt = new Map(BOARD.map((c) => [c.k, LINES.filter((l) => l.includes(c.k))]));

export class LineGame extends FastGame {
  /** Every shape has its own colour, so it is known by its colour too. */
  protected override make(shape: (typeof SHAPES)[number]): Piece {
    return this.build(shape, SHAPES.indexOf(shape), SHAPES.indexOf(shape));
  }

  /** No jokers: with them, a player who pays attention hardly ever lost. */
  protected override get firstJoker(): number { return Infinity; }

  private full(keys: string[]): string[][] {
    return [...new Set(keys.flatMap((k) => linesAt.get(k)!))].filter((l) => l.every((k) => this.board.has(k)));
  }

  override near(keys: string[]): string[][] {
    return [...new Set(keys.flatMap((k) => linesAt.get(k)!))]
      .filter((l) => l.filter((k) => !this.board.has(k)).length === NEAR)
      .map((l) => l.filter((k) => this.board.has(k)));
  }

  override preview(p: Piece, keys: string[]): Outcome {
    keys.forEach((k, i) => this.board.set(k, p.cells[i].color));
    const half = isTurned(p);
    const groups = this.full(keys).map((l): Group => {
      const whole = l.length * LINE_POINTS;
      return { color: p.cells[0].color, keys: l, whole, points: half ? Math.ceil(whole / 2) : whole };
    });
    keys.forEach((k) => this.board.delete(k));
    const full = groups.length ? MULTI_BONUS * (groups.length - 1) + Math.min(STREAK_BONUS_MAX, STREAK_BONUS * this.streak) : 0;
    const bonus = half ? Math.ceil(full / 2) : full;
    return { groups, bonus, half, points: groups.reduce((a, g) => a + g.points, bonus) };
  }

  protected override keepsStreak(): boolean {
    return this.idle <= PATIENCE;
  }
}
