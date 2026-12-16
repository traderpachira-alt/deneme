// Headless balance check: plays many games with simple bots and prints statistics.
//   npm run sim -- [games=200]
import { Game, type Move } from '../src/game';
import type { GridKind } from '../src/grid';

type Bot = (g: Game, moves: Move[]) => Move;

const randomBot: Bot = (_g, moves) => moves[Math.floor(Math.random() * moves.length)];

// Greedy: prefer moves that close regions now, then cells with many matched neighbours (tidy board).
const greedyBot: Bot = (g, moves) => {
  let best = moves[0];
  let bestScore = -Infinity;
  for (const m of moves) {
        let s = Math.random() * 0.1;
    const cell = g.cells.get(m.k)!;
    s += g.zones[cell.zone].value * 0.3;
    // simulate
    const before = g.score;
    const clone = cloneGame(g);
    clone.place(m.slot, m.k, m.rot);
    s += (clone.score - before) * 1.0;
    if (s > bestScore) {
      bestScore = s;
      best = m;
    }
  }
  return best;
};

function cloneGame(g: Game): Game {
  const c = Object.create(Game.prototype) as Game;
  Object.assign(c, g);
  c.cells = new Map([...g.cells].map(([k, v]) => [k, { ...v, scored: [...v.scored], tile: v.tile ? [...v.tile] : null }]));
  c.zones = g.zones.map((z) => ({ ...z, cells: [...z.cells] }));
  c.slots = [...g.slots];
  c.quests = g.quests.map((q) => ({ ...q }));
  c.specials = [...g.specials];
  // Clones share the RNG closure; harmless here because we only read the score.
  return c;
}

const HELP = process.argv[3] !== undefined && process.argv[3] !== '-' ? Number(process.argv[3]) : undefined;
const KIND = (process.argv[4] ?? 'hex') as GridKind;
function play(bot: Bot, seed: string) {
  const g = new Game(seed, KIND);
  if (HELP !== undefined) g.helperChance = HELP;
  let stuckTurns = 0;
  let bonus = 0;
  let questPts = 0;
  let big = 0;
  let guard = 0;
  while (!g.isBoardFull() && guard++ < 2000) {
    const moves = g.legalMoves();
    if (!moves.length) {
      stuckTurns++;
      if (stuckTurns > 60) break; // safety net
      g.discard(Math.floor(Math.random() * 3));
      continue;
    }
    const m = bot(g, moves);
    const res = g.place(m.slot, m.k, m.rot);
    if (res) {
      bonus += res.bonus;
      big += res.regions.filter((r) => r.big).length;
      for (const d of res.questsDone) questPts += d.points;
    }
  }
  return { bonus, questPts, quests: g.questsDone, score: g.score, stuck: stuckTurns, turns: g.turn, discards: g.discards, full: g.isBoardFull(), regions: g.regionsClosed, big, best: g.bestRegion };
}

const N = Number(process.argv[2] ?? 200);
for (const [name, bot] of [
  ['random', randomBot],
  ['greedy', greedyBot],
] as const) {
  const rs = Array.from({ length: N }, (_, i) => play(bot, `${name}-${i}`));
  const avg = (f: (r: (typeof rs)[0]) => number) => (rs.reduce((s, r) => s + f(r), 0) / rs.length).toFixed(1);
  console.log(
    `${name.padEnd(7)} score ${avg((r) => r.score)}  turns ${avg((r) => r.turns)}  discards ${avg((r) => r.discards)}  ` +
      `full ${((rs.filter((r) => r.full).length / N) * 100).toFixed(0)}%  regions ${avg((r) => r.regions)} (big ${avg((r) => r.big)})  freeSwaps ${avg((r) => r.stuck)}  quests ${avg((r) => r.quests)}  chainBonus ${avg((r) => r.bonus)}  questPts ${avg((r) => r.questPts)}  bestRegion ${avg((r) => r.best)}`,
  );
}
