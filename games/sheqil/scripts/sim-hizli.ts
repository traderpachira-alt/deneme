// Bots on the fast trial: npx tsx scripts/sim-hizli.ts [rounds]
// random: any move. quick: looks at 6 random moves and takes the best (a hurried player). careful: best of all moves.
import { FastGame, BOARD, turned, type Piece } from '../src/hizli/rules';
const N = Number(process.argv[2] ?? 60);
const CAP = 400;
const q = (x: number[], p: number) => x.slice().sort((a, b) => a - b)[Math.min(x.length - 1, Math.floor(p * x.length))];
for (const [bot, looks] of [['random', 1], ['quick', 6], ['careful', Infinity]] as const) {
  const moves: number[] = [], scores: number[] = [], first: number[] = [], gaps: number[] = [], size: number[] = [], streak: number[] = [];
  let bursts = 0, total = 0, spots = 0;
  for (let i = 0; i < N; i++) {
    const g = new FastGame(`sim${i}`);
    let since = 0, f = 0;
    while (!g.over && g.moves < CAP) {
      const all = g.tray.flatMap((p, s) => {
        const ways: Piece[] = [p!];
        for (let i = 1; i < 6; i++) ways.push(turned(ways[i - 1]));
        return ways.flatMap((w, turns) => g.spots(w).map((sp) => ({ s, turns, keys: sp.keys })));
      });
      spots += all.length / 3;
      let best = all[0], bv = -1;
      const tries = Math.min(looks, all.length);
      for (let t = 0; t < tries; t++) {
        const m = looks === Infinity ? all[t] : all[Math.floor(Math.random() * all.length)];
        const p = g.tray[m.s]!;
        // likes bursts, then growing groups
        const own = m.keys.reduce((a, k, j) => { g.board.set(k, p.cells[j].color); return a; }, 0);
        const grow = m.keys.reduce((a, k) => a + g.group(k).length, own);
        m.keys.forEach((k) => g.board.delete(k));
        const v = g.preview(p, m.keys).points * 3 + grow + Math.random();
        if (v > bv) { bv = v; best = m; }
      }
      for (let i = 0; i < best.turns; i++) g.turn(best.s);
      const r = g.play(best.s, best.keys);
      since++; total++;
      if (r.groups.length) { bursts++; gaps.push(since); since = 0; f ||= g.moves; size.push(r.groups.reduce((a, x) => a + x.keys.length, 0)); }
    }
    moves.push(g.moves); scores.push(g.score); first.push(f || g.moves); streak.push(g.bestStreak);
  }
  const avg = (x: number[]) => (x.reduce((a, b) => a + b, 0) / x.length).toFixed(1);
  console.log(`${bot.padEnd(8)} moves ${q(moves, 0.1)}/${q(moves, 0.5)}/${q(moves, 0.9)}  score ${q(scores, 0.1)}/${q(scores, 0.5)}/${q(scores, 0.9)}  first burst ${q(first, 0.5)}  bursting moves ${Math.round((bursts / total) * 100)}%  gap ${avg(gaps)}  tiles per burst ${avg(size)}  streak ${q(streak, 0.5)}  spots per piece ${(spots / total).toFixed(0)}/${BOARD.length}`);
}
