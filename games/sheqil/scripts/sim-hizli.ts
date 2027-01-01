// Bots on the game: npx tsx scripts/sim-hizli.ts [rounds] [bot] [sira: the trial with lines]
// quick: looks at 6 random moves and takes the best (a hurried player). usual: at 40. careful: the best of all moves.
// middle: how full the board is over moves 15-100, and the share of those moves with under a fifth of it taken.
// jokers: a bot uses one only when nothing else fits, in the gap that scores most.
// turned: moves with a turned piece (half points). At the end: how full the board was, how big the pieces left in the tray were.
import { FastGame, BOARD, turned, isTurned, type Piece } from '../src/hizli/rules';
import { LineGame, linesAt } from '../src/hizli/lines';
const SIRA = process.argv[4] === 'sira';
const N = Number(process.argv[2] ?? 60);
const CAP = 400;
/** With lines: fuller rows and few loose ends. */
const nbOf = new Map(BOARD.map((c) => [c.k, c.nb]));
const inside = new Set(BOARD.map((c) => c.k));
function hope(g: FastGame, keys: string[]): number {
  let v = 0;
  for (const l of new Set(keys.flatMap((k) => linesAt.get(k)!))) v += 6 * (l.filter((k) => g.board.has(k)).length / l.length) ** 2;
  for (const k of keys) for (const n of nbOf.get(k)!) if (!n || !inside.has(n) || g.board.has(n)) v++;
  return v;
}
const q = (x: number[], p: number) => x.slice().sort((a, b) => a - b)[Math.min(x.length - 1, Math.floor(p * x.length))];
for (const [bot, looks] of [['quick', 6], ['usual', 40], ['careful', Infinity]] as const) {
  if (process.argv[3] && process.argv[3] !== bot) continue;
  const moves: number[] = [], scores: number[] = [], first: number[] = [], gaps: number[] = [], size: number[] = [], streak: number[] = [];
  const mid: number[] = [], full: number[] = [], left: number[] = [];
  let half = 0, bursts = 0, total = 0, spots = 0, used = 0;
  for (let i = 0; i < N; i++) {
    const g = new (SIRA ? LineGame : FastGame)(`sim${i}`);
    let since = 0, f = 0;
    while (!g.over && g.moves < CAP) {
      if (g.stuck) {
        const worth = (k: string) => { const p = g.joker(k); g.board.set(k, p.cells[0].color); const n = SIRA ? hope(g, [k]) : g.group(k).length; g.board.delete(k); return n; };
        g.playJoker(g.gaps().map((s) => s.keys[0]).sort((a, b) => worth(b) - worth(a))[0]);
        total++;
        used++;
        continue;
      }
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
        const grow = SIRA ? hope(g, m.keys) : m.keys.reduce((a, k) => a + g.group(k).length, own);
        m.keys.forEach((k) => g.board.delete(k));
        const v = g.preview(p, m.keys).points * 3 + grow + Math.random();
        if (v > bv) { bv = v; best = m; }
      }
      for (let i = 0; i < best.turns; i++) g.turn(best.s);
      if (isTurned(g.tray[best.s]!)) half++;
      const r = g.play(best.s, best.keys);
      if (g.moves >= 15 && g.moves <= 100) mid.push(g.board.size / BOARD.length);
      since++; total++;
      if (r.groups.length) { bursts++; gaps.push(since); since = 0; f ||= g.moves; size.push(r.groups.reduce((a, x) => a + x.keys.length, 0)); }
    }
    full.push(g.board.size / BOARD.length); left.push(...g.tray.map((p) => p!.cells.length));
    moves.push(g.moves); scores.push(g.score); first.push(f || g.moves); streak.push(g.bestStreak);
  }
  const avg = (x: number[]) => (x.reduce((a, b) => a + b, 0) / x.length).toFixed(2);
  console.log(`${bot.padEnd(8)} moves ${q(moves, 0.1)}/${q(moves, 0.5)}/${q(moves, 0.9)}  score ${q(scores, 0.1)}/${q(scores, 0.5)}/${q(scores, 0.9)}  bursting ${Math.round((bursts / total) * 100)}%  streak ${q(streak, 0.5)}  turned ${Math.round((half / total) * 100)}%  middle ${Math.round(Number(avg(mid)) * 100)}% empty ${Math.round((mid.filter((x) => x < 0.2).length / mid.length) * 100)}%  end: board ${Math.round(Number(avg(full.map((x) => x * 100))))}% full, pieces of ${avg(left)}  jokers ${(used / N).toFixed(1)}  gap ${avg(gaps)}  tiles ${avg(size)}  first burst ${q(first, 0.5)}  spots ${(spots / total).toFixed(0)}`);
}
