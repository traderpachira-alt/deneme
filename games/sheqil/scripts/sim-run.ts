// Level balance: pass rates of simple bots on run levels.
//   npx tsx scripts/sim-run.ts [games per level=40] [levels=8]
import { Game, type Move } from '../src/game';
import { levelDef, levelTarget } from '../src/modes';

const randomBot = (_g: Game, moves: Move[]) => moves[Math.floor(Math.random() * moves.length)];
// greedy: the move that scores most now (ties broken at random)
function greedyBot(g: Game, moves: Move[]): Move {
  let best = moves[0];
  let bestS = -Infinity;
  for (const m of moves) {
    const before = g.score;
    const c = Object.create(Game.prototype) as Game;
    Object.assign(c, g);
    c.cells = new Map([...g.cells].map(([k, v]) => [k, { ...v, scored: [...v.scored], tile: v.tile ? [...v.tile] : null }]));
    c.zones = g.zones.map((z) => ({ ...z, cells: [...z.cells] }));
    c.slots = [...g.slots];
    c.quests = g.quests.map((q) => ({ ...q }));
    c.specials = [...g.specials];
    c.place(m.slot, m.k, m.rot);
    const s = c.score - before + Math.random() * 0.5;
    if (s > bestS) (bestS = s), (best = m);
  }
  return best;
}

const N = Number(process.argv[2] ?? 40);
const LEVELS = Number(process.argv[3] ?? 8);
for (const [name, bot] of [['random', randomBot], ['greedy', greedyBot]] as const) {
  const row: string[] = [];
  for (let L = 1; L <= LEVELS; L++) {
    let pass = 0;
    let ratio = 0;
    for (let i = 0; i < N; i++) {
      const def = levelDef(`sim${i}`, L, {});
      const g = new Game(def.seed, def.kind, def.opts);
      const target = levelTarget(g, L);
      let guard = 0;
      while (!g.outOfPlay && guard++ < 400) {
        const moves = g.legalMoves();
        if (!moves.length) {
          g.discard(0);
          continue;
        }
        const m = bot(g, moves);
        g.place(m.slot, m.k, m.rot);
      }
      if (g.score >= target) pass++;
      ratio += g.score / target;
    }
    row.push(`L${L} ${Math.round((pass / N) * 100)}% (${(ratio / N).toFixed(2)})`);
  }
  console.log(name.padEnd(7), row.join('  '));
}
