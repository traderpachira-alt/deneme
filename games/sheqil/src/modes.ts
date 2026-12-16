// Game modes beyond a free game: the daily board (the same for everyone on a day) and runs of levels ("Sefer").
import { type BoardShape, type Game, type GameOptions, type Perks } from './game';
import { type GridKind, LAYOUT_NAMES } from './grid';
import { makeRng, pick } from './rng';

export type Mode = 'free' | 'daily' | 'run';

const KINDS: GridKind[] = ['hex', 'square', 'tri', 'snub', 'rhomb'];
const SHAPES: BoardShape[] = ['diamond', 'flower', 'wide'];

// ---- daily --------------------------------------------------------------------

export interface DailyDef {
  /** Local date as YYYY-MM-DD: the record key and part of the seed. */
  date: string;
  seed: string;
  kind: GridKind;
  opts: GameOptions;
  label: string;
}

export function dailyDef(now = new Date()): DailyDef {
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  const rng = makeRng(`daily:${date}`);
  const kind = KINDS[day % KINDS.length];
  const shape: BoardShape = rng() < 0.5 ? 'full' : pick(rng, SHAPES);
  const opts: GameOptions = { rocks: 2 + Math.floor(rng() * 3), bonus: 2 + Math.floor(rng() * 3), shape, noContinue: true };
  const label = now.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
  return { date, seed: `daily-${date}`, kind, opts, label };
}

// ---- runs ---------------------------------------------------------------------

/** Points an average placement brings on each layout (from the simulation), to set level targets. */
const PER_TILE: Record<GridKind, number> = { hex: 6.4, square: 4.6, tri: 5.3, rhomb: 5.9, snub: 4.9 };

export interface LevelDef {
  level: number;
  seed: string;
  kind: GridKind;
  opts: GameOptions;
}

/** Level `level` (from 1) of a run: layouts take turns, boards get rockier and oddly shaped as levels go on. */
export function levelDef(runSeed: string, level: number, perks: Perks): LevelDef {
  const rng = makeRng(`run:${runSeed}:${level}`);
  const order = [...KINDS].sort((a, b) => (makeRng(`${runSeed}:${a}`)() < makeRng(`${runSeed}:${b}`)() ? -1 : 1));
  const kind = order[(level - 1) % order.length];
  const shape: BoardShape = level < 3 ? 'full' : pick(rng, ['full', ...SHAPES] as BoardShape[]);
  const opts: GameOptions = {
    rocks: Math.min(8, level - 1 + Math.floor(rng() * 2)),
    bonus: 1 + Math.floor(level / 2),
    shape,
    budget: 0.5,
    perks,
    noContinue: true,
  };
  return { level, seed: `${runSeed}-${level}`, kind, opts };
}

/** Points needed to pass a level: grows with the level, measured in the tiles the level gives. */
export function levelTarget(game: Game, level: number): number {
  const tiles = game.tilesAtStart ?? 0;
  const k = Math.min(0.9, 0.32 + 0.06 * (level - 1));
  return Math.max(10, Math.round((tiles * PER_TILE[game.layout.kind] * k) / 5) * 5);
}

export interface PerkDef {
  id: string;
  name: string;
  desc: string;
  /** Can it be taken again? */
  stack: boolean;
  apply(p: Perks): Perks;
}

export const PERKS: PerkDef[] = [
  { id: 'joker', name: 'Cepte joker', desc: 'Her seviyeye bir jokerle başla.', stack: true, apply: (p) => ({ ...p, jokers: (p.jokers ?? 0) + 1 }) },
  { id: 'tiles', name: 'Bol karo', desc: 'Her seviyede 4 karo fazla.', stack: true, apply: (p) => ({ ...p, extraTiles: (p.extraTiles ?? 0) + 4 }) },
  { id: 'swap', name: 'Ucuz değiş tokuş', desc: 'Karo değiştirmek 1 puan.', stack: false, apply: (p) => ({ ...p, discardCost: 1 }) },
  { id: 'chain', name: 'Zincir ustası', desc: 'Tek karoyla kapanan her ek bölge +5 daha.', stack: true, apply: (p) => ({ ...p, multiBonus: (p.multiBonus ?? 0) + 5 }) },
  { id: 'big', name: 'Geniş gönül', desc: 'Bölgeler 1,5 karo dolusu dilimde ×2 olur (2 yerine).', stack: false, apply: (p) => ({ ...p, bigArea: 1.5 }) },
  { id: 'helper', name: 'Usta göz', desc: 'Boşluklara uyan karo gelme şansı artar.', stack: false, apply: (p) => ({ ...p, helper: 0.55 }) },
];

/** Three perks to choose from after a level (perks that do not stack are offered once). */
export function perkChoices(runSeed: string, level: number, taken: string[]): PerkDef[] {
  const rng = makeRng(`perks:${runSeed}:${level}`);
  const pool = PERKS.filter((p) => p.stack || !taken.includes(p.id));
  const out: PerkDef[] = [];
  while (out.length < 3 && pool.length) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  return out;
}

export const kindName = (k: GridKind) => LAYOUT_NAMES[k];
