// The game is 15 levels: five tile shapes, easiest first, three levels each. A level is passed by reaching its
// target score before the board is full; that opens the next level. Stars reward scores above the target.
import type { GameOptions } from './game';
import { type GridKind } from './grid';
import { saveKey, TRIAL } from './trial';

export interface LevelDef {
  /** 1-based level number. */
  n: number;
  kind: GridKind;
  /** 1..3 within its shape. */
  step: number;
  opts: GameOptions;
  /** Points for 1, 2 and 3 stars; the first is the target that passes the level. */
  stars: [number, number, number];
}

/** Shapes from easiest to hardest. */
export const SHAPE_ORDER: GridKind[] = ['tri', 'square', 'hex', 'rhomb', 'snub'];

/** The three levels of a shape: a small board, the full board, then the full board with rocks and ×2 cells. */
export const STEP_OPTS: GameOptions[] = [
  { zones: 2, noContinue: true },
  { noContinue: true },
  { rocks: 3, bonus: 2, noContinue: true },
];

/** The trial: three triangle levels on the small board, each with fewer swaps and helper tiles that dry up sooner. */
export const TRIAL_OPTS: GameOptions[] = [
  { zones: 2, noContinue: true, clear: true, swaps: 3, ramp: 120 },
  { zones: 2, bonus: 3, noContinue: true, clear: true, swaps: 2, ramp: 60 },
  { zones: 2, rocks: 3, bonus: 2, noContinue: true, clear: true, swaps: 1, ramp: 60 },
];
/** From `scripts/sim-bosalan.ts`. */
export const TRIAL_STARS: Array<[number, number, number]> = [[600, 1000, 1500], [650, 950, 1400], [750, 1150, 1700]];

export const STEP_NAMES = TRIAL ? ['Küçük tahta', '×2 hücreler', 'Kayalar ve ×2'] : ['Küçük tahta', 'Tam tahta', 'Kayalar ve ×2'];

/** Star thresholds per level, from `scripts/sim-levels.ts` (see TASARIM.md). */
const STARS: Array<[number, number, number]> = [
  [240, 270, 400], [530, 570, 730], [575, 610, 735],
  [70, 80, 140], [220, 240, 340], [220, 240, 325],
  [195, 220, 290], [420, 480, 570], [425, 475, 560],
  [215, 245, 320], [640, 680, 780], [645, 690, 740],
  [145, 175, 190], [390, 420, 465], [415, 450, 540],
];

export const LEVELS: LevelDef[] = TRIAL
  ? TRIAL_OPTS.map((opts, i) => ({ n: i + 1, kind: 'tri', step: i + 1, opts, stars: TRIAL_STARS[i] }))
  : SHAPE_ORDER.flatMap((kind, s) =>
  STEP_OPTS.map((opts, i) => ({ n: s * 3 + i + 1, kind, step: i + 1, opts, stars: STARS[s * 3 + i] })),
);

export function starsFor(level: LevelDef, score: number): number {
  return level.stars.filter((t) => score >= t).length;
}

// ---- progress ------------------------------------------------------------------

/** Best score per level number; a level is open when it is the first or the one before it was passed. */
export interface Progress {
  best: Record<number, number>;
}

const KEY = saveKey('levels');

export function loadProgress(): Progress {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '') as Progress;
    if (p && typeof p.best === 'object') return p;
  } catch {
    /* none yet */
  }
  return { best: {} };
}

export function saveProgress(p: Progress): void {
  localStorage.setItem(KEY, JSON.stringify(p));
}

export const passed = (p: Progress, l: LevelDef) => (p.best[l.n] ?? 0) >= l.stars[0];
export const isOpen = (p: Progress, l: LevelDef) => l.n === 1 || passed(p, LEVELS[l.n - 2]);
/** The level to play next: the first one not passed yet (the last level once all are passed). */
export const nextLevel = (p: Progress) => LEVELS.find((l) => !passed(p, l)) ?? LEVELS[LEVELS.length - 1];
export const totalStars = (p: Progress) => LEVELS.reduce((a, l) => a + starsFor(l, p.best[l.n] ?? 0), 0);
export const totalBest = (p: Progress) => LEVELS.reduce((a, l) => a + (p.best[l.n] ?? 0), 0);
