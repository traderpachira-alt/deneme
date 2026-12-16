// Missions: three are always active. Finishing one gives a special tile.
import type { Rng } from './rng';
import { COLORS } from './tiles';

export type SpecialKind = 'joker' | 'gold';

export const SPECIAL_INFO: Record<SpecialKind, { name: string; desc: string }> = {
  joker: { name: 'Joker', desc: 'Sığdığı her boş yere oturur, renkleri komşularına uyar.' },
  gold: { name: 'Altın karo', desc: 'Normal bir karo, ama bulunduğu hücre bölgelerde 2 kat sayılır.' },
};

export type QuestKind = 'colorSize' | 'multi' | 'streak' | 'bigPoints' | 'colorCount';

export interface Quest {
  id: number;
  kind: QuestKind;
  color: number;
  n: number;
  progress: number;
  target: number;
  text: string;
  reward: SpecialKind;
}

/** What one move did, as far as missions care. */
export interface MoveEvent {
  regions: Array<{ color: number; cells: string[]; points: number }>;
  streak: number;
}

const pick = <T>(rng: Rng, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)];
const KINDS: QuestKind[] = ['colorSize', 'multi', 'streak', 'bigPoints', 'colorCount'];
const REWARDS: SpecialKind[] = ['joker', 'gold'];

/** `edges`: wedges per tile. Regions score per wedge, so point targets grow with it. */
export function makeQuest(rng: Rng, id: number, avoid: QuestKind[], edges = 6): Quest {
  const kinds = KINDS.filter((k) => !avoid.includes(k));
  const kind = pick(rng, kinds.length ? kinds : KINDS);
  const color = Math.floor(rng() * COLORS.length);
  const cname = COLORS[color].name;
  const reward = pick(rng, REWARDS);
  const base = { id, kind, color, progress: 0, reward };
  switch (kind) {
    case 'colorSize': {
      const n = pick(rng, [4, 5, 6]);
      return { ...base, n, target: 1, text: `${n}+ karolu bir ${cname} bölgesi kapat` };
    }
    case 'multi': {
      const n = rng() < 0.7 ? 2 : 3;
      return { ...base, n, target: 1, text: `Tek hamlede ${n} bölge kapat` };
    }
    case 'streak': {
      const n = pick(rng, [4, 5]);
      return { ...base, n, target: n, text: `Art arda ${n} hamlede bölge kapat` };
    }
    case 'bigPoints': {
      const n = Math.round(pick(rng, [10, 15, 20]) * (edges / 2));
      return { ...base, n, target: 1, text: `Tek bölgeden ${n}+ puan al` };
    }
    case 'colorCount': {
      const n = pick(rng, [3, 4]);
      return { ...base, n, target: n, text: `${n} ${cname} bölgesi kapat` };
    }
  }
}

/** Advance a mission with one move. Returns true when it is now complete. */
export function advanceQuest(q: Quest, ev: MoveEvent): boolean {
  switch (q.kind) {
    case 'colorSize':
      if (ev.regions.some((g) => g.color === q.color && g.cells.length >= q.n)) q.progress = 1;
      break;
    case 'multi':
      if (ev.regions.length >= q.n) q.progress = 1;
      break;
    case 'streak':
      q.progress = Math.min(q.target, ev.streak);
      break;
    case 'bigPoints':
      if (ev.regions.some((g) => g.points >= q.n)) q.progress = 1;
      break;
    case 'colorCount':
      q.progress = Math.min(q.target, q.progress + ev.regions.filter((g) => g.color === q.color).length);
      break;
  }
  return q.progress >= q.target;
}
