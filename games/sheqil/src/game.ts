import { getLayout, shapeFor, type GridCell, type GridKind, type Layout, type ZoneDef } from './grid';
import { advanceQuest, makeQuest, type Quest, type SpecialKind } from './quests';
import { makeRng, type Rng } from './rng';
import { generateTile, rotateTile, type Tile } from './tiles';

// ---- Tunables (see TASARIM.md) ----------------------------------------------

/** Rings added by "continue" after the board is full are worth less. */
export const CONTINUE_VALUE = 0.5;
/** A zone opens once the zone inside it is this full. */
export const UNLOCK_THRESHOLD = 0.75;
/** Regions covering at least this many tiles' worth of wedges (BIG_AREA × edges) score double. */
export const BIG_AREA = 2;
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
/** With `ramp`: the share of the helper chance that is left at the end. */
export const HELPER_FLOOR = 0;
export const QUEST_COUNT = 3;
export const SPECIAL_SLOTS = 3;
/** Mission reward when the special tray is already full. */
export const QUEST_FALLBACK_POINTS = 5;

// ---- Types ------------------------------------------------------------------

export interface Cell {
  k: string;
  /** Board geometry (shared, read-only). */
  g: GridCell;
  /** Edges (and wedges) of this cell: 3 or 4 on the mixed board, the same everywhere on the others. */
  n: number;
  /** A rock: no tile goes here, but it closes the regions that face it (like a wall). */
  rock: boolean;
  /** A ×2 cell: the slices of the tile placed here score double. */
  bonus: boolean;
  ring: number;
  zone: number;
  tile: Tile | null;
  /** Per wedge: already part of a scored (closed) region. */
  scored: boolean[];
  /** Turn on which the tile was placed, -1 when empty. */
  placedTurn: number;
  /** Gold tile: counts double in its regions. */
  gold: boolean;
  /** Placed as a joker. */
  joker: boolean;
}

export interface Zone extends ZoneDef {
  idx: number;
  unlocked: boolean;
  cells: string[];
}

export interface Special {
  kind: SpecialKind;
  /** The tile a gold special carries; jokers have none. */
  tile: Tile | null;
}

export interface QuestDone {
  quest: Quest;
  reward: SpecialKind | null;
  points: number;
}

export type WedgeRef = [cellKey: string, wedge: number];

export interface Region {
  color: number;
  wedges: WedgeRef[];
  cells: string[];
  /** Sum of the zone values of its wedges, before the size bonus. */
  baseValue: number;
  big: boolean;
  points: number;
  /** Turn on which it closed. */
  turn: number;
}

/** A tile that has just left the board. */
export interface ClearedTile {
  k: string;
  tile: Tile;
  gold: boolean;
}

export interface PlaceResult {
  regions: Region[];
  /** Total points of the move, bonuses included. */
  points: number;
  /** Chain points: extra regions closed by this tile, and the closing streak. */
  bonus: number;
  streak: number;
  questsDone: QuestDone[];
  unlockedZone: number | null;
  /** Tiles that left the board after this move (only with `clear`). */
  cleared: ClearedTile[];
  boardFull: boolean;
}

export interface Move {
  slot: number;
  k: string;
  rot: number;
}

/** Board shapes: which outer cells exist. 'full' keeps the layout's round board. */
export type BoardShape = 'full' | 'diamond' | 'flower' | 'wide';

/** Changes a level makes to a plain game. */
export interface GameOptions {
  /** How many of the layout's rings (zones) the board has, from the centre; all when left out. */
  zones?: number;
  /** Rocks scattered outside the centre (they close the regions that face them). */
  rocks?: number;
  /** ×2 cells. */
  bonus?: number;
  shape?: BoardShape;
  /** No "continue" ring when the board is full (levels). */
  noContinue?: boolean;
  /**
   * The board empties (trial page): a tile whose slices are all in closed regions leaves the board, every ring is
   * open from the start, and the game is over when nothing fits and no swaps are left.
   */
  clear?: boolean;
  /** How many tiles may be swapped (with `clear`). */
  swaps?: number;
  /** Helper tiles get rarer: after this many moves they come at HELPER_FLOOR of their usual rate (with `clear`). */
  ramp?: number;
}


