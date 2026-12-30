import { GOLD, PAPER, palette } from './palette';
import type { Cell, ClearedTile, Game, Region, Special } from './game';
import { shapeFor, type GridCell, type Layout, type Pt } from './grid';
import type { Tile } from './tiles';
import { DECOR, type Sprite } from './decor-atlas';
import { decorImage, TEXTURE_SPAN, textureImages, theme, type Swatch, type Theme } from './theme';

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
  /** Per wedge: ms after t0 at which its flash starts, so the light sweeps out from the placed tile. */
  delays: number[];
  t0: number;
  end: number;
}

/** A placed tile: an expanding outline, and a glint on every edge that matched a neighbour. */
interface Landing {
  k: string;
  edges: number[];
  t0: number;
}

/** The regions the held tile would close on the spot it is snapped to, and the points it would score. */
export interface MovePreview {
  k: string;
  regions: Array<{ color: number; wedges: Array<[string, number]>; points: number }>;
  points: number;
  /** Tiles that would leave the board. */
  clears: string[];
}

/** A tile that has left the board but is still being drawn. */
interface Leaving extends ClearedTile {
  t0: number;
  puffed: boolean;
}

/** A drop that did not fit: the cell, and its edges whose colours clash. */
interface Reject {
  k: string;
  bad: number[];
  t0: number;
}

interface Banner {
  text: string;
  t0: number;
}

/** A spot where the tile being dragged would fit, already turned to the rotation it would use. */
export interface Ghost {
  k: string;
  rot: number;
  tile: Tile;
  /** Gold special: drawn with a gold rim. */
  gold?: boolean;
}

/** The game's typeface (see style.css), for text on the canvas. */
const FONT = "Gabarito, 'Trebuchet MS', sans-serif";

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

