import { DIRS, hexDist, key, opposite, ring } from './hex';
import { makeRng, type Rng } from './rng';
import { generateTile, NUM_COLORS, rotateTile, type Tile } from './tiles';

// ---- Tunables (v0.1; see TASARIM.md) --------------------------------------

export interface ZoneDef {
  minRing: number;
  maxRing: number;
  value: number;
  name: string;
}

/** Zones from the centre outwards. Every tile is worth its zone's value. */
export const BASE_ZONES: ZoneDef[] = [
  { minRing: 0, maxRing: 1, value: 3, name: 'Merkez' },
  { minRing: 2, maxRing: 3, value: 2, name: 'Orta halka' },
  { minRing: 4, maxRing: 4, value: 1, name: 'Dış halka' },
];
/** Rings added by "continue" after the board is full are worth less. */
export const CONTINUE_VALUE = 0.5;
/** A zone opens once the zone inside it is this full. */
export const UNLOCK_THRESHOLD = 0.75;
/** Regions with at least this many tiles score double. */
export const BIG_REGION = 4;
export const BIG_MULTIPLIER = 2;
/** Points paid to throw away a tile from a slot. */
export const DISCARD_COST = 3;
export const SLOT_COUNT = 3;
/** Chance that a new tile is built to fit one of the hardest empty cells. */
export const HELPER_CHANCE = 0.35;

// ---- Types ------------------------------------------------------------------

export interface Cell {
  q: number;
  r: number;
  k: string;
  ring: number;
  zone: number;
  tile: Tile | null;
  /** Per wedge: already part of a scored (closed) region. */
  scored: boolean[];
  /** Turn on which the tile was placed, -1 when empty. */
  placedTurn: number;
}

export interface Zone {
  idx: number;
  minRing: number;
  maxRing: number;
  value: number;
  name: string;
  unlocked: boolean;
  cells: string[];
}

export type WedgeRef = [cellKey: string, wedge: number];

export interface Region {
  color: number;
  wedges: WedgeRef[];
  cells: string[];
  /** Sum of the zone values of its tiles, before the size bonus. */
  baseValue: number;
  big: boolean;
  points: number;
}

export interface PlaceResult {
  regions: Region[];
  points: number;
  unlockedZone: number | null;
  boardFull: boolean;
}

export interface Move {
  slot: number;
  q: number;
  r: number;
  rot: number;
}

// ---- Game ------------------------------------------------------------------

export class Game {
  readonly seed: string;
  private rng: Rng;
  cells = new Map<string, Cell>();
  zones: Zone[] = [];
  slots: (Tile | null)[] = [];
  score = 0;
  turn = 0;
  discards = 0;
  regionsClosed = 0;
  bestRegion = 0;
  continued = 0;
  maxRing = -1;
  finished = false;
  helperChance = HELPER_CHANCE;

  constructor(seed: string) {
    this.seed = seed;
    this.rng = makeRng(seed);
    BASE_ZONES.forEach((z, i) => this.addZone(z, i === 0));
    // The game opens with a random tile in the centre.
    const centre = this.cellAt(0, 0)!;
    centre.tile = generateTile(this.rng);
    centre.placedTurn = 0;
    for (let i = 0; i < SLOT_COUNT; i++) this.slots.push(generateTile(this.rng));
  }

  /** Next tile for a slot: usually random, sometimes shaped to fit a tight hole. */
  private nextTile(forceFit = false): Tile {
    if (forceFit || this.rng() < this.helperChance) {
      const t = this.fittingTile();
      if (t) return t;
    }
    return generateTile(this.rng);
  }

  /** Build a tile that fits a constrained empty cell (cells with more neighbours are picked more often). */
  private fittingTile(): Tile | null {
    const front = this.frontier();
    if (!front.length) return null;
    const weights = front.map((c) => {
      const n = DIRS.filter((d) => this.cellAt(c.q + d.q, c.r + d.r)?.tile).length;
      return n * n;
    });
    let x = this.rng() * weights.reduce((a, b) => a + b, 0);
    let cell = front[0];
    for (let i = 0; i < front.length; i++) {
      x -= weights[i];
      if (x <= 0) {
        cell = front[i];
        break;
      }
    }
    const tile: (number | null)[] = DIRS.map((d, i) => this.cellAt(cell.q + d.q, cell.r + d.r)?.tile?.[opposite(i)] ?? null);
    // Fill free wedges by extending a neighbouring fixed color, so tiles keep tidy color runs.
    for (let pass = 0; pass < 6 && tile.some((c) => c === null); pass++) {
      for (let i = 0; i < 6; i++) {
        if (tile[i] !== null) continue;
        const left = tile[(i + 5) % 6];
        const right = tile[(i + 1) % 6];
        const options = [left, right].filter((c): c is number => c !== null);
        if (options.length) tile[i] = this.rng() < 0.15 ? Math.floor(this.rng() * NUM_COLORS) : options[Math.floor(this.rng() * options.length)];
      }
    }
    // A free random rotation so the fit is not handed over ready-made.
    return rotateTile(tile.map((c) => c ?? 0), Math.floor(this.rng() * 6));
  }