/** Is cell g (world position) on a board of this shape? `r`: the board's outer radius in world units. */
function inShape(shape: BoardShape, x: number, y: number, r: number): boolean {
  const d = Math.hypot(x, y);
  const a = Math.atan2(y, x);
  switch (shape) {
    case 'diamond':
      return Math.abs(x) + Math.abs(y) <= r * 1.05;
    case 'flower':
      return d <= r * (0.78 + 0.22 * Math.cos(6 * a));
    case 'wide':
      return Math.abs(y) <= r * 0.62;
    default:
      return true;
  }
}

// ---- Game ------------------------------------------------------------------

export class Game {
  readonly seed: string;
  readonly layout: Layout;
  /** Edges (and wedges) of the layout's main tile shape. */
  readonly n: number;
  readonly opts: GameOptions;
  private rng: Rng;
  /** Cells currently on the board (open and locked zones), by key. */
  cells = new Map<string, Cell>();
  zones: Zone[] = [];
  slots: (Tile | null)[] = [];
  score = 0;
  turn = 0;
  discards = 0;
  regionsClosed = 0;
  /** Every region closed so far, in order (the renderer grows landmarks on them). */
  closedRegions: Region[] = [];
  bestRegion = 0;
  continued = 0;
  maxRing = -1;
  finished = false;
  helperChance = HELPER_CHANCE;
  streak = 0;
  quests: Quest[] = [];
  questsDone = 0;
  private questId = 0;
  /** Swaps left, and tiles that left the board so far (only with `clear`). */
  swapsLeft = 0;
  tilesCleared = 0;
  specials: Special[] = [];

  constructor(seed: string, kind: GridKind = 'hex', opts: GameOptions = {}) {
    this.seed = seed;
    this.opts = opts;
    this.layout = getLayout(kind);
    this.n = this.layout.edges;
    // hex keeps the plain seed so old hex seeds still give the same game
    this.rng = makeRng(kind === 'hex' ? seed : `${kind}:${seed}`);
    this.layout.zones.slice(0, opts.zones ?? this.layout.zones.length).forEach((z, i) => this.addZone(z, i === 0));
    if (opts.clear) {
      this.zones.forEach((z) => (z.unlocked = true));
      this.swapsLeft = opts.swaps ?? 0;
    }
    this.addFeatures();
    // The game opens with a random tile in the centre.
    const centre = this.cells.get(this.layout.start)!;
    centre.tile = this.randomTile(centre.n);
    centre.placedTurn = 0;
    for (let i = 0; i < SLOT_COUNT; i++) this.slots.push(this.randomTile());
    for (let i = 0; i < QUEST_COUNT; i++) this.quests.push(this.newQuest());
  }

  /** Board shape, rocks and ×2 cells (from the seed, so the same seed gives the same board). */
  private addFeatures(): void {
    const o = this.opts;
    if (o.shape && o.shape !== 'full') {
      const r = Math.max(...[...this.cells.values()].map((c) => Math.hypot(c.g.x, c.g.y)));
      for (const z of this.zones) {
        if (z.idx === 0) continue;
        z.cells = z.cells.filter((k) => {
          const c = this.cells.get(k)!;
          if (inShape(o.shape!, c.g.x, c.g.y, r)) return true;
          this.cells.delete(k);
          return false;
        });
      }
    }
    const pickFrom = (cands: Cell[], count: number, ok: (c: Cell) => boolean, mark: (c: Cell) => void) => {
      const pool = [...cands];
      for (let i = 0; i < count && pool.length; ) {
        const c = pool.splice(Math.floor(this.rng() * pool.length), 1)[0];
        if (!ok(c)) continue;
        mark(c);
        i++;
      }
    };
    const outside = [...this.cells.values()].filter((c) => c.zone > 0);
    // rocks never touch each other, so no pocket of the board is walled off
    pickFrom(outside, o.rocks ?? 0, (c) => !c.g.nb.some((k) => k && this.cells.get(k)?.rock), (c) => (c.rock = true));
    pickFrom(
      [...this.cells.values()].filter((c) => c.k !== this.layout.start),
      o.bonus ?? 0,
      (c) => !c.rock,
      (c) => (c.bonus = true),
    );
  }

  /**
   * A random tile. On the mixed board its shape follows the empty cells where tiles can go now (a random one of
   * them), so the tray offers squares and triangles about as often as the board needs them.
   */
  private randomTile(n?: number): Tile {
    if (n === undefined) {
      if (this.layout.shapes.size > 1) {
        const front = this.frontier();
        n = front.length ? front[Math.floor(this.rng() * front.length)].n : this.n;
      } else n = this.n;
    }
    return generateTile(this.rng, n);
  }

