// Light, particles and moving text of the fast trial. Everything here is only drawn: effects never hold up the next
// move and never change the score. Positions are CSS px on the board canvas, times are performance.now().
import { COLORS } from '../tiles';
import { GOLD, PAPER, palette } from '../palette';

export interface Pt { x: number; y: number }

interface Shard { x: number; y: number; vx: number; vy: number; spin: number; a: number; r: number; color: string; from: number; life: number; fall: number }
interface Ring { x: number; y: number; r: number; color: string; from: number; life: number; width: number }
interface Light { x: number; y: number; r: number; color: string; from: number; life: number; power: number }
interface Rays { x: number; y: number; r: number; color: string; from: number }
interface Wave { x: number; y: number; from: number; power: number; speed: number; reach: number }
interface Orb { x: number; y: number; bend: number; color: string; from: number }
interface Text { x: number; y: number; text: string; from: number; size: number; life: number; color: string; rise: number; /** The points left when a turned piece halves them: the text is cut in two and this comes out. */ half?: string }

const MAX_SHARDS = 220;
const ORB_LIFE = 430;
const RAY_LIFE = 750;
/** When halved points are cut in two, ms after they appear. */
const CUT = 300;
const TAU = Math.PI * 2;

const out3 = (t: number) => 1 - (1 - t) ** 3;
/** Grows past its size and settles. */
const back = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

/** Soft round lights, drawn once per colour and then stamped: far cheaper than canvas shadows. */
const glows = new Map<string, HTMLCanvasElement>();
function glow(color: string): HTMLCanvasElement {
  let c = glows.get(color);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const f = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    f.addColorStop(0, `${color}ff`);
    f.addColorStop(0.35, `${color}70`);
    f.addColorStop(1, `${color}00`);
    g.fillStyle = f;
    g.fillRect(0, 0, 128, 128);
    glows.set(color, c);
  }
  return c;
}
const light = (i: number) => COLORS[i].light;

export class Effects {
  private shards: Shard[] = [];
  private rings: Ring[] = [];
  private lights: Light[] = [];
  private rays: Rays[] = [];
  private waves: Wave[] = [];
  private orbs: Orb[] = [];
  private texts: Text[] = [];
  private shakeFrom = -1e9;
  private shakePower = 0;
  /** Where score orbs fly to. */
  target: Pt = { x: 0, y: 0 };

  clear(): void {
    this.shards = []; this.rings = []; this.lights = []; this.rays = []; this.waves = []; this.orbs = []; this.texts = [];
    this.shakePower = 0;
  }

  get active(): boolean {
    return !!(this.shards.length || this.rings.length || this.lights.length || this.rays.length || this.waves.length || this.orbs.length || this.texts.length);
  }

  /** Drop everything that has run out. */
  tidy(now: number): void {
    const live = (e: { from: number; life: number }) => now - e.from < e.life;
    this.shards = this.shards.filter(live);
    this.rings = this.rings.filter(live);
    this.lights = this.lights.filter(live);
    this.texts = this.texts.filter(live);
    this.rays = this.rays.filter((r) => now - r.from < RAY_LIFE);
    this.orbs = this.orbs.filter((o) => now - o.from < ORB_LIFE);
    this.waves = this.waves.filter((w) => now - w.from < (w.reach / w.speed) * 1000 + 200);
  }

  // ---- causes

  /** One triangle breaking up. */
  pop(x: number, y: number, unit: number, color: number, from: number, away: Pt, count: number): void {
    for (let i = 0; i < count && this.shards.length < MAX_SHARDS; i++) {
      const a = Math.random() * TAU, v = unit * (2.2 + Math.random() * 5);
      this.shards.push({
        x, y,
        vx: Math.cos(a) * v + away.x * unit * 3, vy: Math.sin(a) * v + away.y * unit * 3 - unit * 2.5,
        spin: (Math.random() - 0.5) * 14, a: a * 2, r: unit * (0.1 + Math.random() * 0.2),
        color: Math.random() < 0.3 ? light(color) : COLORS[color].base,
        from, life: 480 + Math.random() * 320, fall: unit * 15,
      });
    }
    this.lights.push({ x, y, r: unit * 2.1, color: light(color), from: from - 40, life: 300, power: 0.75 });
  }

