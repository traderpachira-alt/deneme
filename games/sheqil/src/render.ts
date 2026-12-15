import { corner, DIRS, hexToPixel, pixelToHex, SQRT3, type Hex } from './hex';
import type { Cell, Game, Region } from './game';
import { COLORS, type Tile } from './tiles';

// ---- Effects --------------------------------------------------------------

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
}

interface Popup {
  x: number;
  y: number;
  text: string;
  sub: string;
  color: string;
  t0: number;
  big: boolean;
}

interface Flash {
  wedges: Array<[string, number]>;
  t0: number;
}

interface Banner {
  text: string;
  t0: number;
}

export interface Preview {
  q: number;
  r: number;
  tile: Tile;
  valid: boolean;
}

const BG_TOP = '#16324a';
const BG_BOTTOM = '#0d1e2e';
const EMPTY = '#284660';
const EMPTY_EDGE = '#37607f';
const LOCKED = '#172b3d';
const GOLD = '#f6c453';

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

/** Small repeating textures so colors are also told apart by pattern (colour-blind friendly). */
function makePatterns(ctx: CanvasRenderingContext2D, scale: number): (CanvasPattern | null)[] {
  return COLORS.map((col, i) => {
    const s = Math.max(8, Math.round(14 * scale));
    const c = document.createElement('canvas');
    c.width = c.height = s;
    const p = c.getContext('2d')!;
    p.strokeStyle = col.dark;
    p.fillStyle = col.dark;
    p.globalAlpha = 0.35;
    p.lineWidth = Math.max(1, s / 10);
    p.lineCap = 'round';
    if (i === 0) {
      // water: small waves
      p.beginPath();
      p.moveTo(s * 0.1, s * 0.55);
      p.quadraticCurveTo(s * 0.3, s * 0.3, s * 0.5, s * 0.55);
      p.quadraticCurveTo(s * 0.7, s * 0.8, s * 0.9, s * 0.55);
      p.stroke();
    } else if (i === 1) {
      // forest: little trees
      p.beginPath();
      p.moveTo(s * 0.5, s * 0.2);
      p.lineTo(s * 0.72, s * 0.68);
      p.lineTo(s * 0.28, s * 0.68);
      p.closePath();
      p.fill();
    } else if (i === 2) {
      // field: furrows
      p.beginPath();
      p.moveTo(0, s);
      p.lineTo(s, 0);
      p.stroke();
    } else {
      // stone: cobbles
      p.beginPath();
      p.arc(s * 0.3, s * 0.35, s * 0.14, 0, Math.PI * 2);
      p.arc(s * 0.72, s * 0.72, s * 0.11, 0, Math.PI * 2);
      p.fill();
    }
    return ctx.createPattern(c, 'repeat');
  });
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  size = 30;
  cx = 0;
  cy = 0;
  private patterns: (CanvasPattern | null)[] = [];
  private particles: Particle[] = [];
  private popups: Popup[] = [];
  private flashes: Flash[] = [];
  private banners: Banner[] = [];
  private shake = { mag: 0, t0: 0 };
  private bump: { k: string; t0: number } | null = null;
  private placedAt = new Map<string, number>();
  /** Frame time, set at the start of every draw. */
  private now = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  private laidOut = { w: 0, h: 0, dpr: 0, ring: -1 };

  /** Re-layout when the canvas' on-screen size changed, even if no resize event fired
   *  (mobile in-app browsers resize the viewport silently while toolbars show/hide). */
  private ensureSize(game: Game): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const l = this.laidOut;
    if (w !== l.w || h !== l.h || dpr !== l.dpr || game.maxRing !== l.ring) this.resize(game);
  }

  resize(game: Game): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.laidOut = { w: this.canvas.clientWidth, h: this.canvas.clientHeight, dpr: this.dpr, ring: game.maxRing };
    this.canvas.width = Math.round(rect.width * this.dpr);
    this.canvas.height = Math.round(rect.height * this.dpr);
    const R = game.maxRing + 0.75; // room for the zone badges
    const w = rect.width - 16;
    const h = rect.height - 16;
    this.size = Math.max(8, Math.min(w / (SQRT3 * (2 * R + 1)), h / (3 * R + 2)));
    this.cx = rect.width / 2;
    this.cy = rect.height / 2;
    this.patterns = makePatterns(this.ctx, (this.size * this.dpr) / 34);
  }

  center(q: number, r: number): { x: number; y: number } {
    const p = hexToPixel(q, r, this.size);
    return { x: this.cx + p.x, y: this.cy + p.y };
  }

  hexAt(clientX: number, clientY: number): Hex {
    const rect = this.canvas.getBoundingClientRect();
    return pixelToHex(clientX - rect.left - this.cx, clientY - rect.top - this.cy, this.size);
  }

  // ---- effect triggers ----

  tilePlaced(k: string): void {
    this.placedAt.set(k, performance.now());
  }

  invalid(k: string): void {
    this.bump = { k, t0: performance.now() };
  }

  regionClosed(game: Game, region: Region, order: number): void {
    const t0 = performance.now() + order * 140;
    this.flashes.push({ wedges: region.wedges, t0 });
    let sx = 0;
    let sy = 0;
    for (const [k, w] of region.wedges) {
      const p = this.wedgeCentroid(game.cells.get(k)!, w);
      sx += p.x;
      sy += p.y;
    }
    const x = sx / region.wedges.length;
    const y = sy / region.wedges.length;
    const col = COLORS[region.color];
    this.popups.push({
      x,
      y,
      text: `+${region.points}`,
      sub: region.big ? `${region.cells.length} karo · ×2` : `${region.cells.length} karo`,
      color: col.light,
      t0,
      big: region.big,
    });
    const n = Math.min(80, 10 + region.wedges.length * 3);
    for (let i = 0; i < n; i++) {
      const [k, w] = region.wedges[i % region.wedges.length];
      const p = this.wedgeCentroid(game.cells.get(k)!, w);
      const a = Math.random() * Math.PI * 2;
      const sp = (0.5 + Math.random() * 2.2) * (this.size / 30);
      this.particles.push({
        x: p.x,
        y: p.y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 1.2 * (this.size / 30),
        life: 0,
        max: 40 + Math.random() * 30,
        color: Math.random() < 0.3 ? '#ffffff' : i % 2 ? col.light : col.base,
        size: (1.5 + Math.random() * 2.5) * (this.size / 30),
      });
    }
    if (region.big) this.shake = { mag: Math.min(10, 2 + region.cells.length * 0.6), t0 };
  }

  banner(text: string): void {
    this.banners.push({ text, t0: performance.now() });
  }

  // ---- drawing ----

  draw(game: Game, preview: Preview | null, hints: Set<string>): void {
    const ctx = this.ctx;
    this.ensureSize(game);
    this.now = performance.now();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const W = this.canvas.width / this.dpr;
    const H = this.canvas.height / this.dpr;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, BG_TOP);
    g.addColorStop(1, BG_BOTTOM);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    const st = (this.now - this.shake.t0) / 400;
    if (st >= 0 && st < 1) {
      const m = this.shake.mag * (1 - st);
      ctx.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m);
    }

    // empty / locked cells
    for (const c of game.cells.values()) if (!c.tile) this.drawEmpty(game, c, hints.has(c.k));
    // placed tiles: shadows first, then tiles
    for (const c of game.cells.values()) if (c.tile) this.drawShadow(c);
    for (const c of game.cells.values()) if (c.tile) this.drawTile(c, c.tile, c.scored, 1, this.placeScale(c.k));
    this.drawZoneLines(game);
    this.drawFlashes(game);
    if (preview) this.drawPreview(preview);
    this.drawParticles();
    this.drawPopups();
    ctx.restore();
    this.drawBanners(W, H);
  }

  private placeScale(k: string): number {
    const t0 = this.placedAt.get(k);
    if (t0 === undefined) return 1;
    const t = (this.now - t0) / 260;
    if (t >= 1) {
      this.placedAt.delete(k);
      return 1;
    }
    return 0.55 + 0.45 * easeOutBack(Math.max(0, t));
  }

  private hexPath(x: number, y: number, s: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const p = corner(i, s);
      if (i === 0) ctx.moveTo(x + p.x, y + p.y);
      else ctx.lineTo(x + p.x, y + p.y);
    }
    ctx.closePath();
  }

  private drawEmpty(game: Game, c: Cell, hint: boolean): void {
    const ctx = this.ctx;
    const { x, y } = this.center(c.q, c.r);
    let dx = 0;
    if (this.bump && this.bump.k === c.k) {
      const t = (this.now - this.bump.t0) / 300;
      if (t < 1) dx = Math.sin(t * Math.PI * 6) * 4 * (1 - t);
      else this.bump = null;
    }
    const unlocked = game.zones[c.zone].unlocked;
    this.hexPath(x + dx, y, this.size * 0.94);
    ctx.fillStyle = unlocked ? EMPTY : LOCKED;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = unlocked ? EMPTY_EDGE : '#22394f';
    ctx.stroke();
    if (!unlocked) {
      // hatch
      ctx.save();
      this.hexPath(x, y, this.size * 0.94);
      ctx.clip();
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 2;
      for (let i = -3; i <= 3; i++) {
        ctx.beginPath();
        ctx.moveTo(x + i * this.size * 0.4 - this.size, y + this.size);
        ctx.lineTo(x + i * this.size * 0.4 + this.size, y - this.size);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (hint) {
      const pulse = 0.5 + 0.5 * Math.sin(this.now / 300);
      ctx.beginPath();
      ctx.arc(x, y, this.size * (0.12 + 0.03 * pulse), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,255,255,${0.25 + 0.2 * pulse})`;
      ctx.fill();
    }
  }

  private drawShadow(c: Cell): void {
    const { x, y } = this.center(c.q, c.r);
    this.hexPath(x, y + this.size * 0.12, this.size * 0.98);
    this.ctx.fillStyle = 'rgba(0,0,0,0.35)';
    this.ctx.fill();
  }

  /** Draw a tile's six wedges. `scored` brightens closed regions. */
  drawTile(c: { q: number; r: number }, tile: Tile, scored: boolean[] | null, alpha: number, scale: number, at?: { x: number; y: number }): void {
    const ctx = this.ctx;
    const { x, y } = at ?? this.center(c.q, c.r);
    const s = this.size * scale;
    ctx.save();
    ctx.globalAlpha = alpha;
    for (let w = 0; w < 6; w++) {
      const a = corner(w, s);
      const b = corner(w + 1, s);
      const col = COLORS[tile[w]];
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + a.x, y + a.y);
      ctx.lineTo(x + b.x, y + b.y);
      ctx.closePath();
      const done = scored?.[w];
      ctx.fillStyle = col.base;
      ctx.fill();
      // Wedges seamed with the same colour on both sides read as one region: tiny overlap stroke hides AA gaps.
      ctx.strokeStyle = col.base;
      ctx.lineWidth = 0.8;
      ctx.stroke();
      const pat = this.patterns[tile[w]];
      if (pat) {
        pat.setTransform(new DOMMatrix().scale(1 / this.dpr));
        ctx.fillStyle = pat;
        ctx.fill();
      }
      if (scored && !done) {
        // Open (unscored) wedges are muted, closed regions shine.
        ctx.fillStyle = 'rgba(16,30,46,0.28)';
        ctx.fill();
      } else if (done) {
        const gr = ctx.createLinearGradient(x, y - s, x, y + s);
        gr.addColorStop(0, 'rgba(255,255,255,0.18)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = gr;
        ctx.fill();
      }
    }
    // seams between different colours inside the tile
    ctx.lineWidth = Math.max(1, s * 0.035);
    ctx.strokeStyle = 'rgba(10,20,30,0.45)';
    for (let w = 0; w < 6; w++) {
      if (tile[w] !== tile[(w + 1) % 6]) {
        const p = corner(w + 1, s);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + p.x, y + p.y);
        ctx.stroke();
      }
    }
    // rim
    this.hexPath(x, y, s);
    ctx.lineWidth = Math.max(1, s * 0.03);
    ctx.strokeStyle = 'rgba(10,20,30,0.35)';
    ctx.stroke();
    ctx.restore();
  }

  private wedgeCentroid(c: Cell, w: number): { x: number; y: number } {
    const { x, y } = this.center(c.q, c.r);
    const a = (w * Math.PI) / 3;
    return { x: x + Math.cos(a) * this.size * 0.55, y: y + Math.sin(a) * this.size * 0.55 };
  }

  private drawZoneLines(game: Game): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = 'round';
    for (const c of game.cells.values()) {
      const { x, y } = this.center(c.q, c.r);
      for (let d = 0; d < 6; d++) {
        const n = game.cellAt(c.q + DIRS[d].q, c.r + DIRS[d].r);
        if (n && n.zone <= c.zone) continue;
        // boundary between this zone and an outer zone (or the board's edge)
        const outer = n ? game.zones[n.zone] : null;
        const a = corner(d, this.size);
        const b = corner(d + 1, this.size);
        ctx.beginPath();
        ctx.moveTo(x + a.x, y + a.y);
        ctx.lineTo(x + b.x, y + b.y);
        if (!outer) {
          ctx.strokeStyle = 'rgba(246,196,83,0.35)';
          ctx.lineWidth = 2;
          ctx.setLineDash([]);
        } else if (outer.unlocked) {
          ctx.strokeStyle = GOLD;
          ctx.lineWidth = 3;
          ctx.setLineDash([]);
        } else {
          ctx.strokeStyle = 'rgba(200,215,230,0.55)';
          ctx.lineWidth = 2.5;
          ctx.setLineDash([5, 5]);
        }
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    // one badge per zone, on its outer boundary; each zone uses a different side so they never pile up
    const sides = [0, 5, 1, 3, 4, 2];
    for (const z of game.zones) {
      const n = z.maxRing;
      const d = sides[z.idx % sides.length];
      const p = this.center(DIRS[d].q * n, DIRS[d].r * n);
      const a = (d * Math.PI) / 3;
      const bx = p.x + Math.cos(a) * (this.size * SQRT3) / 2;
      const by = p.y + Math.sin(a) * (this.size * SQRT3) / 2;
      const r = Math.max(10, this.size * 0.36);
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fillStyle = z.unlocked ? GOLD : '#41566b';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0d1e2e';
      ctx.stroke();
      ctx.fillStyle = z.unlocked ? '#3a2600' : '#d8e2ec';
      ctx.font = `700 ${Math.round(r * 0.95)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = z.unlocked ? `×${z.value === 0.5 ? '½' : z.value}` : '🔒';
      ctx.fillText(label, bx, by + 1);
    }
    ctx.restore();
  }

  private drawFlashes(game: Game): void {
    const ctx = this.ctx;
    this.flashes = this.flashes.filter((f) => this.now - f.t0 < 600);
    for (const f of this.flashes) {
      const t = (this.now - f.t0) / 600;
      if (t < 0) continue;
      ctx.fillStyle = `rgba(255,255,255,${0.75 * (1 - t)})`;
      for (const [k, w] of f.wedges) {
        const c = game.cells.get(k)!;
        const { x, y } = this.center(c.q, c.r);
        const a = corner(w, this.size);
        const b = corner(w + 1, this.size);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + a.x, y + a.y);
        ctx.lineTo(x + b.x, y + b.y);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  private drawPreview(p: Preview): void {
    const ctx = this.ctx;
    const { x, y } = this.center(p.q, p.r);
    const bob = Math.sin(this.now / 220) * this.size * 0.03;
    this.drawTile(p, p.tile, null, p.valid ? 0.88 : 0.45, 1, { x, y: y - this.size * 0.06 + bob });
    this.hexPath(x, y, this.size * 1.02);
    ctx.lineWidth = 3;
    ctx.strokeStyle = p.valid ? '#ffffff' : '#ff5a5a';
    ctx.stroke();
    if (!p.valid) return;
    // mark edges that match / face open cells
    ctx.save();
    ctx.lineWidth = 3;
    for (let d = 0; d < 6; d++) {
      const a = corner(d, this.size * 0.97);
      const b = corner(d + 1, this.size * 0.97);
      ctx.beginPath();
      ctx.moveTo(x + a.x, y + a.y);
      ctx.lineTo(x + b.x, y + b.y);
      ctx.strokeStyle = COLORS[p.tile[d]].light;
      ctx.globalAlpha = 0.6;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawParticles(): void {
    const ctx = this.ctx;
    this.particles = this.particles.filter((p) => p.life < p.max);
    for (const p of this.particles) {
      p.life++;
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.05 * (this.size / 30);
      p.vx *= 0.98;
      const a = 1 - p.life / p.max;
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  private drawPopups(): void {
    const ctx = this.ctx;
    this.popups = this.popups.filter((p) => this.now - p.t0 < 1500);
    for (const p of this.popups) {
      const t = (this.now - p.t0) / 1500;
      if (t < 0) continue;
      const rise = easeOutBack(Math.min(1, t * 3)) * this.size * 0.9 + t * this.size * 0.6;
      const a = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      const fs = Math.max(16, this.size * (p.big ? 0.95 : 0.7));
      ctx.globalAlpha = a;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${fs}px system-ui, sans-serif`;
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#0d1e2e';
      ctx.strokeText(p.text, p.x, p.y - rise);
      ctx.fillStyle = p.big ? GOLD : '#ffffff';
      ctx.fillText(p.text, p.x, p.y - rise);
      ctx.font = `700 ${fs * 0.45}px system-ui, sans-serif`;
      ctx.lineWidth = 3;
      ctx.strokeText(p.sub, p.x, p.y - rise + fs * 0.7);
      ctx.fillStyle = p.color;
      ctx.fillText(p.sub, p.x, p.y - rise + fs * 0.7);
    }
    ctx.globalAlpha = 1;
  }

  private drawBanners(W: number, H: number): void {
    const ctx = this.ctx;
    this.banners = this.banners.filter((b) => this.now - b.t0 < 2200);
    for (const b of this.banners) {
      const t = (this.now - b.t0) / 2200;
      const a = t < 0.15 ? t / 0.15 : t > 0.8 ? (1 - t) / 0.2 : 1;
      const y = H * 0.18 - (1 - Math.min(1, t / 0.15)) * 20;
      ctx.globalAlpha = a;
      ctx.font = `800 ${Math.max(18, Math.min(34, W / 18))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(b.text).width;
      ctx.fillStyle = 'rgba(13,30,46,0.85)';
      ctx.beginPath();
      ctx.roundRect(W / 2 - tw / 2 - 20, y - 26, tw + 40, 52, 26);
      ctx.fill();
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = GOLD;
      ctx.fillText(b.text, W / 2, y + 1);
    }
    ctx.globalAlpha = 1;
  }
}

/** Draw a tile into a small standalone canvas (the slot buttons). */
export function drawTileIcon(canvas: HTMLCanvasElement, tile: Tile | null): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  if (!tile) return;
  const s = Math.min(rect.width / SQRT3, rect.height / 2) * 0.92;
  const x = rect.width / 2;
  const y = rect.height / 2;
  for (let w = 0; w < 6; w++) {
    const a = corner(w, s);
    const b = corner(w + 1, s);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + a.x, y + a.y);
    ctx.lineTo(x + b.x, y + b.y);
    ctx.closePath();
    ctx.fillStyle = COLORS[tile[w]].base;
    ctx.fill();
    ctx.strokeStyle = COLORS[tile[w]].base;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  ctx.lineWidth = Math.max(1, s * 0.04);
  ctx.strokeStyle = 'rgba(10,20,30,0.45)';
  for (let w = 0; w < 6; w++) {
    if (tile[w] !== tile[(w + 1) % 6]) {
      const p = corner(w + 1, s);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + p.x, y + p.y);
      ctx.stroke();
    }
  }
}