  private addZone(def: ZoneDef, unlocked: boolean): Zone {
    const zone: Zone = { idx: this.zones.length, ...def, unlocked, cells: [] };
    for (let n = def.minRing; n <= def.maxRing; n++) {
      for (const h of ring(n)) {
        const k = key(h.q, h.r);
        this.cells.set(k, {
          q: h.q,
          r: h.r,
          k,
          ring: hexDist(h.q, h.r),
          zone: zone.idx,
          tile: null,
          scored: [false, false, false, false, false, false],
          placedTurn: -1,
        });
        zone.cells.push(k);
      }
    }
    this.zones.push(zone);
    this.maxRing = Math.max(this.maxRing, def.maxRing);
    return zone;
  }

  cellAt(q: number, r: number): Cell | undefined {
    return this.cells.get(key(q, r));
  }

  get placedCount(): number {
    let n = 0;
    for (const c of this.cells.values()) if (c.tile) n++;
    return n;
  }

  zoneFill(z: Zone): number {
    let n = 0;
    for (const k of z.cells) if (this.cells.get(k)!.tile) n++;
    return n;
  }

  /** Tiles still needed in zone `z` before the next zone opens. */
  unlockNeed(z: Zone): number {
    return Math.max(0, Math.ceil(z.cells.length * UNLOCK_THRESHOLD) - this.zoneFill(z));
  }

  nextLockedZone(): Zone | undefined {
    return this.zones.find((z) => !z.unlocked);
  }

  /** Can `tile` (already rotated) go on (q, r)? */
  canPlace(q: number, r: number, tile: Tile): boolean {
    const cell = this.cellAt(q, r);
    if (!cell || cell.tile || !this.zones[cell.zone].unlocked || this.finished) return false;
    let adjacent = false;
    for (let d = 0; d < 6; d++) {
      const n = this.cellAt(q + DIRS[d].q, r + DIRS[d].r);
      if (n?.tile) {
        adjacent = true;
        if (n.tile[opposite(d)] !== tile[d]) return false;
      }
    }
    // New tiles must touch the board (the centre always starts with a tile).
    return adjacent;
  }

  validRotations(q: number, r: number, tile: Tile): number[] {
    const out: number[] = [];
    for (let rot = 0; rot < 6; rot++) if (this.canPlace(q, r, rotateTile(tile, rot))) out.push(rot);
    return out;
  }

  /** Cells where a tile could go at all (empty, open, touching the board). */
  frontier(): Cell[] {
    const out: Cell[] = [];
    for (const c of this.cells.values()) {
      if (c.tile || !this.zones[c.zone].unlocked) continue;
      for (const d of DIRS) {
        if (this.cellAt(c.q + d.q, c.r + d.r)?.tile) {
          out.push(c);
          break;
        }
      }
    }
    return out;
  }

  legalMoves(): Move[] {
    const moves: Move[] = [];
    const front = this.frontier();
    this.slots.forEach((tile, slot) => {
      if (!tile) return;
      for (const c of front) for (const rot of this.validRotations(c.q, c.r, tile)) moves.push({ slot, q: c.q, r: c.r, rot });
    });
    return moves;
  }

  hasAnyMove(): boolean {
    const front = this.frontier();
    for (const tile of this.slots) {
      if (!tile) continue;
      for (const c of front) {
        for (let rot = 0; rot < 6; rot++) if (this.canPlace(c.q, c.r, rotateTile(tile, rot))) return true;
      }
    }
    return false;
  }

  isBoardFull(): boolean {
    for (const c of this.cells.values()) if (!c.tile) return false;
    return true;
  }

