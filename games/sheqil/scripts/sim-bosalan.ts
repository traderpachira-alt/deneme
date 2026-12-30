// The trial levels (bosalan.html, the emptying board) played by three simple bots: how long they last and what they
// score. The star thresholds in src/levels.ts (TRIAL_STARS) are chosen from this.
//   npx tsx scripts/sim-bosalan.ts [games=80]
import { Game, type Move } from '../src/game';
import { TRIAL_OPTS, TRIAL_STARS } from '../src/levels';
import { rotateTile } from '../src/tiles';

const GAMES = Number(process.argv[2] ?? 80);
const at = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
type Bot = 'random' | 'points' | 'clears';

/** Plays its tiles; when none fits, its special tiles, then a swap. */
function play(seed: string, i: number, bot: Bot): Game {
  const g = new Game(seed, 'tri', TRIAL_OPTS[i]);
  while (!g.outOfPlay && g.turn < 1000) {
    const moves = g.legalMoves();
    if (!moves.length) {
      const front = g.frontier();
      const used = g.specials.some((sp, s) =>
        front.some((c) => g.useSpecial(s, c.k, sp.kind === 'joker' ? 0 : (g.validRotations(c.k, sp.tile!)[0] ?? 0)) !== null),
      );
      if (!used) g.discard(0);
      continue;
    }
    let m: Move = moves[Math.floor(Math.random() * moves.length)];
    if (bot !== 'random') {
      let top = -1;
      for (const x of moves) {
        const p = g.preview(x.k, rotateTile(g.slots[x.slot]!, x.rot));
        const v = p.points + (bot === 'clears' ? p.clears.length * 15 : 0) + Math.random() * 0.5;
        if (v > top) [top, m] = [v, x];
      }
    }
    g.place(m.slot, m.k, m.rot);
  }
  return g;
}

TRIAL_OPTS.forEach((_, i) => {
  for (const bot of ['random', 'points', 'clears'] as Bot[]) {
    const games = Array.from({ length: GAMES }, (_, s) => play(`b${i}-${s}`, i, bot));
    const score = games.map((g) => g.score);
    const turns = games.map((g) => g.turn);
    const pass = TRIAL_STARS[i].map((t) => `${Math.round((100 * score.filter((x) => x >= t).length) / GAMES)}%`).join(' / ');
    console.log(`Level ${i + 1} ${bot.padEnd(7)} moves ${at(turns, 0.1)}/${at(turns, 0.5)}/${at(turns, 0.9)}  score ${at(score, 0.1)}/${at(score, 0.5)}/${at(score, 0.9)}  stars ${pass}`);
  }
});