  /** The blast of a whole group: a ring, a pool of light, a push through the tiles around it. */
  blast(x: number, y: number, unit: number, color: number, tiles: number, now: number): void {
    const big = Math.min(1, (tiles - 4) / 5);
    this.rings.push({ x, y, r: unit * (4 + big * 4), color: light(color), from: now + 50, life: 420 + big * 160, width: unit * (0.3 + big * 0.25) });
    this.lights.push({ x, y, r: unit * (6 + big * 5), color: COLORS[color].light, from: now, life: 560 + big * 260, power: 0.42 + big * 0.2 });
    this.waves.push({ x, y, from: now + 40, power: unit * (0.24 + big * 0.24), speed: unit * 24, reach: unit * (6 + big * 6) });
  }

  /** A piece touching down: a small ripple. */
  thump(x: number, y: number, unit: number, now: number): void {
    this.waves.push({ x, y, from: now, power: unit * 0.09, speed: unit * 26, reach: unit * 4 });
  }

  addRays(x: number, y: number, r: number, color: string, now: number): void {
    this.rays.push({ x, y, r, color, from: now });
  }

  /** Lights that fly to the score. Returns when the first one arrives. */
  orbit(points: Pt[], color: number, from: number): number {
    points.slice(0, 9).forEach((p, i) => this.orbs.push({ x: p.x, y: p.y, bend: (Math.random() - 0.5) * 0.7, color: light(color), from: from + i * 32 }));
    return from + ORB_LIFE;
  }

  text(t: Omit<Text, 'from'> & { from: number }): void {
    this.texts.push(t);
  }

  /** Only one headline at a time: a new one replaces the old. */
  headline(t: Omit<Text, 'rise'>): void {
    this.texts = this.texts.filter((o) => o.rise);
    this.texts.push({ ...t, rise: 0 });
  }

  shake(power: number, now: number): void {
    this.shakePower = power;
    this.shakeFrom = now;
  }

  /** Coloured shards from the top edge. */
  confetti(w: number, unit: number, now: number): void {
    for (let i = 0; i < 90; i++) {
      const c = COLORS[i % 4];
      this.shards.push({
        x: Math.random() * w, y: -unit * (0.5 + Math.random() * 2), vx: (Math.random() - 0.5) * unit * 5, vy: unit * (3 + Math.random() * 7),
        spin: (Math.random() - 0.5) * 12, a: Math.random() * TAU, r: unit * (0.16 + Math.random() * 0.22),
        color: i % 5 ? (i % 2 ? c.base : c.light) : GOLD, from: now + Math.random() * 350, life: 1500 + Math.random() * 700, fall: unit * 9,
      });
    }
  }

  // ---- drawing

  offset(now: number): Pt {
    const t = (now - this.shakeFrom) / 240;
    if (t < 0 || t >= 1 || !this.shakePower) return { x: 0, y: 0 };
    const p = this.shakePower * (1 - t) ** 2;
    return { x: Math.sin(t * 31) * p, y: Math.cos(t * 27) * p * 0.8 };
  }

  /** Tiles bend a little as a wave passes under them. */
  warp(p: Pt, now: number): Pt {
    let { x, y } = p;
    for (const w of this.waves) {
      const t = (now - w.from) / 1000;
      if (t <= 0) continue;
      const dx = p.x - w.x, dy = p.y - w.y, d = Math.hypot(dx, dy) || 1;
      const front = w.speed * t, width = w.speed * 0.09;
      const z = (d - front) / width;
      if (z > 2.5 || z < -2.5 || d > w.reach * 1.2) continue;
      const push = w.power * Math.exp(-z * z) * Math.max(0, 1 - front / w.reach);
      x += (dx / d) * push;
      y += (dy / d) * push;
    }
    return { x, y };
  }

