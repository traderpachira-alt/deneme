import { corner, DIRS, hexToPixel, SQRT3 } from './hex';
import type { Game, Region, Special } from './game';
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

/** A spot where the tile being dragged would fit, already turned to the rotation it would use. */
export interface Ghost {
  q: number;
  r: number;
  k: string;
  rot: number;
  tile: Tile;
  /** Special tiles: gold rim, or an eraser aimed at an existing tile. */
  gold?: boolean;
  erase?: boolean;
}

const BG = '#0b0b0b';
const SLOT_EMPTY = '#232323';
const ACCENT = '#b9dc72';
const GOLD = '#f2c14e';
const ERASE = '#ff5a5a';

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
  /** Hex radius in CSS pixels (current camera zoom). */
  size = 30;
  /** Camera: world point (hex units, radius 1) shown at the canvas centre, and zoom. Eased towards `camTarget`. */
  private cam = { wx: 0, wy: 0, size: 0 };
  private camTarget = { wx: 0, wy: 0, size: 30 };
  private patternSize = 0;
  /** Screen space covered by HUD panels (CSS px); the camera frames the shape in what is left. */
  insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private lastFrame = 0;
  private patterns: (CanvasPattern | null)[] = [];
  /** Colour-blind aid: textured terrains (off by default, toggled in the help card). */
  patternsOn = localStorage.getItem('sheqil.patterns') === '1';
  private particles: Particle[] = [];
  private popups: Popup[] = [];
  private flashes: Flash[] = [];
  private banners: Banner[] = [];
  private shake = { mag: 0, t0: 0 };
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
    this.frameShape(game);
    this.patternSize = 0;
  }

  /** Snap the camera to its target (new game). */
  resetCamera(game: Game): void {
    this.frameShape(game);
    this.cam = { ...this.camTarget };
    this.size = this.cam.size;
  }

  /**
   * Camera target: frame the placed tiles plus every empty cell next to them (where the next tile can go).
   * The game starts close on the centre tile and zooms out slowly as the shape grows.
   */
  frameShape(game: Game): void {
    const W = this.canvas.clientWidth - this.insets.left - this.insets.right;
    const H = this.canvas.clientHeight - this.insets.top - this.insets.bottom;
    if (W <= 0 || H <= 0) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const add = (q: number, r: number) => {
      const p = hexToPixel(q, r, 1);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    };
    for (const c of game.cells.values()) {
      if (!c.tile) continue;
      add(c.q, c.r);
      for (const d of DIRS) if (game.cellAt(c.q + d.q, c.r + d.r)) add(c.q + d.q, c.r + d.r);
    }
    if (minX === Infinity) add(0, 0);
    const pad = 0.45;
    const bw = maxX - minX + SQRT3 + 2 * pad;
    const bh = maxY - minY + 2 + 2 * pad;
    const maxSize = Math.min(100, Math.min(W, H) / 4);
    this.camTarget = {
      wx: (minX + maxX) / 2,
      wy: (minY + maxY) / 2,
      size: Math.max(8, Math.min(maxSize, W / bw, H / bh)),
    };
  }

  /** Ease the camera towards its target; time-based so it feels the same at any frame rate. */
  private stepCamera(): void {
    const dt = Math.min(100, this.now - (this.lastFrame || this.now));
    this.lastFrame = this.now;
    if (!this.cam.size) this.cam = { ...this.camTarget };
    const k = 1 - Math.exp(-dt / 320);
    this.cam.wx += (this.camTarget.wx - this.cam.wx) * k;
    this.cam.wy += (this.camTarget.wy - this.cam.wy) * k;
    this.cam.size += (this.camTarget.size - this.cam.size) * k;
    this.size = this.cam.size;
    // patterns are drawn at board scale; rebuild them when the zoom has changed noticeably
    if (!this.patternSize || Math.abs(this.size / this.patternSize - 1) > 0.12) {
      this.patternSize = this.size;
      this.patterns = makePatterns(this.ctx, (this.size * this.dpr) / 34);
    }
  }

  /** Screen position (CSS px within the canvas) of a world point. */
  private toScreen(wx: number, wy: number): { x: number; y: number } {
    return {
      x: this.insets.left + (this.canvas.clientWidth - this.insets.left - this.insets.right) / 2 + (wx - this.cam.wx) * this.size,
      y: this.insets.top + (this.canvas.clientHeight - this.insets.top - this.insets.bottom) / 2 + (wy - this.cam.wy) * this.size,
    };
  }

  center(q: number, r: number): { x: number; y: number } {
    const p = hexToPixel(q, r, 1);
    return this.toScreen(p.x, p.y);
  }

  // ---- effect triggers ----

  tilePlaced(k: string): void {
    this.placedAt.set(k, performance.now());
  }

  regionClosed(game: Game, region: Region, order: number): void {
    const t0 = performance.now() + order * 140;
    this.flashes.push({ wedges: region.wedges, t0 });
    let sx = 0;
    let sy = 0;
    for (const [k, w] of region.wedges) {
      const p = wedgeWorld(game.cells.get(k)!, w);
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
      const p = wedgeWorld(game.cells.get(k)!, w);
      const a = Math.random() * Math.PI * 2;
      const sp = (0.5 + Math.random() * 2.2) / 30;
      this.particles.push({
        x: p.x,
        y: p.y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 1.2 / 30,
        life: 0,
        max: 40 + Math.random() * 30,
        color: Math.random() < 0.3 ? '#ffffff' : i % 2 ? col.light : col.base,
        size: (1.5 + Math.random() * 2.5) / 30,
      });
    }
    if (region.big) this.shake = { mag: Math.min(10, 2 + region.cells.length * 0.6), t0 };
  }

  /** Gold tiles carry a gold rim. */
  private goldRim(c: { q: number; r: number }, scale: number, alpha = 1): void {
    const ctx = this.ctx;
    const { x, y } = this.center(c.q, c.r);
    ctx.save();
    ctx.globalAlpha = alpha;
    roundedHexPath(ctx, x, y, this.size * scale * TILE_SCALE * 0.9);
    ctx.lineWidth = Math.max(2, this.size * 0.09);
    ctx.strokeStyle = GOLD;
    ctx.stroke();
    ctx.restore();
  }

  /** Floating text for chain bonuses, shown over the placed tile. */
  chainPopup(q: number, r: number, text: string, sub: string, delayMs: number): void {
    const p = hexToPixel(q, r, 1);
    this.popups.push({ x: p.x, y: p.y - 0.4, text, sub, color: ACCENT, t0: performance.now() + delayMs, big: true });
  }

  /** Puff of dust where the eraser removed a tile. */
  erased(q: number, r: number, colors: number[]): void {
    const p = hexToPixel(q, r, 1);
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (0.3 + Math.random() * 1.6) / 30;
      this.particles.push({
        x: p.x + Math.cos(a) * 0.4,
        y: p.y + Math.sin(a) * 0.4,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 0.6 / 30,
        life: 0,
        max: 30 + Math.random() * 25,
        color: COLORS[colors[i % colors.length]].base,
        size: (2 + Math.random() * 3) / 30,
      });
    }
  }

  banner(text: string): void {
    this.banners.push({ text, t0: performance.now() });
  }

  // ---- drawing ----

  draw(game: Game, ghosts: Ghost[], target: string | null): void {
    const ctx = this.ctx;
    this.ensureSize(game);
    this.now = performance.now();
    this.stepCamera();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const W = this.canvas.width / this.dpr;
    const H = this.canvas.height / this.dpr;
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    const st = (this.now - this.shake.t0) / 400;
    if (st >= 0 && st < 1) {
      const m = this.shake.mag * (1 - st);
      ctx.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m);
    }

    this.drawZoneLines(game);
    for (const c of game.cells.values()) {
      if (!c.tile) continue;
      const sc = this.placeScale(c.k);
      this.drawTile(c, c.tile, c.scored, 1, sc);
      if (c.gold) this.goldRim(c, sc);
    }
    this.drawFlashes(game);
    this.drawGhosts(ghosts, target);
    this.drawParticles();
    this.drawPopups();
    ctx.restore();
    this.drawBanners(W, H);
  }

  /** Ghost tiles on every spot where the dragged tile fits; the one it would drop on is solid. */
  private drawGhosts(ghosts: Ghost[], target: string | null): void {
    const ctx = this.ctx;
    const pulse = 0.5 + 0.5 * Math.sin(this.now / 260);
    for (const g of ghosts) {
      const hit = g.k === target;
      const { x, y } = this.center(g.q, g.r);
      if (g.erase) {
        // eraser: mark the existing tile; the target turns red with a cross
        roundedHexPath(ctx, x, y, this.size * TILE_SCALE);
        ctx.fillStyle = hit ? 'rgba(255,90,90,0.55)' : `rgba(255,90,90,${0.1 + 0.08 * pulse})`;
        ctx.fill();
        ctx.lineWidth = hit ? 3 : 1.5;
        ctx.strokeStyle = hit ? '#ffffff' : 'rgba(255,90,90,0.3)';
        ctx.stroke();
        if (hit) drawCross(ctx, x, y, this.size * 0.35, '#ffffff');
        continue;
      }
      this.drawTile(g, g.tile, null, hit ? 1 : 0.3 + 0.1 * pulse, 1);
      if (g.gold) this.goldRim(g, 1, hit ? 1 : 0.4);
      if (!hit) continue;
      roundedHexPath(ctx, x, y, this.size * TILE_SCALE);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
  }

  /** Nearest ghost to a point on screen, if it is close enough to snap to. */
  snapTarget(ghosts: Ghost[], clientX: number, clientY: number): Ghost | null {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: Ghost | null = null;
    let bestD = this.size * 1.1;
    for (const g of ghosts) {
      const c = this.center(g.q, g.r);
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < bestD) {
        bestD = d;
        best = g;
      }
    }
    return best;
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

  /** Draw a placed or ghost tile. Open (unscored) wedges are dimmed so closed regions stand out. */
  drawTile(c: { q: number; r: number }, tile: Tile, scored: boolean[] | null, alpha: number, scale: number, at?: { x: number; y: number }): void {
    const { x, y } = at ?? this.center(c.q, c.r);
    const fade = alpha < 1 ? { into: SLOT_EMPTY, amount: 1 - alpha } : undefined;
    paintTile(this.ctx, x, y, this.size * scale * TILE_SCALE, tile, scored, this.patternsOn ? this.patterns : null, this.dpr, fade);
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
          ctx.strokeStyle = 'rgba(255,255,255,0.05)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([]);
        } else if (outer.unlocked) {
          ctx.strokeStyle = 'rgba(185,220,114,0.16)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([]);
        } else {
          ctx.strokeStyle = 'rgba(255,255,255,0.07)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 6]);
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
      const r = Math.min(14, Math.max(9, this.size * 0.3));
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fillStyle = z.unlocked ? '#26301a' : '#1c1c1c';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = z.unlocked ? 'rgba(185,220,114,0.7)' : '#333';
      ctx.stroke();
      ctx.fillStyle = z.unlocked ? ACCENT : '#8a8a8a';
      ctx.font = `700 ${Math.round(r * 0.95)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = z.unlocked ? `×${z.value === 0.5 ? '½' : z.value}` : '🔒';
      ctx.fillText(label, bx, by + 1);
    }
    ctx.globalAlpha = 1;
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

  private drawParticles(): void {
    const ctx = this.ctx;
    this.particles = this.particles.filter((p) => p.life < p.max);
    for (const p of this.particles) {
      p.life++;
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.05 / 30;
      p.vx *= 0.98;
      const a = 1 - p.life / p.max;
      const sp = this.toScreen(p.x, p.y);
      const sz = p.size * this.size;
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.fillRect(sp.x - sz / 2, sp.y - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;
  }

  private drawPopups(): void {
    const ctx = this.ctx;
    this.popups = this.popups.filter((p) => this.now - p.t0 < 1500);
    for (const p of this.popups) {
      const t = (this.now - p.t0) / 1500;
      if (t < 0) continue;
      const { x: px, y: py } = this.toScreen(p.x, p.y);
      const rise = easeOutBack(Math.min(1, t * 3)) * this.size * 0.9 + t * this.size * 0.6;
      const a = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      const fs = Math.min(64, Math.max(16, this.size * (p.big ? 0.95 : 0.7)));
      ctx.globalAlpha = a;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${fs}px system-ui, sans-serif`;
      ctx.lineWidth = 5;
      ctx.strokeStyle = BG;
      ctx.strokeText(p.text, px, py - rise);
      ctx.fillStyle = p.big ? ACCENT : '#ffffff';
      ctx.fillText(p.text, px, py - rise);
      ctx.font = `700 ${fs * 0.45}px system-ui, sans-serif`;
      ctx.lineWidth = 3;
      ctx.strokeText(p.sub, px, py - rise + fs * 0.7);
      ctx.fillStyle = p.color;
      ctx.fillText(p.sub, px, py - rise + fs * 0.7);
    }
    ctx.globalAlpha = 1;
  }

  private drawBanners(W: number, H: number): void {
    const ctx = this.ctx;
    this.banners = this.banners.filter((b) => this.now - b.t0 < 2200);
    for (const b of this.banners) {
      const t = (this.now - b.t0) / 2200;
      const a = t < 0.15 ? t / 0.15 : t > 0.8 ? (1 - t) / 0.2 : 1;
      // just below the HUD panels, so banners never cover the missions
      const y = Math.max(H * 0.18, this.insets.top + 34) - (1 - Math.min(1, t / 0.15)) * 20;
      ctx.globalAlpha = a;
      ctx.font = `800 ${Math.max(18, Math.min(34, W / 18))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(b.text).width;
      ctx.fillStyle = 'rgba(30,30,30,0.94)';
      ctx.beginPath();
      ctx.roundRect(W / 2 - tw / 2 - 20, y - 26, tw + 40, 52, 26);
      ctx.fill();
      ctx.strokeStyle = 'rgba(185,220,114,0.6)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = ACCENT;
      ctx.fillText(b.text, W / 2, y + 1);
    }
    ctx.globalAlpha = 1;
  }
}

/** Centroid of wedge w of a cell, in world units (hex radius 1). */
function wedgeWorld(c: { q: number; r: number }, w: number): { x: number; y: number } {
  const p = hexToPixel(c.q, c.r, 1);
  const a = (w * Math.PI) / 3;
  return { x: p.x + Math.cos(a) * 0.55, y: p.y + Math.sin(a) * 0.55 };
}

/** Mix two #rrggbb colours: t=0 gives a, t=1 gives b. */
function mix(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (sh: number) => {
    const v = Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t);
    return v.toString(16).padStart(2, '0');
  };
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}

/** Base colours darkened for wedges whose region is still open. */
const DIMMED = COLORS.map((c) => mix(c.base, '#000000', 0.26));

/** Tiles are drawn a little smaller than their cell, which leaves the dark gap between neighbours. */
const TILE_SCALE = 0.92;

/** Hexagon with softly rounded corners (pointy-top, radius s). */
function roundedHexPath(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  const r = s * 0.14;
  const pts = Array.from({ length: 6 }, (_, i) => corner(i, s));
  ctx.beginPath();
  ctx.moveTo(x + (pts[5].x + pts[0].x) / 2, y + (pts[5].y + pts[0].y) / 2);
  for (let i = 0; i < 6; i++) {
    const p = pts[i];
    const n = pts[(i + 1) % 6];
    ctx.arcTo(x + p.x, y + p.y, x + n.x, y + n.y, r);
  }
  ctx.closePath();
}

/** Flat-coloured tile: six wedges clipped to a rounded hexagon. */
function paintTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  tile: Tile,
  scored: boolean[] | null,
  patterns: (CanvasPattern | null)[] | null,
  dpr: number,
  fade?: { into: string; amount: number },
): void {
  ctx.save();
  roundedHexPath(ctx, x, y, s);
  ctx.clip();
  const big = s * 1.2; // wedges overshoot the rounded clip so the rim stays clean
  // Same-coloured neighbouring wedges are filled as one polygon, so no anti-aliasing seams show inside a colour.
  const shade = (w: number) => {
    let col = scored && !scored[w] ? DIMMED[tile[w]] : COLORS[tile[w]].base;
    // ghosts are faded by mixing into the slot colour (opaque), so no alpha seams show
    if (fade) col = mix(col, fade.into, fade.amount);
    return col;
  };
  let start = 0;
  while (start < 6 && shade(start) === shade((start + 5) % 6)) start++;
  if (start === 6) {
    ctx.fillStyle = shade(0);
    ctx.fillRect(x - big, y - big, big * 2, big * 2);
  } else {
    for (let i = 0; i < 6; ) {
      const w0 = (start + i) % 6;
      const col = shade(w0);
      let len = 1;
      while (i + len < 6 && shade((start + i + len) % 6) === col) len++;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k <= len; k++) {
        const p = corner(w0 + k, big);
        ctx.lineTo(x + p.x, y + p.y);
      }
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.stroke();
      i += len;
    }
  }
  if (patterns) {
    for (let w = 0; w < 6; w++) {
      const pat = patterns[tile[w]];
      if (!pat) continue;
      const a = corner(w, big * 0.97);
      const b = corner(w + 1, big * 0.97);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + a.x, y + a.y);
      ctx.lineTo(x + b.x, y + b.y);
      ctx.closePath();
      pat.setTransform(new DOMMatrix().scale(1 / dpr));
      ctx.fillStyle = pat;
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Draw a tile into a small standalone canvas (the tray slots and the dragged copy). */
export function drawTileIcon(canvas: HTMLCanvasElement, tile: Tile | null): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  if (!tile) return;
  const s = (Math.min(rect.width / SQRT3, rect.height / 2) * 0.92) * TILE_SCALE;
  paintTile(ctx, rect.width / 2, rect.height / 2, s, tile, null, null, dpr);
}

function drawCross(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, r * 0.28);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - r, y - r);
  ctx.lineTo(x + r, y + r);
  ctx.moveTo(x + r, y - r);
  ctx.lineTo(x - r, y + r);
  ctx.stroke();
  ctx.restore();
}

/** Tray icon for a special tile. */
export function drawSpecialIcon(canvas: HTMLCanvasElement, sp: Special): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  const s = Math.min(rect.width / SQRT3, rect.height / 2) * 0.92 * TILE_SCALE;
  const x = rect.width / 2;
  const y = rect.height / 2;
  if (sp.kind === 'joker') {
    paintTile(ctx, x, y, s, [0, 1, 2, 3, 0, 2], null, null, dpr);
    // a white star: "fits anything"
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? s * 0.2 : s * 0.48;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#0b0b0b';
    ctx.stroke();
  } else if (sp.kind === 'eraser') {
    roundedHexPath(ctx, x, y, s);
    ctx.fillStyle = '#2c2c2c';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = ERASE;
    ctx.stroke();
    drawCross(ctx, x, y, s * 0.35, ERASE);
  } else if (sp.tile) {
    paintTile(ctx, x, y, s, sp.tile, null, null, dpr);
    roundedHexPath(ctx, x, y, s * 0.9);
    ctx.lineWidth = Math.max(2, s * 0.09);
    ctx.strokeStyle = GOLD;
    ctx.stroke();
  }
}