  /** Turns a tile with `edges` wedges may take. */
  rotationsFor(edges: number): number[] {
    return shapeFor(this.layout, edges).rotations;
  }

  private newQuest(): Quest {
    return makeQuest(this.rng, ++this.questId, this.quests.map((q) => q.kind), this.n);
  }

  /** Neighbour cell across edge e (only cells on the board), and its touching edge. */
  neighbour(c: Cell, e: number): [Cell, number] | null {
    const k = c.g.nb[e];
    const n = k ? this.cells.get(k) : undefined;
    return n ? [n, c.g.nbEdge[e]] : null;
  }

  /** Colour each edge must have to match placed neighbours (null = free). */
  private constraints(c: Cell): (number | null)[] {
    return Array.from({ length: c.n }, (_, e) => {
      const nb = this.neighbour(c, e);
      return nb && nb[0].tile ? nb[0].tile[nb[1]] : null;
    });
  }

  /** Next tile for a slot: usually random, sometimes shaped to fit a tight hole. */
  private nextTile(forceFit = false): Tile {
    const ramp = this.opts.ramp ? Math.max(HELPER_FLOOR, 1 - this.turn / this.opts.ramp) : 1;
    if (forceFit || this.rng() < this.helperChance * ramp) {
      const t = this.fittingTile();
      if (t) return t;
    }
    return this.randomTile();
  }