  /** Light that lies on the board, under the tiles. */
  under(c: CanvasRenderingContext2D, now: number): void {
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const l of this.lights) if (l.life > 400) this.stamp(c, l, now);
    c.restore();
  }

  over(c: CanvasRenderingContext2D, now: number): void {
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const l of this.lights) if (l.life <= 400) this.stamp(c, l, now); else this.stamp(c, l, now, 0.35);
    for (const r of this.rays) {
      const t = (now - r.from) / RAY_LIFE;
      if (t < 0) continue;
      const len = r.r * out3(t);
      const f = c.createRadialGradient(r.x, r.y, 0, r.x, r.y, len || 1);
      f.addColorStop(0, `${r.color}90`);
      f.addColorStop(1, `${r.color}00`);
      c.globalAlpha = 0.42 * Math.sin(Math.PI * Math.min(1, t * 1.05));
      c.fillStyle = f;
      c.beginPath();
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU + t * 0.6;
        c.moveTo(r.x, r.y);
        c.lineTo(r.x + Math.cos(a) * len, r.y + Math.sin(a) * len);
        c.lineTo(r.x + Math.cos(a + 0.3) * len, r.y + Math.sin(a + 0.3) * len);
        c.closePath();
      }
      c.fill();
    }
    for (const r of this.rings) {
      const t = (now - r.from) / r.life;
      if (t < 0) continue;
      c.globalAlpha = 0.8 * (1 - t) ** 1.5;
      c.strokeStyle = r.color;
      c.lineWidth = Math.max(0.5, r.width * (1 - t));
      c.beginPath();
      c.arc(r.x, r.y, r.r * out3(t), 0, TAU);
      c.stroke();
    }
    c.restore();
    for (const s of this.shards) {
      const ms = now - s.from;
      if (ms < 0) continue;
      const t = ms / 1000, p = ms / s.life;
      const drag = (1 - Math.exp(-2.2 * t)) / 2.2;
      const x = s.x + s.vx * drag, y = s.y + s.vy * drag + 0.5 * s.fall * t * t, a = s.a + s.spin * t, r = s.r * (1 - 0.6 * p * p);
      c.globalAlpha = p > 0.6 ? (1 - p) / 0.4 : 1;
      c.fillStyle = s.color;
      c.beginPath();
      for (let i = 0; i < 3; i++) c.lineTo(x + Math.cos(a + (i * TAU) / 3) * r, y + Math.sin(a + (i * TAU) / 3) * r);
      c.fill();
    }
    c.globalCompositeOperation = 'lighter';
    for (const o of this.orbs) {
      for (let tail = 0; tail < 5; tail++) {
        const t = (now - o.from) / ORB_LIFE - tail * 0.045;
        if (t < 0 || t > 1) continue;
        const e = t * t * (1.6 - 0.6 * t), dx = this.target.x - o.x, dy = this.target.y - o.y, side = Math.sin(Math.PI * t) * o.bend;
        const x = o.x + dx * e - dy * side, y = o.y + dy * e + dx * side, r = 13 - tail * 2;
        c.globalAlpha = 0.9 - tail * 0.17;
        c.drawImage(glow(o.color), x - r, y - r, r * 2, r * 2);
      }
    }
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    this.words(c, now);
  }

  private stamp(c: CanvasRenderingContext2D, l: Light, now: number, k = 1): void {
    const t = (now - l.from) / l.life;
    if (t < 0) return;
    const r = l.r * (0.55 + 0.45 * out3(t));
    c.globalAlpha = l.power * k * (t < 0.12 ? t / 0.12 : (1 - (t - 0.12) / 0.88) ** 1.6);
    c.drawImage(glow(l.color), l.x - r, l.y - r, r * 2, r * 2);
  }

  private words(c: CanvasRenderingContext2D, now: number): void {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    for (const p of this.texts) {
      const t = (now - p.from) / p.life;
      if (t < 0) continue;
      const age = now - p.from;
      c.save();
      const alpha = t < 0.72 ? 1 : (1 - t) / 0.28;
      c.translate(p.x, p.y - p.rise * out3(t));
      c.font = `800 ${p.size}px Gabarito, sans-serif`;
      c.lineWidth = p.size * 0.24;
      c.strokeStyle = palette().deep;
      const write = (text: string, color: string, k: number) => {
        c.save();
        c.scale(k, k);
        c.strokeText(text, 0, 0);
        c.fillStyle = color;
        c.fillText(text, 0, 0);
        c.restore();
      };
      const cut = p.half ? (age - CUT) / 300 : -1;
      if (cut < 0) {
        c.globalAlpha = alpha;
        write(p.text, p.color, back(Math.min(1, age / 210)));
      } else {
        // the upper and lower part slide away from each other along a slanted cut
        const w = p.size * 3;
        for (const side of cut < 1 ? [-1, 1] : []) {
          c.save();
          c.globalAlpha = 1 - cut;
          c.translate(side * p.size * 0.5 * out3(cut), side * p.size * 0.42 * out3(cut));
          c.beginPath();
          c.moveTo(-w, p.size * 0.35);
          c.lineTo(w, -p.size * 0.35);
          c.lineTo(w, side * w);
          c.lineTo(-w, side * w);
          c.clip();
          write(p.text, p.color, 1);
          c.restore();
        }
        c.globalAlpha = alpha * Math.min(1, cut * 2);
        write(p.half!, palette().muted, back(Math.min(1, cut)) * 0.9);
      }
      c.restore();
    }
  }
}

export const TEXT_COLOR = PAPER;
