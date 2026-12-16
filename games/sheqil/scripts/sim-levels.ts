// Score spread of each level with two simple bots, and the star thresholds that follow from it.
//   npx tsx scripts/sim-levels.ts [games=120]
import { Game, type Move } from '../src/game';
import { LEVELS } from '../src/levels';

const GAMES = Number(process.argv[2] ?? 120);

function play(seed: string, l: (typeof LEVELS)[number], greedy: boolean): number {
  const g = new Game(seed, l.kind, l.opts);
  let guard = 0;
  while (!g.outOfPlay && guard++ < 600) {
    const ms = g.legalMoves();
    if (!ms.length) {
      g.discard(Math.floor(Math.random() * 3));
      continue;
    }
    let m: Move = ms[Math.floor(Math.random() * ms.length)];
    if (greedy) {
      let bp = -1;
      for (const x of ms) {
        const t = g.slots[x.slot]!;
        const n = t.length;
        const p = g.preview(x.k, t.map((_, j) => t[(j - x.rot + n * 9) % n])).points + Math.random() * 0.5;
        if (p > bp) [bp, m] = [p, x];
      }
    }
    g.place(m.slot, m.k, m.rot);
  }
  return g.score;
}

const pct = (xs: number[], p: number) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
const r5 = (x: number) => Math.max(5, Math.round(x / 5) * 5);
const rows: string[] = [];
for (const l of LEVELS) {
  const rnd: number[] = [];
  const grd: number[] = [];
  for (let i = 0; i < GAMES; i++) {
    rnd.push(play(`L${l.n}r${i}`, l, false));
    grd.push(play(`L${l.n}g${i}`, l, true));
  }
  // a good player beats both bots: thresholds come from the better bot's spread
  const all = (pct(rnd.sort((a, b) => a - b), 0.5) > pct(grd.sort((a, b) => a - b), 0.5) ? rnd : grd);
  const i = l.n - 1;
  const p1 = 0.3 + 0.03 * i; // the target gets harder along the game
  const stars = [r5(pct(all, p1)), r5(pct(all, Math.min(0.88, p1 + 0.2))), r5(pct(all, 0.97))];
  if (stars[1] <= stars[0]) stars[1] = stars[0] + 5;
  if (stars[2] <= stars[1]) stars[2] = stars[1] + 5;
  const passR = rnd.filter((s) => s >= stars[0]).length / GAMES;
  const passG = grd.filter((s) => s >= stars[0]).length / GAMES;
  console.log(
    `L${String(l.n).padStart(2)} ${l.kind.padEnd(6)} ${l.step}  random med ${pct(rnd, 0.5)}  greedy med ${pct(grd, 0.5)}  ` +
      `stars ${stars.join('/')}  pass random ${(passR * 100).toFixed(0)}% greedy ${(passG * 100).toFixed(0)}%`,
  );
  rows.push(`[${stars.join(', ')}]`);
}
console.log(rows.join(', '));
