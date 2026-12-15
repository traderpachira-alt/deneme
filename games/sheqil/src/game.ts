import { DIRS, hexDist, key, opposite, ring } from './hex';
import { advanceQuest, makeQuest, type Quest, type SpecialKind } from './quests';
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
/** Chain bonus: flat points for each extra region closed by the same tile... */
export const MULTI_BONUS = 5;
/** ...and for each closing move in a row (streak), capped. */
export const STREAK_BONUS = 2;
export const STREAK_BONUS_MAX = 10;
export const QUEST_COUNT = 3;
export const SPECIAL_SLOTS = 3;
/** Mission reward when the special tray is already full. */
export const QUEST_FALLBACK_POINTS = 5;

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
  /** Gold tile: counts double in its regions. */
  gold: boolean;
  /** Placed as a joker (drawn with a mark). */
  joker: boolean;
}

export interface Special {
  kind: SpecialKind;
  /** The tile a gold special carries; jokers and erasers have none. */
  tile: Tile | null;
}

export interface QuestDone {
  quest: Quest;
  reward: SpecialKind | null;
  points: number;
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
  /** Total points of the move, bonuses included. */
  points: number;
  /** Chain points: extra regions closed by this tile, and the closing streak. */
  bonus: number;
  streak: number;
  questsDone: QuestDone[];
  erased: boolean;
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
  streak = 0;
  quests: Quest[] = [];
  questsDone = 0;
  private questId = 0;
  specials: Special[] = [];

  constructor(seed: string) {
    this.seed = seed;
    this.rng = makeRng(seed);
    BASE_ZONES.forEach((z, i) => this.addZone(z, i === 0));
    // The game opens with a random tile in the centre.
    const centre = this.cellAt(0, 0)!;
    centre.tile = generateTile(this.rng);
    centre.placedTurn = 0;
    for (let i = 0; i < SLOT_COUNT; i++) this.slots.push(generateTile(this.rng));
    for (let i = 0; i < QUEST_COUNT; i++) this.quests.push(this.newQuest());
  }