/** Small repeating textures so colors are also told apart by pattern (colour-blind friendly). */
function makePatterns(ctx: CanvasRenderingContext2D, scale: number): (CanvasPattern | null)[] {
  return theme().colors.map((col, i) => {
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
  /** CSS pixels per world unit (current camera zoom; a hexagon has radius 1). */
  size = 30;
  private layout: Layout | null = null;
  /** Camera: world point shown at the canvas centre, and zoom. Eased towards `camTarget`. */
  private cam = { wx: 0, wy: 0, size: 0 };
  private camTarget = { wx: 0, wy: 0, size: 30 };
  private patternSize = 0;
  private patternTheme: Theme | null = null;
  /** How tiles are filled this frame (flat colours or world-anchored textures). */
  private skin: Skin | null = null;
  /** Clouds drifting over the board (themes with decorations), in world units. */
  private clouds: Cloud[] = [];
  private landmarks = new WeakMap<Region, Landmark[]>();
  private cloudAlpha = 0;
  private nextCloud = 0;
  private dt = 16;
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
  private rejects: Reject[] = [];
  private landings: Landing[] = [];
  private preview: MovePreview | null = null;
  /** Screen-edge glow for chains: start time and strength (0..1). */
  private glowFx = { t0: -1e9, power: 0 };
  private shake = { mag: 0, t0: 0 };
  private placedAt = new Map<string, number>();
  /** Frame time, set at the start of every draw. */
  private now = 0;

  private leaving: Leaving[] = [];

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
    this.layout = game.layout;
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
    this.leaving = [];
    this.layout = game.layout;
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
    const add = (g: GridCell) => {
      for (const p of g.poly) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
    };
    if (game.opts.clear) {
      // the board empties and fills again: frame all of it, so the camera does not swing in and out
      for (const c of game.cells.values()) add(c.g);
    } else for (const c of game.cells.values()) {
      if (!c.tile) continue;
      add(c.g);
      for (let e = 0; e < c.n; e++) {
        const nb = game.neighbour(c, e);
        if (nb) add(nb[0].g);
      }
    }
    if (minX === Infinity) add(game.layout.cells.get(game.layout.start)!);
    const pad = 0.45;
    const bw = maxX - minX + 2 * pad;
    const bh = maxY - minY + 2 * pad;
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
    this.dt = dt;
    this.lastFrame = this.now;
    if (!this.cam.size) this.cam = { ...this.camTarget };
    const k = 1 - Math.exp(-dt / 320);
    this.cam.wx += (this.camTarget.wx - this.cam.wx) * k;
    this.cam.wy += (this.camTarget.wy - this.cam.wy) * k;
    this.cam.size += (this.camTarget.size - this.cam.size) * k;
    this.size = this.cam.size;
    // patterns are drawn at board scale; rebuild them when the zoom has changed noticeably
    if (!this.patternSize || Math.abs(this.size / this.patternSize - 1) > 0.12 || this.patternTheme !== theme()) {
      this.patternTheme = theme();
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

  private cell(k: string): GridCell {
    return this.layout!.cells.get(k)!;
  }

  /** Screen position of a cell's centre. */
  center(k: string): { x: number; y: number } {
    const g = this.cell(k);
    return this.toScreen(g.x, g.y);
  }

  /** CSS size of the dragged tile's canvas, so it matches the tiles on the board. */
  dragBox(minUnit = 0): { w: number; h: number; unit: number } {
    const l = this.layout!;
    const unit = Math.max(this.size, minUnit);
    const b = layoutBounds(l);
    return { w: (b.w * unit) / ICON_FILL, h: (b.h * unit) / ICON_FILL, unit };
  }

  // ---- effect triggers ----

  /** Tiles that left the board stay visible until their regions have lit up, then shrink away one after another. */
  tilesCleared(tiles: ClearedTile[], delay: number): void {
    const t0 = performance.now() + delay;
    tiles.forEach((c, i) => this.leaving.push({ ...c, t0: t0 + i * 45, puffed: false }));
  }

  private drawLeaving(game: Game): void {
    this.leaving = this.leaving.filter((l) => this.now < l.t0 + 340 && !game.cells.get(l.k)?.tile);
    for (const l of this.leaving) {
      const t = Math.max(0, (this.now - l.t0) / 340);
      // a small swell, then it shrinks to nothing
      const s = t < 0.25 ? 1 + 0.32 * t : 1.08 * (1 - easeOutCubic((t - 0.25) / 0.75) * 0.98);
      this.drawTile(l.k, l.tile, null, 1, s, false);
      if (l.gold) this.goldRim(l.k, s);
      if (t <= 0 || l.puffed) continue;
      l.puffed = true;
      const g = this.cell(l.k);
      for (let i = 0; i < 9; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = (0.5 + Math.random() * 1.4) / 30;
        this.particles.push({ x: g.x, y: g.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 22 + Math.random() * 16, color: theme().colors[l.tile[i % l.tile.length]].light, size: (1.4 + Math.random() * 2) / 30 });
      }
    }
  }

  tilePlaced(game: Game, k: string): void {
    const now = performance.now();
    this.placedAt.set(k, now);
    const cell = game.cells.get(k);
    if (!cell) return;
    const edges: number[] = [];
    for (let e = 0; e < cell.n; e++) if (game.neighbour(cell, e)?.[0].tile) edges.push(e);
    this.landings.push({ k, edges, t0: now });
    // a puff of dust from the tile's corners
    const g = cell.g;
    const tint = theme().colors[cell.tile ? cell.tile[0] : 0].light;
    for (let i = 0; i < g.poly.length; i++) {
      const c = g.poly[i];
      const dx = c.x - g.x;
      const dy = c.y - g.y;
      const len = Math.hypot(dx, dy) || 1;
      for (let j = 0; j < 2; j++) {
        const sp = (0.6 + Math.random() * 0.8) / 30;
        this.particles.push({
          x: g.x + dx * 0.9,
          y: g.y + dy * 0.9,
          vx: (dx / len) * sp + (Math.random() - 0.5) * 0.01,
          vy: (dy / len) * sp + (Math.random() - 0.5) * 0.01,
          life: 0,
          max: 16 + Math.random() * 10,
          color: j ? 'rgba(255,255,255,0.8)' : tint,
          size: (1.2 + Math.random() * 1.6) / 30,
        });
      }
    }
  }

  /** The held tile is over a spot (or over none): what it would close there. */
  setPreview(p: MovePreview | null): void {
    this.preview = p && p.regions.length ? p : null;
  }

  /** A soft glow around the screen edges for chains; stronger for longer chains. */
  chainGlow(power: number): void {
    this.glowFx = { t0: performance.now(), power: Math.max(0, Math.min(1, power)) };
  }

  regionClosed(game: Game, region: Region, order: number, origin?: string): void {
    const t0 = performance.now() + order * 140;
    const o = origin ? game.cells.get(origin)?.g : undefined;
    const delays = region.wedges.map(([k, w]) => {
      if (!o) return 0;
      const p = wedgeWorld(game.cells.get(k)!.g, w);
      return Math.hypot(p.x - o.x, p.y - o.y) * 55;
    });
    this.flashes.push({ wedges: region.wedges, delays, t0, end: t0 + Math.max(0, ...delays) + 600 });
    let sx = 0;
    let sy = 0;
    for (const [k, w] of region.wedges) {
      const p = wedgeWorld(game.cells.get(k)!.g, w);
      sx += p.x;
      sy += p.y;
    }
    const x = sx / region.wedges.length;
    const y = sy / region.wedges.length;
    const col = theme().colors[region.color];
    this.popups.push({
      x,
      y,
      text: `+${region.points}`,
      sub: region.big ? `${region.wedges.length} dilim · ×2` : `${region.wedges.length} dilim`,
      color: col.light,
      t0,
      big: region.big,
    });
    const n = Math.min(80, 10 + region.wedges.length * 3);
    for (let i = 0; i < n; i++) {
      const [k, w] = region.wedges[i % region.wedges.length];
      const p = wedgeWorld(game.cells.get(k)!.g, w);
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
    if (region.big) this.shake = { mag: Math.min(10, 2 + (region.wedges.length / game.n) * 1.2), t0 };
  }

  /** Gold tiles carry a gold rim. */
  private goldRim(k: string, scale: number, alpha = 1): void {
    const ctx = this.ctx;
    const g = this.cell(k);
    const { x, y } = this.center(k);
    ctx.save();
    ctx.globalAlpha = alpha;
    roundedPolyPath(ctx, x, y, tileOf(g), this.size * scale * 0.9);
    ctx.lineWidth = Math.max(2, this.size * 0.09);
    ctx.strokeStyle = GOLD;
    ctx.stroke();
    ctx.restore();
  }

  /** Floating text for chain bonuses, shown over the placed tile. */
  chainPopup(k: string, text: string, sub: string, delayMs: number): void {
    const p = this.cell(k);
    this.popups.push({ x: p.x, y: p.y - 0.4, text, sub, color: GOLD, t0: performance.now() + delayMs, big: true });
  }

  /** Show why a dropped tile did not fit: the cell outlined in red, clashing edges drawn thick. */
  reject(k: string, bad: number[]): void {
    this.rejects = [{ k, bad, t0: performance.now() }];
    this.shake = { mag: 4, t0: performance.now() };
  }

  /** The cell whose centre is nearest to a screen point (client px), if the point is on or next to it. */
  cellNear(game: Game, clientX: number, clientY: number): string | null {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: string | null = null;
    let bestD = this.size * layoutReach(game.layout);
    for (const c of game.cells.values()) {
      const p = this.toScreen(c.g.x, c.g.y);
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) {
        bestD = d;
        best = c.k;
      }
    }
    return best;
  }

  private drawRejects(): void {
    const ctx = this.ctx;
    this.rejects = this.rejects.filter((r) => this.now - r.t0 < 1400);
    for (const r of this.rejects) {
      const t = (this.now - r.t0) / 1400;
      const a = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      const g = this.cell(r.k);
      const { x, y } = this.center(r.k);
      ctx.save();
      ctx.globalAlpha = a;
      roundedPolyPath(ctx, x, y, tileOf(g), this.size);
      ctx.fillStyle = 'rgba(255,90,90,0.12)';
      ctx.fill();
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(255,120,120,0.7)';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(4, this.size * 0.12);
      ctx.strokeStyle = '#ff5a5a';
      const n = g.poly.length;
      for (const e of r.bad) {
        const p = this.toScreen(g.poly[e].x, g.poly[e].y);
        const q = this.toScreen(g.poly[(e + 1) % n].x, g.poly[(e + 1) % n].y);
        // a little shorter than the edge, so neighbouring clashes read as separate marks
        const ix = (q.x - p.x) * 0.12;
        const iy = (q.y - p.y) * 0.12;
        ctx.beginPath();
        ctx.moveTo(p.x + ix, p.y + iy);
        ctx.lineTo(q.x - ix, q.y - iy);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /** `alone`: takes the place of banners still showing. */
  banner(text: string, alone = false): void {
    if (alone) this.banners = [];
    this.banners.push({ text, t0: performance.now() });
  }

  // ---- drawing ----

  draw(game: Game, ghosts: Ghost[], target: string | null, dragging = ghosts.length > 0): void {
    const ctx = this.ctx;
    this.ensureSize(game);
    this.now = performance.now();
    this.stepCamera();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const W = this.canvas.width / this.dpr;
    const H = this.canvas.height / this.dpr;
    ctx.fillStyle = palette().ground;
    ctx.fillRect(0, 0, W, H);
    // textures are anchored to the world origin, so a field of grass runs on seamlessly from tile to tile
    const o = this.toScreen(0, 0);
    this.skin = skinFor(ctx, o.x, o.y, this.size, this.dpr);

    ctx.save();
    const st = (this.now - this.shake.t0) / 400;
    if (st >= 0 && st < 1) {
      const m = this.shake.mag * (1 - st);
      ctx.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m);
    }

    this.drawZoneLines(game);
    for (const c of game.cells.values()) {
      // rocks and ×2 cells of a ring that is still closed wait until the camera has room for them
      if (!c.tile && !game.zones[c.zone]?.unlocked && !this.isFree(this.center(c.k), c.g.inr * this.size)) continue;
      if (c.rock) this.drawRock(c);
      else if (c.bonus && !c.tile) this.drawBonusCell(c);
      if (!c.tile) continue;
      const sc = this.placeScale(c.k);
      this.drawTile(c.k, c.tile, c.scored, 1, sc);
      if (c.gold) this.goldRim(c.k, sc);
      if (c.bonus) this.bonusTag(c);
    }
    this.drawLeaving(game);
    this.drawLandings();
    this.drawLandmarks(game, dragging);
    this.drawFlashes(game);
    this.drawClouds(game, dragging);
    this.drawGhosts(ghosts, target);
    if (dragging && this.preview && this.preview.k === target) this.drawPreview(game, this.preview);
    this.drawRejects();
    this.drawParticles();
    this.drawPopups();
    ctx.restore();
    this.drawGlow(W, H);
    this.drawBanners(W, H);
  }

  /** Expanding outline and edge glints of freshly placed tiles. */
  private drawLandings(): void {
    const ctx = this.ctx;
    this.landings = this.landings.filter((l) => this.now - l.t0 < 520);
    for (const l of this.landings) {
      const t = (this.now - l.t0) / 520;
      const g = this.cell(l.k);
      const { x, y } = this.center(l.k);
      ctx.save();
      // ripple
      ctx.globalAlpha = 0.55 * (1 - t);
      roundedPolyPath(ctx, x, y, tileOf(g), this.size * (1 + 0.45 * easeOutCubic(t)));
      ctx.lineWidth = Math.max(1.5, this.size * 0.05) * (1 - t * 0.6);
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      // glints on matched edges, a little after the tile lands
      const e = Math.max(0, Math.min(1, (t - 0.15) / 0.85));
      if (e > 0) {
        ctx.globalAlpha = 0.9 * Math.sin(Math.PI * e);
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(2, this.size * 0.07);
        ctx.strokeStyle = '#fffbe6';
        ctx.shadowColor = 'rgba(255,240,180,0.9)';
        ctx.shadowBlur = this.size * 0.3;
        const n = g.poly.length;
        for (const ed of l.edges) {
          const p = this.toScreen(g.poly[ed].x, g.poly[ed].y);
          const q = this.toScreen(g.poly[(ed + 1) % n].x, g.poly[(ed + 1) % n].y);
          const ix = (q.x - p.x) * 0.18;
          const iy = (q.y - p.y) * 0.18;
          ctx.beginPath();
          ctx.moveTo(p.x + ix, p.y + iy);
          ctx.lineTo(q.x - ix, q.y - iy);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  /** Regions the held tile would close: lit in their colour, with the points the move would score. */
  private drawPreview(game: Game, pv: MovePreview): void {
    const ctx = this.ctx;
    const pulse = 0.5 + 0.5 * Math.sin(this.now / 180);
    ctx.save();
    for (const r of pv.regions) {
      ctx.fillStyle = theme().colors[r.color].light;
      ctx.globalAlpha = 0.22 + 0.22 * pulse;
      for (const [k, w] of r.wedges) {
        const cell = game.cells.get(k);
        if (!cell) continue;
        const g = cell.g;
        const o = this.toScreen(g.x, g.y);
        const a = this.toScreen(g.poly[w].x, g.poly[w].y);
        const b = this.toScreen(g.poly[(w + 1) % g.poly.length].x, g.poly[(w + 1) % g.poly.length].y);
        ctx.beginPath();
        ctx.moveTo(o.x, o.y);
        ctx.lineTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.closePath();
        ctx.fill();
      }
    }
    // tiles that would leave the board get a paper-coloured rim
    ctx.globalAlpha = 0.55 + 0.35 * pulse;
    ctx.lineWidth = Math.max(2, this.size * 0.06);
    ctx.strokeStyle = PAPER;
    for (const k of pv.clears) {
      const c = this.center(k);
      roundedPolyPath(ctx, c.x, c.y, tileOf(this.cell(k)), this.size);
      ctx.stroke();
    }
    // points tag above the spot
    const { x, y } = this.center(pv.k);
    const fs = Math.max(13, Math.min(22, this.size * 0.45));
    const text = `+${pv.points}`;
    ctx.globalAlpha = 1;
    ctx.font = `800 ${fs}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(text).width + fs * 0.8;
    const ty = y - this.size * 1.15 - pulse * 2;
    ctx.fillStyle = PAPER;
    ctx.beginPath();
    ctx.roundRect(x - tw / 2, ty - fs * 0.75, tw, fs * 1.5, 5);
    ctx.fill();
    ctx.fillStyle = palette().deep;
    ctx.fillText(text, x, ty + 1);
    ctx.restore();
  }

  /** Chain glow: the screen edges light up in the accent colour and fade. */
  private drawGlow(W: number, H: number): void {
    const t = (this.now - this.glowFx.t0) / 900;
    if (t < 0 || t >= 1 || this.glowFx.power <= 0) return;
    const ctx = this.ctx;
    const a = (t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85) * (0.25 + 0.35 * this.glowFx.power);
    const r = Math.hypot(W, H) / 2;
    const grad = ctx.createRadialGradient(W / 2, H / 2, r * 0.55, W / 2, H / 2, r);
    grad.addColorStop(0, 'rgba(245,207,116,0)');
    grad.addColorStop(1, `rgba(245,207,116,${a})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  /** Ghost tiles on every spot where the dragged tile fits; the one it would drop on is solid. */
  private drawGhosts(ghosts: Ghost[], target: string | null): void {
    const ctx = this.ctx;
    const pulse = 0.5 + 0.5 * Math.sin(this.now / 260);
    for (const g of ghosts) {
      const hit = g.k === target;
      const { x, y } = this.center(g.k);
      const cell = this.cell(g.k);
      const outline = () => roundedPolyPath(ctx, x, y, tileOf(cell), this.size);
      this.drawTile(g.k, g.tile, null, hit ? 1 : 0.3 + 0.1 * pulse, 1);
      if (g.gold) this.goldRim(g.k, 1, hit ? 1 : 0.4);
      if (!hit) continue;
      outline();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = PAPER;
      ctx.stroke();
    }
  }

  /** Nearest ghost to a point on screen, if it is close enough to snap to. */
  snapTarget(ghosts: Ghost[], clientX: number, clientY: number): Ghost | null {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: Ghost | null = null;
    let bestD = this.size * (this.layout ? layoutReach(this.layout) : 1) * 1.1;
    for (const g of ghosts) {
      const c = this.center(g.k);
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

  /** A rock: a dark stone tile (with the theme's rock sprite when it has one). It closes the regions facing it. */
  private drawRock(c: Cell): void {
    const ctx = this.ctx;
    const { x, y } = this.center(c.k);
    const shape = tileOf(c.g);
    const s = this.size;
    ctx.save();
    roundedPolyPath(ctx, x, y, shape, s);
    const grd = ctx.createLinearGradient(x, y - c.g.inr * s, x, y + c.g.inr * s);
    grd.addColorStop(0, '#4a4640');
    grd.addColorStop(1, '#2c2925');
    ctx.fillStyle = grd;
    ctx.fill();
    ctx.clip();
    const img = decorImage();
    const sp = DECOR.rock4;
    if (img && sp) {
      ctx.imageSmoothingEnabled = false;
      const w = c.g.inr * s * 1.5;
      const h = (w * sp.h) / sp.w;
      ctx.drawImage(img, sp.x, sp.y, sp.w, sp.h, x - w / 2, y - h / 2, w, h);
    } else {
      // a simple stone: a lumpy grey blob with a light top
      const r = c.g.inr * s * 0.55;
      ctx.beginPath();
      const pts = 7;
      for (let i = 0; i <= pts; i++) {
        const a = (i / pts) * Math.PI * 2;
        const rr = r * (0.82 + 0.18 * Math.sin(i * 2.3 + c.g.x));
        ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.8);
      }
      ctx.fillStyle = '#6d675f';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(x - r * 0.15, y - r * 0.28, r * 0.5, r * 0.22, -0.2, 0, Math.PI * 2);
      ctx.fillStyle = '#8b847a';
      ctx.fill();
    }
    ctx.restore();
  }

  /** An empty ×2 cell: a dashed outline and its label. */
  private drawBonusCell(c: Cell): void {
    const ctx = this.ctx;
    const { x, y } = this.center(c.k);
    ctx.save();
    roundedPolyPath(ctx, x, y, tileOf(c.g), this.size);
    ctx.fillStyle = 'rgba(245,207,116,0.07)';
    ctx.fill();
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(245,207,116,0.55)';
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(245,207,116,0.85)';
    ctx.font = `700 ${Math.round(Math.max(10, c.g.inr * this.size * 0.55))}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('×2', x, y + 1);
    ctx.restore();
  }

  /** A small ×2 tag on a tile that sits on a ×2 cell. */
  private bonusTag(c: Cell): void {
    const ctx = this.ctx;
    const { x, y } = this.center(c.k);
    const r = Math.max(7, c.g.inr * this.size * 0.26);
    const ty = y - c.g.inr * this.size * 0.5;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, ty, r, 0, Math.PI * 2);
    ctx.fillStyle = palette().deep;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = GOLD;
    ctx.stroke();
    ctx.fillStyle = GOLD;
    ctx.font = `700 ${Math.round(r * 1.05)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('×2', x, ty + 0.5);
    ctx.restore();
  }

  /** Draw a placed or ghost tile. Open (unscored) wedges are dimmed so closed regions stand out. */
  drawTile(k: string, tile: Tile, scored: boolean[] | null, alpha: number, scale: number, decorated = true): void {
    const g = this.cell(k);
    const { x, y } = this.center(k);
    const fade = alpha < 1 ? { into: palette().raised, amount: 1 - alpha } : undefined;
    const decor = alpha < 1 || !decorated ? null : this.decorFor(k, tile);
    paintTile(this.ctx, x, y, tileOf(g), this.size * scale, tile, scored, this.skin!, this.patternsOn ? this.patterns : null, this.dpr, fade, decor);
  }

  /**
   * The decoration (bush, rock, ...) a placed tile carries, if any. Chosen from the cell's key, so a tile keeps
   * its decoration; it sits on the tile's longest colour run and is animated when the sprite has frames.
   */
  private decorFor(k: string, tile: Tile): Decor | null {
    const t = theme();
    const img = decorImage(t);
    if (!t.decor || !img) return null;
    const h = hash(k);
    if (h % 100 >= DECOR_CHANCE) return null;
    const { w0, len } = longestRun(tile);
    const opts = t.decor.byColor[tile[w0]];
    if (!opts?.length) return null;
    const sp = DECOR[opts[(h >>> 7) % opts.length]];
    const frame = sp.n > 1 ? Math.floor(this.now / (FRAME_MS[sp.n] ?? 120) + (h >>> 11)) % sp.n : 0;
    return { img, sp, frame, w0, len, jx: ((h >>> 3) & 15) / 15 - 0.5, jy: ((h >>> 19) & 15) / 15 - 0.5 };
  }

  /**
   * Closed regions turn into little landscapes (themes with decorations): trees grow on forests, sheep graze on
   * fields, gold stones turn up on earth and ducks swim on water. One landmark per tile's worth of slices, up to
   * three. They stand on their spot, drawn back to front, and fade while a tile is dragged so ghosts stay clear.
   */
  private drawLandmarks(game: Game, dragging: boolean): void {
    const t = theme();
    const img = decorImage(t);
    if (!t.decor || !img) return;
    const all: Landmark[] = [];
    for (const r of game.closedRegions) {
      let ls = this.landmarks.get(r);
      if (!ls) {
        ls = makeLandmarks(game, r, t.decor.landmarks[r.color] ?? [], this.now);
        this.landmarks.set(r, ls);
      }
      // a landmark goes with its tile when that leaves the board
      all.push(...ls.filter((l) => {
        const c = game.cells.get(l.k)!;
        return c.tile && c.placedTurn <= r.turn;
      }));
    }
    if (!all.length) return;
    all.sort((a, b) => a.y - b.y);
    const ctx = this.ctx;
    ctx.save();
    ctx.imageSmoothingEnabled = this.size * DECOR_TEXEL * this.dpr < 2;
    ctx.globalAlpha = dragging ? 0.35 : 1;
    for (const l of all) {
      const age = (this.now - l.t0) / 420;
      if (age < 0) continue;
      const pop = age >= 1 ? 1 : easeOutBack(age);
      const sp = DECOR[l.name];
      const frame = sp.n > 1 ? Math.floor(this.now / (FRAME_MS[sp.n] ?? 150) + l.phase) % sp.n : 0;
      const h = l.h * this.size * pop;
      const w = (h * sp.w) / sp.h;
      const p = this.toScreen(l.x, l.y);
      ctx.drawImage(img, sp.x + frame * sp.w, sp.y, sp.w, sp.h, p.x - w / 2, p.y - h * 0.9, w, h);
    }
    ctx.restore();
  }

  /**
   * Clouds drift slowly over the board. Only their shadows are drawn: they darken the land they pass over and
   * vanish over the dark background, so they never hide a tile. They fade further while a tile is being dragged.
   */
  private drawClouds(game: Game, dragging: boolean): void {
    const t = theme();
    const img = decorImage(t);
    if (!t.decor || !img) {
      this.clouds.length = 0;
      this.cloudAlpha = 0;
      this.nextCloud = 0;
      return;
    }
    const ctx = this.ctx;
    const viewW = this.canvas.clientWidth / this.size;
    const viewH = this.canvas.clientHeight / this.size;
    const left = this.cam.wx - viewW / 2;
    const right = this.cam.wx + viewW / 2;
    const spawn = (inside: boolean) => {
      const fits = t.decor!.clouds.filter((n) => DECOR[n].w * CLOUD_TEXEL < viewW * 0.65);
      const name = fits.length ? fits[Math.floor(Math.random() * fits.length)] : t.decor!.clouds[t.decor!.clouds.length - 1];
      const w = DECOR[name].w * CLOUD_TEXEL;
      this.clouds.push({
        name,
        wx: inside ? left + Math.random() * viewW : left - w / 2,
        wy: this.cam.wy + (Math.random() - 0.5) * viewH * 0.7,
        v: 0.12 + Math.random() * 0.1,
      });
    };
    // two clouds already in view when the theme starts, then a new one every few seconds (at most two)
    if (!this.nextCloud) {
      spawn(true);
      spawn(true);
      this.nextCloud = this.now + 8000;
    } else if (this.clouds.length < 2 && this.now >= this.nextCloud) {
      spawn(false);
      this.nextCloud = this.now + 6000 + Math.random() * 8000;
    }
    const target = dragging ? 0.06 : 0.2;
    this.cloudAlpha += (target - this.cloudAlpha) * (1 - Math.exp(-this.dt / 250));
    ctx.save();
    // shadows fall on the land only
    ctx.beginPath();
    for (const c of game.cells.values()) {
      if (!c.tile) continue;
      const p = this.toScreen(c.g.x, c.g.y);
      roundedPolyPath(ctx, p.x, p.y, tileOf(c.g), this.size * this.placeScale(c.k), false);
    }
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = this.cloudAlpha;
    this.clouds = this.clouds.filter((c) => {
      const sp = DECOR[c.name];
      c.wx += (c.v * this.dt) / 1000;
      const w = sp.w * CLOUD_TEXEL;
      if (c.wx - w / 2 > right) return false;
      const p = this.toScreen(c.wx, c.wy);
      const dw = w * this.size;
      const dh = sp.h * CLOUD_TEXEL * this.size;
      ctx.drawImage(silhouette(img, c.name), p.x - dw / 2, p.y - dh / 2, dw, dh);
      return true;
    });
    ctx.restore();
  }

  /** Is a circle on the part of the canvas that no panel or text covers? */
  private isFree(p: Pt, r: number): boolean {
    const { left, top, right, bottom } = this.insets;
    return p.x - r >= left - 8 && p.y - r >= top - 8 && p.x + r <= this.canvas.clientWidth - right + 8 && p.y + r <= this.canvas.clientHeight - bottom + 4;
  }

  private drawZoneLines(game: Game): void {
    const ctx = this.ctx;
    ctx.save();
    // only on the free part of the board: never behind the score and the missions
    ctx.beginPath();
    ctx.rect(Math.max(0, this.insets.left - 8), this.insets.top > 40 ? this.insets.top - 4 : 0, this.canvas.clientWidth, this.canvas.clientHeight);
    ctx.clip();
    ctx.lineCap = 'round';
    for (const c of game.cells.values()) {
      const poly = c.g.poly;
      for (let d = 0; d < c.n; d++) {
        const n = game.neighbour(c, d)?.[0];
        if (n && (n.zone <= c.zone || game.opts.clear)) continue;
        // boundary between this zone and an outer zone (or the board's edge)
        const outer = n ? game.zones[n.zone] : null;
        const a = this.toScreen(poly[d].x, poly[d].y);
        const b = this.toScreen(poly[(d + 1) % c.n].x, poly[(d + 1) % c.n].y);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        if (!outer) {
          ctx.strokeStyle = 'rgba(255,255,255,0.05)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([]);
        } else if (outer.unlocked) {
          ctx.strokeStyle = 'rgba(255,255,255,0.05)';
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
      const a = (sides[z.idx % sides.length] * Math.PI) / 3 + 0.12;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      // the outermost cell of the zone in that direction, badge on its outer side
      let far: Cell | null = null;
      for (const k of z.cells) {
        const c = game.cells.get(k)!;
        if (c.ring === z.maxRing && (!far || c.g.x * dx + c.g.y * dy > far.g.x * dx + far.g.y * dy)) far = c;
      }
      // only locked rings and the cheaper "continue" rings get a badge
      if (!far || (z.unlocked && z.value === 1)) continue;
      const p = this.toScreen(far.g.x + dx * far.g.inr, far.g.y + dy * far.g.inr);
      const bx = p.x;
      const by = p.y;
      const r = Math.min(14, Math.max(9, this.size * 0.3));
      if (!this.isFree(p, r)) continue;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fillStyle = palette().raised;
      ctx.fill();
      if (z.unlocked) {
        ctx.fillStyle = GOLD;
        ctx.font = `700 ${Math.round(r * 0.95)}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`×${z.value === 0.5 ? '½' : z.value}`, bx, by + 1);
      } else {
        // a small padlock
        ctx.fillStyle = ctx.strokeStyle = palette().muted;
        ctx.beginPath();
        ctx.roundRect(bx - r * 0.42, by - r * 0.08, r * 0.84, r * 0.6, r * 0.1);
        ctx.fill();
        ctx.lineWidth = Math.max(1.2, r * 0.16);
        ctx.beginPath();
        ctx.arc(bx, by - r * 0.16, r * 0.26, Math.PI, 0);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  private drawFlashes(game: Game): void {
    const ctx = this.ctx;
    this.flashes = this.flashes.filter((f) => this.now < f.end);
    for (const f of this.flashes) {
      for (let i = 0; i < f.wedges.length; i++) {
        const t = (this.now - f.t0 - f.delays[i]) / 600;
        if (t < 0 || t >= 1) continue;
        // quick rise, slow fade
        const al = t < 0.12 ? t / 0.12 : 1 - (t - 0.12) / 0.88;
        ctx.fillStyle = `rgba(255,255,255,${0.8 * al})`;
        const [k, w] = f.wedges[i];
        const g = game.cells.get(k)!.g;
        const o = this.toScreen(g.x, g.y);
        const a = this.toScreen(g.poly[w].x, g.poly[w].y);
        const b = this.toScreen(g.poly[(w + 1) % g.poly.length].x, g.poly[(w + 1) % g.poly.length].y);
        ctx.beginPath();
        ctx.moveTo(o.x, o.y);
        ctx.lineTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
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
      ctx.font = `900 ${fs}px ${FONT}`;
      ctx.lineWidth = 5;
      ctx.strokeStyle = palette().ground;
      ctx.strokeText(p.text, px, py - rise);
      ctx.fillStyle = p.big ? GOLD : PAPER;
      ctx.fillText(p.text, px, py - rise);
      ctx.font = `700 ${fs * 0.45}px ${FONT}`;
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
      const fs = Math.max(17, Math.min(26, W / 24));
      ctx.font = `700 ${fs}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = Math.min(ctx.measureText(b.text).width, W - 64);
      const bh = fs * 1.9;
      // over the middle of the board, not of the canvas: the side panel covers part of it
      const cx = this.insets.left + (W - this.insets.left - this.insets.right) / 2;
      const room = W - this.insets.left - this.insets.right - 64;
      ctx.fillStyle = PAPER;
      ctx.beginPath();
      ctx.roundRect(cx - Math.min(tw, room) / 2 - fs * 0.8, y - bh / 2, Math.min(tw, room) + fs * 1.6, bh, 8);
      ctx.fill();
      ctx.fillStyle = palette().deep;
      ctx.fillText(b.text, cx, y + 1, room);
    }
    ctx.globalAlpha = 1;
  }
}

/** A point inside wedge w of a cell, in world units. */
function wedgeWorld(g: GridCell, w: number): Pt {
  const a = g.poly[w];
  const b = g.poly[(w + 1) % g.poly.length];
  return { x: g.x + ((a.x + b.x) / 2 - g.x) * 0.65, y: g.y + ((a.y + b.y) / 2 - g.y) * 0.65 };
}

/** Share of placed tiles that carry a decoration (themes with decorations). */
const DECOR_CHANCE = 50;
/** Frame time of animated decorations, by frame count (bushes sway, water foams, the duck bobs). */
const FRAME_MS: Record<number, number> = { 8: 140, 16: 90, 6: 160, 3: 260 };
/** World units per decoration texel: half a ground texel, so decorations look finer than the ground. */
const DECOR_TEXEL = TEXTURE_SPAN / 64 / 2;
/** World units per cloud texel. */
const CLOUD_TEXEL = 1 / 40;

interface Decor {
  img: HTMLImageElement;
  sp: Sprite;
  frame: number;
  /** The colour run it sits on: first wedge and length. */
  w0: number;
  len: number;
  /** Jitter (−0.5..0.5) for a decoration on a one-colour tile, so they do not all sit dead centre. */
  jx: number;
  jy: number;
}

/** Something that grows on a closed region: a sprite standing on a world point. */
interface Landmark {
  name: string;
  /** The cell it stands on. */
  k: string;
  x: number;
  y: number;
  /** Height in world units. */
  h: number;
  phase: number;
  /** When it pops up. */
  t0: number;
}

function makeLandmarks(game: Game, r: Region, kinds: readonly { name: string; h: number }[], now: number): Landmark[] {
  if (!kinds.length) return [];
  const count = Math.min(3, Math.floor(r.wedges.length / game.n));
  if (!count) return [];
  // spread over different tiles of the region, picked by a stable hash
  const order = [...r.wedges].sort((a, b) => hash(`${a[0]}|${a[1]}`) - hash(`${b[0]}|${b[1]}`));
  const used = new Set<string>();
  const out: Landmark[] = [];
  for (const [k, w] of order) {
    if (out.length >= count) break;
    if (used.has(k)) continue;
    used.add(k);
    const g = game.cells.get(k)!.g;
    const p = wedgeWorld(g, w);
    const h = hash(`${k}:${w}:lm`);
    const kind = kinds[h % kinds.length];
    out.push({
      name: kind.name,
      k,
      // a little towards the cell centre so it stands inside the tile
      x: g.x + (p.x - g.x) * 0.7,
      y: g.y + (p.y - g.y) * 0.7,
      h: kind.h * g.inr,
      phase: h >>> 8,
      t0: now + 250 + out.length * 160,
    });
  }
  return out;
}

interface Cloud {
  name: string;
  wx: number;
  wy: number;
  /** World units per second. */
  v: number;
}

const silhouettes = new Map<string, HTMLCanvasElement>();
/** A sprite filled with black, for shadows. */
function silhouette(img: HTMLImageElement, name: string): HTMLCanvasElement {
  let c = silhouettes.get(name);
  if (!c) {
    const sp = DECOR[name];
    c = document.createElement('canvas');
    c.width = sp.w;
    c.height = sp.h;
    const g = c.getContext('2d')!;
    g.drawImage(img, sp.x, sp.y, sp.w, sp.h, 0, 0, sp.w, sp.h);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#000';
    g.fillRect(0, 0, sp.w, sp.h);
    silhouettes.set(name, c);
  }
  return c;
}

/** FNV-1a: a stable number from a cell key. */
function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** The longest run of same-coloured neighbouring wedges (the whole tile when it has one colour). */
function longestRun(tile: Tile): { w0: number; len: number } {
  const n = tile.length;
  let start = 0;
  while (start < n && tile[start] === tile[(start + n - 1) % n]) start++;
  if (start === n) return { w0: 0, len: n };
  let best = { w0: start, len: 0 };
  for (let i = 0; i < n; ) {
    const w0 = (start + i) % n;
    let len = 1;
    while (i + len < n && tile[(start + i + len) % n] === tile[w0]) len++;
    if (len > best.len) best = { w0, len };
    i += len;
  }
  return best;
}

/** How much wedges whose region is still open are darkened. */
const DIM = 0.4;

/** Tile fills for the current theme: flat colours, or textures placed so that `unit` px = 1 world unit at (ox, oy). */
interface Skin {
  fills: (string | CanvasPattern)[];
  /** Textured: draw texels as sharp pixels (they are big enough on screen). */
  crisp: boolean | null;
}

const texturePatterns = new WeakMap<CanvasRenderingContext2D, Map<Theme, CanvasPattern[]>>();

function skinFor(ctx: CanvasRenderingContext2D, ox: number, oy: number, unit: number, dpr: number, t: Theme = theme()): Skin {
  const imgs = textureImages(t);
  if (!imgs) return { fills: t.colors.map((c: Swatch) => c.base), crisp: null };
  let byTheme = texturePatterns.get(ctx);
  if (!byTheme) texturePatterns.set(ctx, (byTheme = new Map()));
  let pats = byTheme.get(t);
  if (!pats) byTheme.set(t, (pats = imgs.map((im) => ctx.createPattern(im, 'repeat')!)));
  const k = (unit * TEXTURE_SPAN) / imgs[0].width; // CSS px per texel
  const m = new DOMMatrix().translate(ox, oy).scale(k);
  for (const p of pats) p.setTransform(m);
  return { fills: pats, crisp: k * dpr >= 2 };
}

/** Half the dark gap between neighbouring tiles, in world units (the same for every layout). */
const HALF_GAP = 0.07;

/** Tray icons fill this much of their canvas. */
const ICON_FILL = 0.92;

const shapes = new WeakMap<GridCell, Pt[]>();
/** A cell's corners relative to its centre (world units). */
function shapeOf(g: GridCell): Pt[] {
  let s = shapes.get(g);
  if (!s) {
    s = g.poly.map((p) => ({ x: p.x - g.x, y: p.y - g.y }));
    shapes.set(g, s);
  }
  return s;
}

/**
 * The tile drawn in a cell: the cell's polygon with every edge moved inwards by HALF_GAP, so the dark gap
 * between neighbours is equally wide along every edge, whatever the shape.
 */
const insets = new WeakMap<Pt[], Pt[]>();
function inset(shape: Pt[]): Pt[] {
  let out = insets.get(shape);
  if (out) return out;
  const n = shape.length;
  const lines = shape.map((a, i) => {
    const b = shape[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    let nx = -(b.y - a.y) / len;
    let ny = (b.x - a.x) / len;
    if (nx * -a.x + ny * -a.y < 0) (nx = -nx), (ny = -ny); // point towards the centre (0,0)
    return { px: a.x + nx * HALF_GAP, py: a.y + ny * HALF_GAP, dx: b.x - a.x, dy: b.y - a.y };
  });
  out = shape.map((_, i) => {
    const l1 = lines[(i + n - 1) % n];
    const l2 = lines[i];
    const den = l1.dx * l2.dy - l1.dy * l2.dx;
    const t = ((l2.px - l1.px) * l2.dy - (l2.py - l1.py) * l2.dx) / den;
    return { x: l1.px + l1.dx * t, y: l1.py + l1.dy * t };
  });
  insets.set(shape, out);
  return out;
}

const tileOf = (g: GridCell): Pt[] => inset(shapeOf(g));

/** Shortest distance from the centre to an edge, and the shortest edge. */
function measure(shape: Pt[]): { inr: number; edge: number } {
  let inr = Infinity;
  let edge = Infinity;
  shape.forEach((a, i) => {
    const b = shape[(i + 1) % shape.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    edge = Math.min(edge, len);
    inr = Math.min(inr, Math.abs((b.x - a.x) * a.y - a.x * (b.y - a.y)) / len);
  });
  return { inr, edge };
}

/** Corner rounding (world units): soft, but never more than the shape's small edges or corners allow. */
const radii = new WeakMap<Pt[], number>();
function cornerRadius(shape: Pt[]): number {
  let r = radii.get(shape);
  if (r === undefined) {
    const m = measure(shape);
    r = Math.min(0.14 * m.edge, 0.17 * m.inr);
    radii.set(shape, r);
  }
  return r;
}

/** Farthest corner from the centre. */
function reach(shape: Pt[]): number {
  return Math.max(...shape.map((p) => Math.hypot(p.x, p.y)));
}

/** Farthest corner from the centre over all the layout's tile shapes. */
function layoutReach(layout: Layout): number {
  return Math.max(...[...layout.shapes.values()].map((sh) => reach(sh.pts)));
}

/** Bounding box size covering every tile shape of the layout (so squares and triangles share one scale). */
function layoutBounds(layout: Layout): { w: number; h: number } {
  const bs = [...layout.shapes.values()].map((sh) => bounds(sh.pts));
  return { w: Math.max(...bs.map((b) => b.w)), h: Math.max(...bs.map((b) => b.h)) };
}

function bounds(shape: Pt[]): { w: number; h: number; cx: number; cy: number } {
  const xs = shape.map((p) => p.x);
  const ys = shape.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

/** Polygon (corners relative to x,y, in world units, drawn at s px per unit) with softly rounded corners. */
function roundedPolyPath(ctx: CanvasRenderingContext2D, x: number, y: number, shape: Pt[], s: number, fresh = true): void {
  const r = cornerRadius(shape) * s;
  const n = shape.length;
  const pts = shape.map((p) => ({ x: x + p.x * s, y: y + p.y * s }));
  if (fresh) ctx.beginPath();
  ctx.moveTo((pts[n - 1].x + pts[0].x) / 2, (pts[n - 1].y + pts[0].y) / 2);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % n];
    ctx.arcTo(p.x, p.y, q.x, q.y, r);
  }
  ctx.closePath();
}

/** A tile: one wedge per edge, clipped to the rounded cell shape, filled with the theme's colours or textures. */
function paintTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  shape: Pt[],
  s: number,
  tile: Tile,
  scored: boolean[] | null,
  skin: Skin,
  patterns: (CanvasPattern | null)[] | null,
  dpr: number,
  fade?: { into: string; amount: number },
  decor?: Decor | null,
): void {
  const n = shape.length;
  ctx.save();
  if (skin.crisp !== null) ctx.imageSmoothingEnabled = !skin.crisp;
  roundedPolyPath(ctx, x, y, shape, s);
  ctx.clip();
  const big = s * 1.2; // wedges overshoot the rounded clip so the rim stays clean
  const at = (i: number) => {
    const p = shape[((i % n) + n) % n];
    return { x: x + p.x * big, y: y + p.y * big };
  };
  const wedge = (w: number) => {
    const a = at(w);
    const b = at(w + 1);
    ctx.moveTo(x, y);
    ctx.lineTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.closePath();
  };
  // Same-coloured neighbouring wedges are filled as one polygon, so no anti-aliasing seams show inside a colour.
  let start = 0;
  while (start < n && tile[start] === tile[(start + n - 1) % n]) start++;
  if (start === n) {
    ctx.fillStyle = skin.fills[tile[0]];
    ctx.fillRect(x - big * 2, y - big * 2, big * 4, big * 4);
  } else {
    for (let i = 0; i < n; ) {
      const w0 = (start + i) % n;
      let len = 1;
      while (i + len < n && tile[(start + i + len) % n] === tile[w0]) len++;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k <= len; k++) {
        const p = at(w0 + k);
        ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.fillStyle = skin.fills[tile[w0]];
      ctx.fill();
      ctx.strokeStyle = skin.fills[tile[w0]];
      ctx.lineWidth = 1;
      ctx.stroke();
      i += len;
    }
  }
  if (decor) drawDecor(ctx, x, y, shape, s, decor, at);
  // Open (unscored) wedges are darkened, all in one fill so that no seams show between them.
  if (scored && scored.some((v) => !v)) {
    ctx.beginPath();
    for (let w = 0; w < n; w++) if (!scored[w]) wedge(w);
    ctx.globalAlpha = DIM;
    ctx.fillStyle = palette().ground;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  if (patterns) {
    for (let w = 0; w < n; w++) {
      const pat = patterns[tile[w]];
      if (!pat) continue;
      ctx.beginPath();
      wedge(w);
      pat.setTransform(new DOMMatrix().scale(1 / dpr));
      ctx.fillStyle = pat;
      ctx.fill();
    }
  }
  // ghosts fade towards the slot colour, over the whole tile at once
  if (fade) {
    ctx.globalAlpha = fade.amount;
    ctx.fillStyle = fade.into;
    ctx.fillRect(x - big * 2, y - big * 2, big * 4, big * 4);
  }
  ctx.restore();
}

/** A decoration on its colour run: clipped to the run, sized to fit it, centred on the run's middle. */
function drawDecor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  shape: Pt[],
  s: number,
  d: Decor,
  at: (i: number) => Pt,
): void {
  const n = shape.length;
  const inr = measure(shape).inr;
  let ax = x;
  let ay = y;
  ctx.save();
  if (d.len < n) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k <= d.len; k++) {
      const p = at(d.w0 + k);
      ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.clip();
    // middle of the run: the average of the centre and the run's corners
    let sx = 0;
    let sy = 0;
    for (let k = 0; k <= d.len; k++) {
      const p = shape[(d.w0 + k) % n];
      sx += p.x;
      sy += p.y;
    }
    ax = x + (sx / (d.len + 2)) * s;
    ay = y + (sy / (d.len + 2)) * s;
  } else {
    ax += d.jx * 0.35 * inr * s;
    ay += d.jy * 0.35 * inr * s;
  }
  // as big as the art wants, but no bigger than the run has room for
  const room = inr * (d.len === n ? 1.25 : d.len * 2 >= n ? 0.85 : 0.6);
  const texel = Math.min(DECOR_TEXEL * (inr / 0.8), room / Math.max(d.sp.w, d.sp.h)) * s;
  const dw = d.sp.w * texel;
  const dh = d.sp.h * texel;
  ctx.drawImage(d.img, d.sp.x + d.frame * d.sp.w, d.sp.y, d.sp.w, d.sp.h, ax - dw / 2, ay - dh / 2, dw, dh);
  ctx.restore();
}

/** Pixels per world unit of the layout's tile drawn into a w×h canvas. */
export function iconUnit(w: number, h: number, layout: Layout): number {
  const b = layoutBounds(layout);
  return Math.min(w / b.w, h / b.h) * ICON_FILL;
}

/**
 * Set up a small standalone canvas and work out where the layout's tile goes in it.
 * With `size` (CSS px) the canvas gets that size outright instead of being measured: iOS Safari can measure a
 * canvas in a freshly opened card before its CSS size applies (as the default 300×150), which squashes the tile.
 */
function iconCanvas(canvas: HTMLCanvasElement, layout: Layout, size?: number, edges = layout.edges) {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  if (size) {
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
  }
  // the layout size: getBoundingClientRect would shrink with a running pop-in animation and blur the tile
  const css = getComputedStyle(canvas);
  const rect = size ? { width: size, height: size } : { width: parseFloat(css.width) || 0, height: parseFloat(css.height) || 0 };
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  const pts = shapeFor(layout, edges).pts;
  const b = bounds(pts);
  const s = iconUnit(rect.width, rect.height, layout);
  const shape = inset(pts);
  return { ctx, dpr, s, shape, inr: measure(shape).inr, x: rect.width / 2 - b.cx * s, y: rect.height / 2 - b.cy * s };
}

/** Draw a tile into a small standalone canvas (the tray slots and the dragged copy). */
export function drawTileIcon(canvas: HTMLCanvasElement, tile: Tile | null, layout: Layout, size?: number, look?: Theme): void {
  const { ctx, dpr, s, shape, x, y } = iconCanvas(canvas, layout, size, tile?.length);
  if (!tile) return;
  paintTile(ctx, x, y, shape, s, tile, null, skinFor(ctx, x, y, s, dpr, look), null, dpr);
}

/** Tray icon for a special tile. */
export function drawSpecialIcon(canvas: HTMLCanvasElement, sp: Special, layout: Layout): void {
  const { ctx, dpr, s, shape, inr, x, y } = iconCanvas(canvas, layout, undefined, sp.tile?.length);
  // symbols sit inside the shape's incircle
  const sym = s * inr;
  if (sp.kind === 'joker') {
    paintTile(ctx, x, y, shape, s, [0, 1, 2, 3, 0, 2].slice(0, shape.length), null, skinFor(ctx, x, y, s, dpr), null, dpr);
    // a blank centre: it takes the colours it needs (stars are for levels)
    ctx.beginPath();
    ctx.arc(x, y, sym * 0.45, 0, Math.PI * 2);
    ctx.fillStyle = PAPER;
    ctx.fill();
  } else if (sp.tile) {
    paintTile(ctx, x, y, shape, s, sp.tile, null, skinFor(ctx, x, y, s, dpr), null, dpr);
    roundedPolyPath(ctx, x, y, shape, s * 0.9);
    ctx.lineWidth = Math.max(2, s * 0.09);
    ctx.strokeStyle = GOLD;
    ctx.stroke();
  }
}