  /** Build a tile that fits a constrained empty cell (cells with more neighbours are picked more often). */
  private fittingTile(): Tile | null {
    const front = this.frontier();
    if (!front.length) return null;
    const weights = front.map((c) => {
      const n = this.constraints(c).filter((x) => x !== null).length;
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
    const need = this.constraints(cell);
    const n = cell.n;
    // Start from ordinary random tiles, turned to match as many fixed edges as they can, and keep the best one.
    // Then the fixed edges are set. The free edges keep the random tile's colour runs, so a helper tile is no
    // more often a single colour than any other tile (extending a neighbour's colour made most early ones solid).
    const rots = this.rotationsFor(n);
    let best: Tile = [];
    let bestHits = -1;
    for (let i = 0; i < 6; i++) {
      const base = generateTile(this.rng, n);
      for (const r of rots) {
        const t = rotateTile(base, r);
        let hits = this.rng() * 0.5;
        need.forEach((c, e) => { if (c !== null && t[e] === c) hits++; });
        if (hits > bestHits) {
          bestHits = hits;
          best = t;
        }
      }
    }
    const tile = best.map((c, e) => need[e] ?? c);
    // A free random rotation so the fit is not handed over ready-made.
    return rotateTile(tile, rots[Math.floor(this.rng() * rots.length)]);
  }

  private addZone(def: ZoneDef, unlocked: boolean): Zone {
    const zone: Zone = { idx: this.zones.length, ...def, unlocked, cells: [] };
    for (const g of this.layout.cells.values()) {
      if (g.ring < def.minRing || g.ring > def.maxRing) continue;
      this.cells.set(g.k, {
        k: g.k,
        g,
        n: g.poly.length,
        rock: false,
        bonus: false,
        ring: g.ring,
        zone: zone.idx,
        tile: null,
        scored: new Array<boolean>(g.poly.length).fill(false),
        placedTurn: -1,
        gold: false,
        joker: false,
      });
      zone.cells.push(g.k);
    }
    this.zones.push(zone);
    this.maxRing = Math.max(this.maxRing, def.maxRing);
    return zone;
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

  /** Tiles still needed in zone `z` before the next zone opens (rocks do not count). */
  unlockNeed(z: Zone): number {
    const room = z.cells.filter((k) => !this.cells.get(k)!.rock).length;
    return Math.max(0, Math.ceil(room * UNLOCK_THRESHOLD) - this.zoneFill(z));
  }

  nextLockedZone(): Zone | undefined {
    return this.zones.find((z) => !z.unlocked);
  }

  /** Can `tile` (already rotated) go on cell k? */
  canPlace(k: string, tile: Tile): boolean {
    const cell = this.cells.get(k);
    if (!cell || cell.tile || cell.rock || tile.length !== cell.n || !this.zones[cell.zone].unlocked || this.finished) return false;
    let adjacent = false;
    for (let e = 0; e < cell.n; e++) {
      const nb = this.neighbour(cell, e);
      if (nb && nb[0].tile) {
        adjacent = true;
        if (nb[0].tile[nb[1]] !== tile[e]) return false;
      }
    }
    // New tiles must touch the board (the centre always starts with a tile).
    return adjacent;
  }

  validRotations(k: string, tile: Tile): number[] {
    const out: number[] = [];
    for (const rot of this.rotationsFor(tile.length)) if (this.canPlace(k, rotateTile(tile, rot))) out.push(rot);
    return out;
  }

  /**
   * Why `raw` cannot go on cell k, for feedback when a tile is dropped on the wrong spot.
   * `bad`: the edges whose colour clashes with the neighbour, for the allowed turn with the fewest clashes.
   */
  whyNot(k: string, raw: Tile | null): { reason: 'filled' | 'rock' | 'shape' | 'locked' | 'apart' | 'colors'; bad: number[] } | null {
    const cell = this.cells.get(k);
    if (!cell) return null;
    if (cell.tile) return { reason: 'filled', bad: [] };
    if (cell.rock) return { reason: 'rock', bad: [] };
    if (raw && raw.length !== cell.n) return { reason: 'shape', bad: [] };
    if (!this.zones[cell.zone].unlocked) return { reason: 'locked', bad: [] };
    const cons = this.constraints(cell);
    if (cons.every((c) => c === null)) return { reason: 'apart', bad: [] };
    let bad: number[] = [];
    if (raw) {
      let best: number[] | null = null;
      for (const rot of this.rotationsFor(raw.length)) {
        const t = rotateTile(raw, rot);
        const b = cons.flatMap((c, e) => (c !== null && c !== t[e] ? [e] : []));
        if (!best || b.length < best.length) best = b;
      }
      bad = best ?? [];
    }
    return { reason: 'colors', bad };
  }

  /** Cells where a tile could go at all (empty, open, touching the board). */
  frontier(): Cell[] {
    const out: Cell[] = [];
    for (const c of this.cells.values()) {
      if (c.tile || c.rock || !this.zones[c.zone].unlocked) continue;
      for (let e = 0; e < c.n; e++) {
        if (this.neighbour(c, e)?.[0].tile) {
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
      for (const c of front) for (const rot of this.validRotations(c.k, tile)) moves.push({ slot, k: c.k, rot });
    });
    return moves;
  }

  hasAnyMove(): boolean {
    const front = this.frontier();
    for (const tile of this.slots) {
      if (!tile) continue;
      for (const c of front) for (const rot of this.rotationsFor(tile.length)) if (this.canPlace(c.k, rotateTile(tile, rot))) return true;
    }
    return false;
  }

  /** Regions that are still open (touch an empty cell or the board's edge). */
  openRegions(): WedgeRef[][] {
    const seen = new Set<string>();
    const out: WedgeRef[][] = [];
    for (const c of this.cells.values()) {
      if (!c.tile) continue;
      for (let w = 0; w < c.n; w++) {
        if (c.scored[w] || seen.has(`${c.k}|${w}`)) continue;
        const g = this.findRegion(c.k, w);
        g.forEach(([k, ww]) => seen.add(`${k}|${ww}`));
        out.push(g);
      }
    }
    return out;
  }

  isBoardFull(): boolean {
    for (const c of this.cells.values()) if (!c.tile && !c.rock) return false;
    return true;
  }

  /** Nothing in the tray, special tiles included, can go on the board. */
  get stuck(): boolean {
    if (this.hasAnyMove()) return false;
    const front = this.frontier();
    return !front.length || !this.specials.some((s) => s.kind === 'joker' || front.some((c) => this.validRotations(c.k, s.tile!).length > 0));
  }

  /** The game is over by itself: the board is full and cannot grow, or (with `clear`) nothing fits any more. */
  get outOfPlay(): boolean {
    if (this.opts.clear) return this.stuck && (!this.swapsLeft || !this.frontier().length);
    return this.isBoardFull() && !this.canContinue();
  }

  place(slot: number, k: string, rot: number): PlaceResult | null {
    const raw = this.slots[slot];
    if (!raw) return null;
    const tile = rotateTile(raw, rot);
    if (!this.canPlace(k, tile)) return null;
    this.slots[slot] = this.nextTile();
    return this.commit(this.cells.get(k)!, tile);
  }

  /** The tile a joker would become on cell k: every edge copies its neighbour, free edges extend those colours. */
  jokerTileFor(k: string): Tile | null {
    const cell = this.cells.get(k);
    if (!cell || cell.tile || cell.rock || !this.zones[cell.zone].unlocked) return null;
    const t = this.constraints(cell);
    if (t.every((c) => c === null)) return null;
    const n = cell.n;
    while (t.some((c) => c === null)) {
      for (let i = 0; i < n; i++) if (t[i] === null && t[(i + n - 1) % n] !== null) t[i] = t[(i + n - 1) % n];
    }
    return t as Tile;
  }

  /** Use special `idx` on cell k. Gold tiles use `rot` like normal tiles. */
  useSpecial(idx: number, k: string, rot: number): PlaceResult | null {
    const sp = this.specials[idx];
    const cell = this.cells.get(k);
    if (!sp || !cell || this.finished) return null;
    const tile = sp.kind === 'joker' ? this.jokerTileFor(k) : rotateTile(sp.tile!, rot);
    if (!tile || !this.canPlace(k, tile)) return null;
    this.specials.splice(idx, 1);
    cell.gold = sp.kind === 'gold';
    cell.joker = sp.kind === 'joker';
    return this.commit(cell, tile);
  }

  /**
   * What placing `tile` on cell k would close, and for how many points (chain bonuses included), without changing
   * the game. Used to preview a move while the tile is held over a spot.
   */
  preview(k: string, tile: Tile, gold = false): { regions: Array<{ color: number; wedges: WedgeRef[]; points: number }>; points: number; clears: string[] } {
    const cell = this.cells.get(k);
    if (!cell || cell.tile) return { regions: [], points: 0, clears: [] };
    const wasGold = cell.gold;
    cell.tile = tile;
    cell.gold = gold;
    const regions: Array<{ color: number; wedges: WedgeRef[]; points: number }> = [];
    try {
      const seen = new Set<string>();
      for (let w = 0; w < cell.n; w++) {
        if (seen.has(`${k}|${w}`)) continue;
        const wedges = this.findRegion(k, w);
        wedges.forEach(([ck, cw]) => seen.add(`${ck}|${cw}`));
        if (this.isClosed(wedges)) regions.push({ color: tile[w], wedges, points: this.regionValue(wedges).points });
      }
    } finally {
      cell.tile = null;
      cell.gold = wasGold;
    }
    let points = regions.reduce((a, r) => a + r.points, 0);
    if (regions.length) {
      const multi = MULTI_BONUS;
      points += multi * (regions.length - 1) + Math.min(STREAK_BONUS_MAX, STREAK_BONUS * this.streak);
    }
    const clears: string[] = [];
    if (this.opts.clear) {
      const lit = new Map<string, number>();
      for (const r of regions) for (const [ck] of r.wedges) lit.set(ck, (lit.get(ck) ?? 0) + 1);
      for (const [ck, n] of lit) {
        const c = this.cells.get(ck)!;
        if (c.scored.filter(Boolean).length + n === c.n) clears.push(ck);
      }
    }
    return { regions, points, clears };
  }

  /** Put a tile on the board, score closed regions, add chain bonuses, advance missions. */
  private commit(cell: Cell, tile: Tile): PlaceResult {
    cell.tile = tile;
    cell.placedTurn = this.turn;
    this.turn++;

    // Every region whose closure could change passes through the new tile.
    const regions: Region[] = [];
    const seen = new Set<string>();
    for (let w = 0; w < cell.n; w++) {
      if (seen.has(`${cell.k}|${w}`) || cell.scored[w]) continue;
      const wedges = this.findRegion(cell.k, w);
      wedges.forEach(([ck, cw]) => seen.add(`${ck}|${cw}`));
      if (this.isClosed(wedges)) regions.push(this.scoreRegion(wedges));
    }

    // Chains: several regions at once, and closing moves in a row.
    // Flat bonuses (not multipliers) so a late cascade of closures does not dominate the score.
    const base = regions.reduce((sum, g) => sum + g.points, 0);
    this.streak = regions.length ? this.streak + 1 : 0;
    const multi = MULTI_BONUS;
    const bonus = regions.length ? multi * (regions.length - 1) + Math.min(STREAK_BONUS_MAX, STREAK_BONUS * (this.streak - 1)) : 0;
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

    const cleared = this.opts.clear ? this.sweep(cell) : [];
    return { regions, points, bonus, streak: this.streak, questsDone, unlockedZone, cleared, boardFull: this.isBoardFull() };
  }

  /** Take every tile whose slices all belong to closed regions off the board. `last` stays if nothing else would. */
  private sweep(last: Cell): ClearedTile[] {
    const done = [...this.cells.values()].filter((c) => c.tile && c.scored.every(Boolean));
    const keep = done.length === this.placedCount ? last : null;
    const out: ClearedTile[] = [];
    for (const c of done) {
      if (c === keep) continue;
      out.push({ k: c.k, tile: c.tile!, gold: c.gold });
      c.tile = null;
      c.scored.fill(false);
      c.gold = c.joker = false;
      c.placedTurn = -1;
    }
    this.tilesCleared += out.length;
    return out;
  }

  private makeSpecial(kind: SpecialKind): Special {
    return { kind, tile: kind === 'gold' ? this.randomTile() : null };
  }

  /** Cost of throwing a tile away right now: free when no tile fits anywhere. */
  discardCost(): number {
    return this.hasAnyMove() ? DISCARD_COST : 0;
  }

  /** Throw away a slot tile. When stuck it is free and the replacement is built to fit. */
  discard(slot: number): number | null {
    if (!this.slots[slot] || this.finished) return null;
    if (this.opts.clear) {
      if (!this.swapsLeft) return null;
      this.swapsLeft--;
      this.slots[slot] = this.nextTile(!this.hasAnyMove());
      this.discards++;
      return 0;
    }
    const cost = this.discardCost();
    this.slots[slot] = this.nextTile(cost === 0);
    this.score -= cost;
    if (cost) this.discards++;
    return cost;
  }

  /** Is there another ring the layout can add? */
  canContinue(): boolean {
    if (this.opts.noContinue) return false;
    for (const g of this.layout.cells.values()) if (g.ring === this.maxRing + 1) return true;
    return false;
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

  /** Connected wedges of one colour, not crossing into already scored wedges. */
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
      for (const nw of [(cw + 1) % c.n, (cw + c.n - 1) % c.n]) {
        if (c.tile![nw] === color && !c.scored[nw]) push(ck, nw);
      }
      const nb = this.neighbour(c, cw);
      if (nb && nb[0].tile && !nb[0].scored[nb[1]] && nb[0].tile[nb[1]] === color) push(nb[0].k, nb[1]);
    }
    return out;
  }

  /**
   * Closed = every wedge faces another tile or a rock. Facing an empty cell OR the board's edge keeps it open:
   * the player has to surround a region with tiles. (If the edge counted as closed, a full board would close
   * everything by itself, and after "continue" the new ring could score next to regions already scored.)
   */
  isClosed(wedges: WedgeRef[]): boolean {
    for (const [ck, cw] of wedges) {
      const nb = this.neighbour(this.cells.get(ck)!, cw);
      if (!nb || (!nb[0].tile && !nb[0].rock)) return false;
    }
    return true;
  }

  /** Wedges a region needs to count as big (×2). */
  get bigWedges(): number {
    return Math.round(BIG_AREA * this.n);
  }

  /**
   * Every wedge (colour slice) of the region scores its zone's value, doubled on a gold tile. A tile that is all
   * one colour gives as many points as it has wedges; a tile that lends the region one slice gives one.
   */
  regionValue(wedges: WedgeRef[]): { cells: string[]; baseValue: number; big: boolean; points: number } {
    const cells = [...new Set(wedges.map(([k]) => k))];
    const baseValue = wedges.reduce((s, [k]) => {
      const c = this.cells.get(k)!;
      return s + this.zones[c.zone].value * (c.gold ? 2 : 1) * (c.bonus ? 2 : 1);
    }, 0);
    const big = wedges.length >= this.bigWedges;
    return { cells, baseValue, big, points: Math.ceil(baseValue * (big ? BIG_MULTIPLIER : 1)) };
  }

  private scoreRegion(wedges: WedgeRef[]): Region {
    for (const [k, w] of wedges) this.cells.get(k)!.scored[w] = true;
    const first = this.cells.get(wedges[0][0])!;
    const v = this.regionValue(wedges);
    this.regionsClosed++;
    this.bestRegion = Math.max(this.bestRegion, v.points);
    const region = { color: first.tile![wedges[0][1]], wedges, ...v, turn: this.turn - 1 };
    this.closedRegions.push(region);
    return region;
  }
}