  place(slot: number, q: number, r: number, rot: number): PlaceResult | null {
    const raw = this.slots[slot];
    if (!raw) return null;
    const tile = rotateTile(raw, rot);
    if (!this.canPlace(q, r, tile)) return null;
    const cell = this.cellAt(q, r)!;
    cell.tile = tile;
    cell.placedTurn = this.turn;
    this.turn++;

    // Every region whose closure could change passes through the new tile.
    const regions: Region[] = [];
    const seen = new Set<string>();
    for (let w = 0; w < 6; w++) {
      if (seen.has(`${cell.k}|${w}`) || cell.scored[w]) continue;
      const wedges = this.findRegion(cell.k, w);
      wedges.forEach(([ck, cw]) => seen.add(`${ck}|${cw}`));
      if (this.isClosed(wedges)) regions.push(this.scoreRegion(wedges));
    }

    const points = regions.reduce((s, g) => s + g.points, 0);
    this.score += points;

    let unlockedZone: number | null = null;
    const locked = this.nextLockedZone();
    if (locked) {
      const inner = this.zones[locked.idx - 1];
      if (this.unlockNeed(inner) === 0) {
        locked.unlocked = true;
        unlockedZone = locked.idx;
      }
    }

    this.slots[slot] = this.nextTile();
    return { regions, points, unlockedZone, boardFull: this.isBoardFull() };
  }

  /** Cost of throwing a tile away right now: free when no tile fits anywhere. */
  discardCost(): number {
    return this.hasAnyMove() ? DISCARD_COST : 0;
  }

  /** Throw away a slot tile. When stuck it is free and the replacement is built to fit. */
  discard(slot: number): number | null {
    if (!this.slots[slot] || this.finished) return null;
    const cost = this.discardCost();
    this.slots[slot] = this.nextTile(cost === 0);
    this.score -= cost;
    if (cost) this.discards++;
    return cost;
  }

  /** Board full: add a new, lower-valued outer ring and keep playing. */
  continueGame(): Zone {
    this.continued++;
    const n = this.maxRing + 1;
    return this.addZone({ minRing: n, maxRing: n, value: CONTINUE_VALUE, name: `Ek halka ${this.continued}` }, true);
  }

  finish(): void {
    this.finished = true;
  }

  /** Connected wedges of one color, not crossing into already scored wedges. */
  findRegion(startKey: string, startWedge: number): WedgeRef[] {
    const start = this.cells.get(startKey)!;
    const color = start.tile![startWedge];
    const out: WedgeRef[] = [];
    const seen = new Set<string>([`${startKey}|${startWedge}`]);
    const stack: WedgeRef[] = [[startKey, startWedge]];
    const push = (k: string, w: number) => {
      const id = `${k}|${w}`;
      if (!seen.has(id)) {
        seen.add(id);
        stack.push([k, w]);
      }
    };
    while (stack.length) {
      const [ck, cw] = stack.pop()!;
      out.push([ck, cw]);
      const c = this.cells.get(ck)!;
      for (const nw of [(cw + 1) % 6, (cw + 5) % 6]) {
        if (c.tile![nw] === color && !c.scored[nw]) push(ck, nw);
      }
      const d = DIRS[cw];
      const n = this.cellAt(c.q + d.q, c.r + d.r);
      const ow = opposite(cw);
      if (n?.tile && !n.scored[ow] && n.tile[ow] === color) push(n.k, ow);
    }
    return out;
  }

  /** Closed = no wedge faces an empty cell. Facing the board's edge counts as closed. */
  isClosed(wedges: WedgeRef[]): boolean {
    for (const [ck, cw] of wedges) {
      const c = this.cells.get(ck)!;
      const n = this.cellAt(c.q + DIRS[cw].q, c.r + DIRS[cw].r);
      if (n && !n.tile) return false;
    }
    return true;
  }

  regionValue(wedges: WedgeRef[]): { cells: string[]; baseValue: number; big: boolean; points: number } {
    const cells = [...new Set(wedges.map(([k]) => k))];
    const baseValue = cells.reduce((s, k) => s + this.zones[this.cells.get(k)!.zone].value, 0);
    const big = cells.length >= BIG_REGION;
    return { cells, baseValue, big, points: Math.ceil(baseValue * (big ? BIG_MULTIPLIER : 1)) };
  }

  private scoreRegion(wedges: WedgeRef[]): Region {
    for (const [k, w] of wedges) this.cells.get(k)!.scored[w] = true;
    const first = this.cells.get(wedges[0][0])!;
    const v = this.regionValue(wedges);
    this.regionsClosed++;
    this.bestRegion = Math.max(this.bestRegion, v.points);
    return { color: first.tile![wedges[0][1]], wedges, ...v };
  }
}