  private newQuest(): Quest {
    return makeQuest(this.rng, ++this.questId, this.quests.map((q) => q.kind));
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
          gold: false,
          joker: false,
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

  /** Regions that are still open (touch an empty cell or the board's edge). */
  openRegions(): WedgeRef[][] {
    const seen = new Set<string>();
    const out: WedgeRef[][] = [];
    for (const c of this.cells.values()) {
      if (!c.tile) continue;
      for (let w = 0; w < 6; w++) {
        if (c.scored[w] || seen.has(`${c.k}|${w}`)) continue;
        const g = this.findRegion(c.k, w);
        g.forEach(([k, ww]) => seen.add(`${k}|${ww}`));
        out.push(g);
      }
    }
    return out;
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
    this.slots[slot] = this.nextTile();
    return this.commit(this.cellAt(q, r)!, tile);
  }

  /** The tile a joker would become on (q, r): every edge copies its neighbour, free edges extend those colours. */
  jokerTileFor(q: number, r: number): Tile | null {
    const cell = this.cellAt(q, r);
    if (!cell || cell.tile || !this.zones[cell.zone].unlocked) return null;
    const t: (number | null)[] = DIRS.map((d, i) => this.cellAt(q + d.q, r + d.r)?.tile?.[opposite(i)] ?? null);
    if (t.every((c) => c === null)) return null;
    while (t.some((c) => c === null)) {
      for (let i = 0; i < 6; i++) if (t[i] === null && t[(i + 5) % 6] !== null) t[i] = t[(i + 5) % 6];
    }
    return t as Tile;
  }

  /** A tile the eraser may remove: not part of any scored region, and not the last tile. */
  canErase(q: number, r: number): boolean {
    const c = this.cellAt(q, r);
    return !!c?.tile && !c.scored.some(Boolean) && this.placedCount > 1 && !this.finished;
  }

  /** Use special `idx` on (q, r). Gold tiles use `rot` like normal tiles. */
  useSpecial(idx: number, q: number, r: number, rot: number): PlaceResult | null {
    const sp = this.specials[idx];
    if (!sp || this.finished) return null;
    const cell = this.cellAt(q, r);
    if (!cell) return null;
    if (sp.kind === 'eraser') {
      if (!this.canErase(q, r)) return null;
      this.specials.splice(idx, 1);
      cell.tile = null;
      cell.placedTurn = -1;
      cell.gold = false;
      cell.joker = false;
      this.turn++;
      return { regions: [], points: 0, bonus: 0, streak: this.streak, questsDone: [], erased: true, unlockedZone: null, boardFull: false };
    }
    const tile = sp.kind === 'joker' ? this.jokerTileFor(q, r) : rotateTile(sp.tile!, rot);
    if (!tile || !this.canPlace(q, r, tile)) return null;
    this.specials.splice(idx, 1);
    cell.gold = sp.kind === 'gold';
    cell.joker = sp.kind === 'joker';
    return this.commit(cell, tile);
  }

  /** Put a tile on the board, score closed regions, apply multipliers, advance missions. */
  private commit(cell: Cell, tile: Tile): PlaceResult {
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

    // Chains: several regions at once, and closing moves in a row.
    const base = regions.reduce((sum, g) => sum + g.points, 0);
    this.streak = regions.length ? this.streak + 1 : 0;
    // Flat bonuses (not multipliers) so the late-game cascade of closures does not dominate the score.
    const bonus = regions.length
      ? MULTI_BONUS * (regions.length - 1) + Math.min(STREAK_BONUS_MAX, STREAK_BONUS * (this.streak - 1))
      : 0;
    const points = base + bonus;
    this.score += points;

    // Missions
    const questsDone: QuestDone[] = [];
    this.quests = this.quests.map((q) => {
      if (!advanceQuest(q, { regions, streak: this.streak })) return q;
      this.questsDone++;
      let reward: SpecialKind | null = q.reward;
      let bonusPts = 0;
      if (this.specials.length < SPECIAL_SLOTS) this.specials.push(this.makeSpecial(q.reward));
      else {
        reward = null;
        bonusPts = QUEST_FALLBACK_POINTS;
        this.score += bonusPts;
      }
      questsDone.push({ quest: q, reward, points: bonusPts });
      return this.newQuest();
    });

    let unlockedZone: number | null = null;
    const locked = this.nextLockedZone();
    if (locked) {
      const inner = this.zones[locked.idx - 1];
      if (this.unlockNeed(inner) === 0) {
        locked.unlocked = true;
        unlockedZone = locked.idx;
      }
    }

    return {
      regions,
      points,
      bonus,
      streak: this.streak,
      questsDone,
      erased: false,
      unlockedZone,
      boardFull: this.isBoardFull(),
    };
  }

  private makeSpecial(kind: SpecialKind): Special {
    return { kind, tile: kind === 'gold' ? generateTile(this.rng) : null };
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

  /**
   * Closed = every wedge faces another tile. Facing an empty cell OR the board's edge keeps the region open:
   * the player has to surround a region with tiles. (If the edge counted as closed, a full board would close
   * everything by itself, and after "continue" the new ring could score next to regions already scored.)
   */
  isClosed(wedges: WedgeRef[]): boolean {
    for (const [ck, cw] of wedges) {
      const c = this.cells.get(ck)!;
      const n = this.cellAt(c.q + DIRS[cw].q, c.r + DIRS[cw].r);
      if (!n || !n.tile) return false;
    }
    return true;
  }

  regionValue(wedges: WedgeRef[]): { cells: string[]; baseValue: number; big: boolean; points: number } {
    const cells = [...new Set(wedges.map(([k]) => k))];
    const baseValue = cells.reduce((s, k) => {
      const c = this.cells.get(k)!;
      return s + this.zones[c.zone].value * (c.gold ? 2 : 1);
    }, 0);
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
