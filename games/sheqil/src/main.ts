import { sfx } from './audio';
import { BIG_MULTIPLIER, CONTINUE_VALUE, DISCARD_COST, Game, MULTI_BONUS, STREAK_BONUS, UNLOCK_THRESHOLD, type GameOptions, type PlaceResult } from './game';
import { isOpen, LEVELS, loadProgress, nextLevel, passed, saveProgress, SHAPE_ORDER, starsFor, STEP_NAMES, totalBest, totalStars, type LevelDef } from './levels';
import { levelTileSvg, mosaicSvg } from './mosaic';
import { usePalette } from './palette';
import { SPECIAL_INFO, type Quest } from './quests';
import { setGoal, starIcon } from './goal';
import { getLayout, LAYOUT_NAMES, type GridKind } from './grid';
import { drawSpecialIcon, drawTileIcon, iconUnit, Renderer, type Ghost } from './render';
import { randomSeed } from './rng';
import { COLORS, rotateTile, type Tile } from './tiles';
import { saveKey, TRIAL } from './trial';
import { setTheme, theme, THEMES, onThemeChange, type ThemeId } from './theme';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

const canvas = $<HTMLCanvasElement>('#board');
const scoreEl = $('#score');
const whereEl = $('#where');
const goalEl = $('#goal');
const mapEl = $('#map');
const endEl = $('#end');
const statusEl = $('#status');
const discardCostEl = $('#discard-cost');
const slotEls = [...document.querySelectorAll<HTMLButtonElement>('.slot')];
const modal = $('#modal');
const modalBody = $('#modal-body');
const modalButtons = $('#modal-buttons');
const questsEl = $('#quests');
const specialsEl = $('#specials');
const streakEl = $('#streak');

const renderer = new Renderer(canvas);
/** Board layout of the current level. */
let kind: GridKind = 'tri';

/** The level being played, and the player's best score on every level. */
let level: LevelDef = LEVELS[0];
let progress = loadProgress();
/** Star thresholds already announced in this game (0 = none, 1 = the target, …). */
let announced = 0;

let game: Game;
let selected = 0;
let rotations = [0, 0, 0];

/** Where a dragged tile comes from: one of the 3 tile slots or the special-tile tray. */
type Source = { kind: 'slot'; i: number } | { kind: 'special'; i: number };

/** A tile being dragged. It becomes a real drag once the pointer has moved a little. */
interface Drag {
  src: Source;
  pointerId: number;
  x0: number;
  y0: number;
  x: number;
  y: number;
  touch: boolean;
  started: boolean;
  ghosts: Ghost[];
  target: Ghost | null;
  /** Pixels per icon unit of the tray icon the drag started from. */
  fromUnit: number;
  /** Centre of the floating tile (client px); on touch it floats above the finger. */
  cx: number;
  cy: number;
}
/** The picked-up tile is drawn this much bigger than its tray icon. */
const PICKUP_GROW = 1.18;
let drag: Drag | null = null;
const dragEl = $('#drag');
const dragCanvas = dragEl.querySelector('canvas')!;
let slotFits = [true, true, true];
let shownScore = 0;
/** Show every spot the held tile fits (ghosts). Off: only the spot it would drop on. */
let hintsOn = localStorage.getItem('sheqil.hints') !== '0';
/** A card or a full screen covers the board. */
const busy = () => !modal.hidden || !mapEl.hidden || !endEl.hidden;
/** A level is being played (false behind the map at launch, and once a level is over). */
let playing = false;

const fmt = (v: number) => (v === CONTINUE_VALUE ? '½' : String(v));

/** Best score on the current level. */
function best(): number {
  return progress.best[level.n] ?? 0;
}

/** Start (or restart) a level with a fresh tile order. */
function startLevel(l: LevelDef, seed = randomSeed()): void {
  level = l;
  announced = 0;
  localStorage.setItem(saveKey('level'), String(l.n));
  startGame(seed, l.kind, l.opts);
  playing = true;
  mapEl.hidden = endEl.hidden = true;
  updateInsets();
  renderer.resetCamera(game);
  renderer.banner(`Hedef ${l.stars[0]} puan`);
}

function startGame(seed: string, grid: GridKind, opts: GameOptions = {}): void {
  kind = grid;
  usePalette(kind);
  game = new Game(seed, kind, opts);
  selected = 0;
  rotations = [0, 0, 0];
  cancelDrag();
  shownScore = 0;
  shownQuestIds = '';
  renderer.resize(game);
  refreshQuests();
  updateInsets();
  renderer.resetCamera(game);
  refresh();
}

function currentTile(): Tile | null {
  const t = game.slots[selected];
  return t ? rotateTile(t, rotations[selected]) : null;
}

// ---- view state -----------------------------------------------------------

function refresh(): void {
  const front = game.frontier();
  slotFits = game.slots.map((t) => !!t && front.some((c) => game.validRotations(c.k, t).length > 0));
  refreshSlots();
  refreshSpecials();
  refreshQuests();
  refreshHud();
}

function refreshSpecials(): void {
  specialsEl.innerHTML = '';
  // shown before drawing: icons in a hidden tray would be measured as 0×0
  specialsEl.hidden = !game.specials.length;
  game.specials.forEach((sp, i) => {
    const b = document.createElement('button');
    b.className = 'special';
    b.title = `${SPECIAL_INFO[sp.kind].name}: ${SPECIAL_INFO[sp.kind].desc}`;
    b.innerHTML = `<canvas></canvas><span>${SPECIAL_INFO[sp.kind].name}</span>`;
    b.addEventListener('pointerdown', (e) => beginPress(e, b, { kind: 'special', i }));
    specialsEl.append(b);
    drawSpecialIcon(b.querySelector('canvas')!, sp, game.layout);
  });
}

let shownQuestIds = '';
function refreshQuests(): void {
  const ids = game.quests.map((q) => q.id).join(',');
  const fresh = new Set(shownQuestIds ? game.quests.filter((q) => !shownQuestIds.split(',').includes(String(q.id))).map((q) => q.id) : []);
  shownQuestIds = ids;
  questsEl.innerHTML = game.quests
    .map((q) => {
      const [a, b] = questShort(q);
      const pips = q.target > 1 ? `<span class="q-pips">${Array.from({ length: q.target }, (_, i) => `<i class="${i < q.progress ? 'on' : ''}"></i>`).join('')}</span>` : '';
      return `<button type="button" class="quest${fresh.has(q.id) ? ' fresh' : ''}" title="Ödül: ${SPECIAL_INFO[q.reward].name}">
        <canvas></canvas><span class="q-long">${q.text}</span><span class="q-short"><b>${a}</b><span>${b}</span></span>${pips}</button>`;
    })
    .join('');
  questsEl.querySelectorAll<HTMLButtonElement>('.quest').forEach((b, i) => {
    const q = game.quests[i];
    // the icon is the reward: a joker or a gold tile
    drawSpecialIcon(b.querySelector('canvas')!, { kind: q.reward, tile: q.reward === 'gold' ? Array<number>(game.n).fill(2) : null }, game.layout);
    b.addEventListener('click', () => renderer.banner(`${q.text}: ${SPECIAL_INFO[q.reward].name}`));
  });
}

/** A mission in two short lines, for phones. */
function questShort(q: Quest): [string, string] {
  const c = `<i class="dot" style="background:${theme().colors[q.color].base}"></i>${COLORS[q.color].name}`;
  switch (q.kind) {
    case 'colorSize':
      return [`${q.n}+ karo`, c];
    case 'multi':
      return [`${q.n} bölge`, 'birden'];
    case 'streak':
      return [`${q.n} hamle`, 'art arda'];
    case 'bigPoints':
      return [`${q.n}+ puan`, 'tek bölge'];
    case 'colorCount':
      return [`${q.n} bölge`, c];
  }
}

/** Tiles the tray showed last time, to spot newly dealt ones. */
let dealt: (Tile | null)[] = [];
function refreshSlots(): void {
  slotEls.forEach((el, i) => {
    const t0 = game.slots[i];
    if (dealt.length && t0 && dealt[i] !== t0) {
      el.classList.remove('arrive');
      void el.offsetWidth;
      el.classList.add('arrive');
    }
    dealt[i] = t0;
    el.classList.toggle('selected', i === selected);
    el.classList.toggle('nofit', !slotFits[i]);
    const t = game.slots[i];
    drawTileIcon(el.querySelector('canvas')!, t ? rotateTile(t, rotations[i]) : null, game.layout);
  });
}

let scoreAnim = 0;
/** The score rolls up to its new value instead of jumping. */
function countScore(to: number): void {
  cancelAnimationFrame(scoreAnim);
  const from = Number(scoreEl.textContent) || 0;
  if (to <= from || to - from < 2) {
    scoreEl.textContent = String(to);
    return;
  }
  const t0 = performance.now();
  const dur = Math.min(900, 280 + (to - from) * 14);
  const step = (now: number) => {
    const t = Math.min(1, (now - t0) / dur);
    scoreEl.textContent = String(Math.round(from + (to - from) * (1 - Math.pow(1 - t, 3))));
    if (t < 1) scoreAnim = requestAnimationFrame(step);
  };
  scoreAnim = requestAnimationFrame(step);
}

function refreshHud(): void {
  if (shownScore !== game.score) {
    scoreEl.classList.remove('pop');
    void scoreEl.offsetWidth;
    scoreEl.classList.add('pop');
  }
  shownScore = game.score;
  countScore(game.score);
  streakEl.hidden = game.streak < 2;
  streakEl.textContent = `Seri ${game.streak}`;
  whereEl.textContent = `Bölüm ${level.n}`;
  setGoal(goalEl, game.score, level.stars);

  const stuck = !game.finished && !game.isBoardFull() && !slotFits.some(Boolean);
  const cost = stuck ? 0 : DISCARD_COST;
  discardCostEl.textContent = TRIAL ? `${game.swapsLeft} hak` : cost ? `−${cost}` : 'ücretsiz';
  if (TRIAL) $<HTMLButtonElement>('#btn-discard').disabled = !game.swapsLeft;
  statusEl.classList.toggle('warn', stuck);
  $('#btn-discard').classList.toggle('free', stuck && (!TRIAL || game.swapsLeft > 0));
  if (game.finished) statusEl.textContent = 'Bölüm bitti.';
  else if (game.isBoardFull()) statusEl.textContent = 'Tahta doldu!';
  else if (TRIAL && game.outOfPlay) statusEl.textContent = 'Sığan karo kalmadı.';
  else if (TRIAL && stuck) statusEl.textContent = game.stuck ? 'Hiçbir karo sığmıyor. Seçili karoyu değiştir.' : `Karo sığmıyor: özel karo${game.swapsLeft ? ' ya da değiştir' : 'nu kullan'}.`;
  else if (stuck) statusEl.textContent = 'Hiçbir karo sığmıyor. Değiştir şimdi ücretsiz.';
  else {
    const locked = game.nextLockedZone();
    if (locked) {
      const inner = game.zones[locked.idx - 1];
      const need = game.unlockNeed(inner);
      statusEl.textContent = `${locked.name} ${need} karo sonra açılır`;
    } else statusEl.textContent = '';
  }
  updateInsets();
}

/** Every spot where the dragged tile fits; normal tiles are turned to the fitting rotation closest to the current one. */
function computeGhosts(src: Source): Ghost[] {
  if (game.finished) return [];
  if (src.kind === 'special') {
    const sp = game.specials[src.i];
    if (!sp) return [];
    if (sp.kind === 'joker') {
      const out: Ghost[] = [];
      for (const c of game.frontier()) {
        const t = game.jokerTileFor(c.k);
        if (t && game.canPlace(c.k, t)) out.push({ k: c.k, rot: 0, tile: t });
      }
      return out;
    }
    return ghostsFor(sp.tile!, 0).map((g) => ({ ...g, gold: true }));
  }
  const raw = game.slots[src.i];
  return raw ? ghostsFor(raw, rotations[src.i]) : [];
}

function ghostsFor(raw: Tile, cur: number): Ghost[] {
  const out: Ghost[] = [];
  for (const c of game.frontier()) {
    const rots = game.validRotations(c.k, raw);
    if (!rots.length) continue;
    const n = raw.length;
    const rot = rots.includes(cur) ? cur : rots.reduce((a, b) => ((a - cur + n) % n <= (b - cur + n) % n ? a : b));
    out.push({ k: c.k, rot, tile: rotateTile(raw, rot) });
  }
  return out;
}

// ---- actions ----------------------------------------------------------------

function select(i: number): void {
  if (i === selected) rotate(1);
  else {
    selected = i;
    sfx.select();
    refresh();
  }
}

function rotate(dir: number): void {
  // only turns that map the shape onto itself (a rhombus only turns 180°)
  const t = game.slots[selected];
  const turns = game.rotationsFor(t ? t.length : game.n);
  const el = slotEls[selected].querySelector('canvas')!;
  if (turns.length < 2) {
    sfx.invalid();
    el.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-6deg)' }, { transform: 'rotate(6deg)' }, { transform: 'rotate(0)' }], { duration: 220 });
    return;
  }
  const i = Math.max(0, turns.indexOf(rotations[selected]));
  rotations[selected] = turns[(i + dir + turns.length) % turns.length];
  sfx.rotate();
  el.style.transition = 'none';
  el.style.transform = `rotate(${(-360 / turns.length) * dir}deg)`;
  refreshSlots();
  requestAnimationFrame(() => {
    el.style.transition = '';
    el.style.transform = '';
  });
  if (drag?.started) {
    drag.ghosts = computeGhosts(drag.src);
    updateDrag();
  }
}

function place(slot: number, k: string, rot: number): void {
  const res = game.place(slot, k, rot);
  if (!res) return;
  rotations[slot] = 0;
  afterMove(res, k);
}

function useSpecial(i: number, k: string, rot: number): void {
  const res = game.useSpecial(i, k, rot);
  if (!res) return;
  afterMove(res, k);
}

/** A short vibration where the device has one (Android); follows the sound switch. */
function buzz(pattern: number | number[]): void {
  if (sfx.isMuted()) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* not allowed here */
  }
}

/** Feedback after a tile landed: effects, chain bonus, missions, unlocks. */
function afterMove(res: PlaceResult, k: string): void {
  renderer.tilePlaced(game, k);
  sfx.place();
  buzz(res.regions.length ? [10, 50, 16] : 8);
  if (res.bonus > 0) renderer.chainGlow((res.regions.length - 1) * 0.35 + (res.streak - 1) * 0.15);
  res.regions.forEach((reg, i) => {
    renderer.regionClosed(game, reg, i, k);
    sfx.region(reg.color, reg.cells.length, i);
  });
  if (res.bonus > 0) {
    const parts = [];
    if (res.regions.length > 1) parts.push(`${res.regions.length} bölge birden`);
    if (res.streak > 1) parts.push(`seri ${res.streak}`);
    renderer.chainPopup(k, `+${res.bonus}`, parts.join(' · '), res.regions.length * 140 + 150);
  }
  if (res.cleared.length) {
    const wait = 420 + (res.regions.length - 1) * 140;
    renderer.tilesCleared(res.cleared, wait);
    const g = game;
    setTimeout(() => {
      if (g === game) sfx.clear(res.cleared.length);
    }, wait);
  }
  let delay = 250;
  for (const d of res.questsDone) {
    setTimeout(() => {
      renderer.banner(d.reward ? `Görev tamam: ${SPECIAL_INFO[d.reward].name} kazandın` : `Görev tamam: +${d.points}`);
      sfx.quest();
    }, delay);
    delay += 1200;
  }
  if (res.unlockedZone !== null) {
    const z = game.zones[res.unlockedZone];
    setTimeout(() => {
      renderer.banner(z.value === 1 ? `${z.name} açıldı` : `${z.name} açıldı: ×${fmt(z.value)}`);
      sfx.unlock();
    }, delay);
  }
  renderer.frameShape(game);
  refresh();
  // the target and each star are announced once, as the score passes them
  const reached = starsFor(level, game.score);
  if (reached > announced) {
    const text = reached === 3 ? 'Üç yıldız tamam!' : reached === 2 ? 'İkinci yıldız!' : 'Hedef tamam!';
    announced = reached;
    setTimeout(() => {
      renderer.banner(text);
      sfx.fanfare();
    }, delay + 300);
  }
  endIfOver();
}

/** Nothing can be played any more: the level ends after a moment. */
function endIfOver(): void {
  if (!game.outOfPlay) return;
  const g = game;
  if (TRIAL) {
    setTimeout(() => {
      if (g === game && !g.finished) renderer.banner('Yer kalmadı', true);
    }, 1000);
  }
  setTimeout(() => {
    if (g === game) levelEnd(); // unless another level was started meanwhile
  }, TRIAL ? 2400 : 1300);
}

function discard(): void {
  if (busy() || game.finished) return;
  const cost = game.discard(selected);
  if (cost === null) return;
  rotations[selected] = 0;
  sfx.discard();
  refresh();
  if (TRIAL) endIfOver();
}

// ---- modals -----------------------------------------------------------------

interface ModalButton {
  label: string;
  primary?: boolean;
  /** SVG icon shown before the label (menu rows). */
  icon?: string;
  action: () => void;
}

interface ModalOptions {
  /** Extra class on the card, e.g. 'menu'. */
  cls?: string;
  /** Tapping outside the card closes it (not for end-of-game cards). */
  dismissible?: boolean;
}

let modalDismissible = false;
const modalCard = modal.querySelector('.card') as HTMLElement;

function showModal(html: string, buttons: ModalButton[], opts: ModalOptions = {}): void {
  cancelDrag();
  modalDismissible = !!opts.dismissible;
  modalCard.className = `card${opts.cls ? ` ${opts.cls}` : ''}`;
  modalBody.innerHTML = html;
  modalButtons.innerHTML = '';
  for (const b of buttons) {
    const el = document.createElement('button');
    if (b.icon) el.innerHTML = `${b.icon}<span>${b.label}</span>`;
    else el.textContent = b.label;
    if (b.primary) el.className = 'primary';
    el.onclick = () => {
      closeModal();
      b.action();
    };
    modalButtons.append(el);
  }
  modal.hidden = false;
  modalCard.scrollTop = 0;
  (modalButtons.querySelector('.primary') as HTMLButtonElement | null)?.focus({ preventScroll: true });
}

function closeModal(): void {
  modal.hidden = true;
}
modal.addEventListener('pointerdown', (e) => {
  if (e.target === modal && modalDismissible) closeModal();
});

/** The trial's rules: the usual three, and what is new. */
function showTrialHelp(): void {
  localStorage.setItem(saveKey('seenHelp'), '1');
  const specials = Object.values(SPECIAL_INFO)
    .map((x) => `<li><b>${x.name}:</b> ${x.desc.charAt(0).toLowerCase()}${x.desc.slice(1)}</li>`)
    .join('');
  showModal(
    `<h2>Boşalan tahta</h2>
     <p>Bu bir deneme. Asıl oyundaki kayıtların etkilenmez.</p>
     <ol class="steps">
       <li><b>Sürükle, bırak.</b> Değen kenarların rengi aynı olmalı.</li>
       <li><b>Bölgeyi kapat.</b> Aynı renkli parçaların her kenarı bir karoya değince bölge kapanır, puan verir ve dilimleri parlar.</li>
       <li><b>Karoyu kaldır.</b> Bütün dilimleri parlayan karo tahtadan kalkar, yeri boşalır. Karoyu tutarken kalkacak karoların çevresi çizilir.</li>
       <li><b>Yer bırak.</b> Hiçbir karo sığmayınca bölüm biter.</li>
     </ol>
     <h3>Puan</h3>
     <p>Her renk dilimi 1 puan, ${game.bigWedges} ve daha çok dilimli bölge <b>×${BIG_MULTIPLIER}</b>. Tek karoyla ikinci bölge +${MULTI_BONUS}, art arda kapanışlar seri yapar: +${STREAK_BONUS}/seri.</p>
     <h3>Zorluk</h3>
     <ul>
       <li><b>Değiştir</b> seçili karoyu yeniler. Her bölümde sınırlı hakkın var, sıkıştığında sığan bir karo verir.</li>
       <li>Oyun ilerledikçe boşluklara uygun karolar daha seyrek gelir. Bu kural skoruna bakmaz, her oyunda aynıdır.</li>
       <li><b>Kaya:</b> üstüne karo konmaz ama ona bakan dilimler kapanmış sayılır.</li>
     </ul>
     <h3>Görevler</h3>
     <ul>${specials}</ul>`,
    [{ label: 'Anladım', primary: true, action: () => {} }],
    { dismissible: true },
  );
}

function showHelp(): void {
  if (TRIAL) return showTrialHelp();
  localStorage.setItem('sheqil.seenHelp', '1');
  const t = theme();
  const swatches = COLORS.map(({ name }, i) => {
    const bg = t.textures ? `url(${t.textures[i]}) 0 0 / 32px` : t.colors[i].base;
    return `<span><i style="background:${bg}"></i>${name}</span>`;
  }).join('');
  const touch = matchMedia('(pointer: coarse)').matches;
  const specials = Object.values(SPECIAL_INFO)
    .map((x) => `<li><b>${x.name}:</b> ${x.desc.charAt(0).toLowerCase()}${x.desc.slice(1)}</li>`)
    .join('');
  showModal(
    `<h2>Nasıl oynanır?</h2>
     <ol class="steps">
       <li><b>Sürükle, bırak.</b> Alttaki karolardan birini tahtaya sürükle. Sığdığı yerler soluk görünür (menüden kapatılabilir). Karo bir bölgeyi kapatacaksa o bölge parlar ve kazanacağın puan yazar.</li>
       <li><b>Kenarlar eşleşsin.</b> Değen kenarların rengi aynı olmalı.</li>
       <li><b>Bölgeyi kapat.</b> Aynı renkli parçalar bölge olur. Bölgenin her kenarı başka bir karoya değince kapanır ve puan verir. Tahtanın sınırı kapatmaz.</li>
     </ol>
     <h3>Puan</h3>
     <p>Bölgedeki her <b>renk dilimi</b> 1 puan. Tamamı sarı bir karo bölgeye ${game.n} dilim katar, tek sarı dilimi olan karo 1 dilim.</p>
     <div class="chips"><span>1 dilim <b>1 puan</b></span><span>${game.bigWedges}+ dilim <b>×${BIG_MULTIPLIER}</b></span><span>Altın karo <b>×2</b></span></div>
     <ul>
       <li>Halkalar sırayla açılır: içteki %${Math.round(UNLOCK_THRESHOLD * 100)} dolunca dıştaki açılır.</li>
       <li><b>Zincir:</b> tek karoyla ikinci bölge +${MULTI_BONUS}. Art arda kapanışlar seri yapar: +${STREAK_BONUS}/seri.</li>
       <li><b>Değiştir</b> seçili karoyu atar (−${DISCARD_COST}). Hiçbir karo sığmıyorsa ücretsiz.</li>
     </ul>
     <h3>Tahta</h3>
     <ul>
       <li><b>Kaya:</b> üstüne karo konmaz ama ona bakan dilimler kapanmış sayılır, bölgeleri kapatmana yardım eder.</li>
       <li><b>×2 hücre:</b> oraya koyduğun karonun dilimleri 2 kat puan verir.</li>
       <li><b>Kilim</b> tahtasında kareler kare, üçgenler üçgen boşluklara oturur.</li>
     </ul>
     <h3>Bölümler</h3>
     <ul>
       <li>Oyun ${LEVELS.length} bölüm: ${SHAPE_ORDER.map((k) => LAYOUT_NAMES[k].toLowerCase()).join(', ')} karolarla, her şekilde 3 bölüm (küçük tahta, tam tahta, kayalar ve ×2 hücreler).</li>
       <li>Tahta dolunca bölüm biter. <b>Hedef</b> puana ulaşırsan sonraki bölüm açılır. Daha yüksek puanlar ikinci ve üçüncü yıldızı getirir.</li>
       <li>Her yıldız, haritadaki karonun bir parçasını boyar. Bölümleri yeniden oynayıp bütün mozaiği tamamlayabilirsin.</li>
     </ul>
     <h3>Görevler</h3>
     <p>Hep 3 görev var; yanındaki simge ödülüdür. Biten görev özel bir karo verir:</p>
     <ul>${specials}</ul>
     <h3>Renkler</h3>
     <div class="swatches">${swatches}</div>
     <p class="muted">Menüden görünümü (Sade ya da dokulu Ada) değiştirebilir, renk körü desenlerini açabilirsin.</p>
     <p class="muted">${
       touch
         ? 'Karoya dokunursan döner. Bıraktığında karo, sığdığı yöne kendiliğinden döner.'
         : 'Karoya tıklayınca ya da R tuşu / fare tekerleğiyle döner. Bıraktığında karo sığdığı yöne kendiliğinden döner.'
     } Baklava sadece ters dönebilir (180°).</p>`,
    [{ label: 'Anladım', primary: true, action: () => {} }],
    { dismissible: true },
  );
}

const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
let endAnim = 0;

/** The level is over (board full, or ended from the menu): its tile gets painted, then the way on. */
function levelEnd(): void {
  if (game.finished) return;
  game.finish();
  playing = false;
  closeModal();
  refresh();
  const l = level;
  const score = game.score;
  const prev = best();
  const record = score > prev;
  const wasPassed = passed(progress, l);
  if (record) {
    progress.best[l.n] = score;
    saveProgress(progress);
  }
  const stars = starsFor(l, score);
  const ok = stars > 0;
  const next = LEVELS[l.n];
  const canNext = !!next && isOpen(progress, next);
  const newShape = ok && !wasPassed && next && next.kind !== l.kind;
  const allDone = ok && !next;

  const title = allDone && !wasPassed ? 'Bütün bölümler tamam' : !ok ? 'Hedefe ulaşamadın' : stars === 3 ? 'Karo tamamlandı' : `Bölüm ${l.n} geçildi`;
  const lines: string[] = [];
  if (newShape) lines.push(`Yeni şekil açıldı: <b>${LAYOUT_NAMES[next.kind]}</b>`);
  else if (record && prev) lines.push(`<b>Yeni rekor</b>, eskisinden ${score - prev} fazla`);
  if (!ok) lines.push(`Hedefe ${l.stars[0] - score} puan kaldı.`);
  else if (stars < 3) lines.push(`Karonun tamamlanmasına ${l.stars[2] - score} puan kaldı.`);
  if (prev && !record) lines.push(`Rekorun ${prev} puan.`);
  if (allDone) lines.push(`Toplam ${totalStars(progress)}/${LEVELS.length * 3} yıldız, ${totalBest(progress)} puan.`);

  const toNext = canNext ? `<button type="button" class="big-btn${ok ? '' : ' quiet'}" id="e-next">Sonraki bölüm</button>` : '';
  const again = (cls: string) => `<button type="button" class="big-btn${cls}" id="e-again">${ICON.new}<span>Tekrar oyna</span></button>`;
  const toMap = `<button type="button" class="big-btn quiet" id="e-map">${ICON.levels}<span>Harita</span></button>`;
  const first = ok && canNext;
  endEl.innerHTML = `
    <h1>${title}</h1>
    <div class="art">${levelTileSvg(l.n, 0)}</div>
    <div class="panel">
      <div class="end-score">0</div>
      <div class="goal live"></div>
      <p class="end-lines">${lines.join('<br>')}</p>
      <p class="end-facts"><span><b>${game.regionsClosed}</b> bölge kapattın</span><span>${TRIAL ? `<b>${game.tilesCleared}</b> karo kaldırdın` : `En büyüğü <b>${game.bestRegion}</b> puan`}</span></p>
      <div class="actions">${first ? toNext : again('')}<div class="pair">${first ? again(' quiet') : toNext}${toMap}</div></div>
    </div>`;
  endEl.hidden = false;
  const on = (id: string, f: () => void) => endEl.querySelector(`#${id}`)?.addEventListener('click', () => { cancelAnimationFrame(endAnim); f(); });
  on('e-next', () => startLevel(next));
  on('e-again', () => startLevel(l));
  on('e-map', () => showMap(first ? next.n : l.n));
  (endEl.querySelector('.actions .big-btn') as HTMLElement).focus({ preventScroll: true });

  // The score counts up, the bar fills with it, and each star it passes paints its part of the tile.
  const num = endEl.querySelector('.end-score')!;
  const bar = endEl.querySelector('.goal') as HTMLElement;
  let shown = 0;
  const show = (v: number) => {
    num.textContent = String(v);
    setGoal(bar, v, l.stars);
    const st = starsFor(l, v);
    while (shown < st) {
      shown++;
      endEl.querySelectorAll(`.slice[data-star="${shown}"]`).forEach((x) => x.classList.remove('wait'));
      sfx.region(shown, 3 + shown, shown - 1);
      buzz(12);
    }
  };
  const done = () => {
    if (ok) sfx.fanfare();
    else sfx.fail();
  };
  if (REDUCED.matches || score <= 0) {
    show(score);
    done();
    return;
  }
  show(0);
  const t0 = performance.now() + 350;
  const dur = 1100 + stars * 350;
  const step = (now: number) => {
    const t = Math.max(0, Math.min(1, (now - t0) / dur));
    show(Math.round(score * (1 - Math.pow(1 - t, 2))));
    if (t < 1) endAnim = requestAnimationFrame(step);
    else done();
  };
  cancelAnimationFrame(endAnim);
  endAnim = requestAnimationFrame(step);
}

// ---- input ------------------------------------------------------------------

// Drag a tile from its slot (or the special tray) onto the board.
// A short tap on a slot selects it, or turns it if it is already selected.
function srcEl(src: Source): HTMLElement | undefined {
  return src.kind === 'slot' ? slotEls[src.i] : (specialsEl.children[src.i] as HTMLElement | undefined);
}

function startDrag(d: Drag): void {
  d.started = true;
  if (d.src.kind === 'slot') {
    selected = d.src.i;
    refreshSlots();
  }
  const from = srcEl(d.src);
  from?.classList.add('lifted');
  d.ghosts = computeGhosts(d.src);
  // the floating tile starts at the tray icon's size and grows a little as it is picked up
  const r = from?.querySelector('canvas')?.getBoundingClientRect();
  d.fromUnit = r ? iconUnit(r.width, r.height, game.layout) : 0;
  dragEl.hidden = false;
  updateDrag();
  const box = renderer.dragBox(d.fromUnit * PICKUP_GROW);
  if (d.fromUnit) {
    dragCanvas.animate([{ transform: `scale(${(d.fromUnit / box.unit).toFixed(3)})` }, { transform: 'scale(1)' }], {
      duration: 240,
      easing: 'cubic-bezier(.34,1.56,.64,1)',
    });
  }
}

function updateDrag(): void {
  if (!drag?.started) return;
  // at least a little bigger than the tray icon, or the board's tile size when that is larger
  const box = renderer.dragBox(drag.fromUnit * PICKUP_GROW);
  // on touch the tile floats above the finger so it stays visible
  const lift = drag.touch ? box.h * 0.75 : 0;
  const cx = drag.x;
  const cy = drag.y - lift;
  drag.cx = cx;
  drag.cy = cy;
  dragCanvas.style.width = `${box.w}px`;
  dragCanvas.style.height = `${box.h}px`;
  if (drag.src.kind === 'slot') drawTileIcon(dragCanvas, currentTile(), game.layout);
  else drawSpecialIcon(dragCanvas, game.specials[drag.src.i], game.layout);
  dragEl.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -50%)`;
  const t = renderer.snapTarget(drag.ghosts, cx, cy);
  if (t?.k !== drag.target?.k && t) sfx.snap();
  if (t !== drag.target) renderer.setPreview(t ? { k: t.k, ...game.preview(t.k, t.tile, !!t.gold) } : null);
  drag.target = t;
  dragEl.classList.toggle('snapped', !!t);
}

function endDrag(drop: boolean): void {
  const d = drag;
  cancelDrag();
  if (!d) return;
  if (!d.started) {
    if (!drop) return;
    if (d.src.kind === 'slot') select(d.src.i);
    else {
      const sp = game.specials[d.src.i];
      if (sp) renderer.banner(`${SPECIAL_INFO[sp.kind].name}: sürükleyip bırak`);
    }
    return;
  }
  if (!drop) return;
  if (!d.target) return explainDrop(d);
  if (d.src.kind === 'slot') place(d.src.i, d.target.k, d.target.rot);
  else useSpecial(d.src.i, d.target.k, d.target.rot);
}

/** The tile was let go over a spot where it does not fit: say why. */
function explainDrop(d: Drag): void {
  const k = renderer.cellNear(game, d.cx, d.cy);
  if (!k) return;
  const sp = d.src.kind === 'special' ? game.specials[d.src.i] : null;
  const raw = d.src.kind === 'slot' ? game.slots[d.src.i] : sp?.kind === 'gold' ? sp.tile : null;
  const why = game.whyNot(k, raw);
  if (!why || why.reason === 'filled') return;
  sfx.invalid();
  renderer.reject(k, why.bad);
  if (why.reason === 'locked') {
    const z = game.nextLockedZone();
    const inner = z ? game.zones[z.idx - 1] : null;
    renderer.banner(inner ? `Bu halka kapalı: önce ${game.unlockNeed(inner)} karo daha` : 'Bu halka henüz kapalı');
  } else if (why.reason === 'apart') renderer.banner('Karo, tahtadaki bir karoya değmeli');
  else if (why.reason === 'rock') renderer.banner('Kayanın üstüne karo konmaz');
  else if (why.reason === 'shape') renderer.banner(raw?.length === 3 ? 'Bu üçgen: üçgen bir boşluğa koy' : 'Bu kare: kare bir boşluğa koy');
  else renderer.banner('Kırmızı kenarların rengi uymuyor');
}

function cancelDrag(): void {
  drag = null;
  renderer.setPreview(null);
  dragEl.hidden = true;
  document.querySelectorAll('.lifted, .pressed').forEach((el) => el.classList.remove('lifted', 'pressed'));
}

function beginPress(e: PointerEvent, el: HTMLElement, src: Source): void {
  if (busy() || game.finished || drag || e.button > 0) return;
  e.preventDefault();
  el.setPointerCapture(e.pointerId);
  drag = { src, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', started: false, ghosts: [], target: null, fromUnit: 0, cx: e.clientX, cy: e.clientY };
  el.classList.add('pressed');
}

slotEls.forEach((el, i) => el.addEventListener('pointerdown', (e) => beginPress(e, el, { kind: 'slot', i })));
window.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (!drag.started && Math.hypot(drag.x - drag.x0, drag.y - drag.y0) > 6) startDrag(drag);
  else updateDrag();
});
window.addEventListener('pointerup', (e) => {
  if (drag && e.pointerId === drag.pointerId) endDrag(true);
});
window.addEventListener('pointercancel', (e) => {
  if (drag && e.pointerId === drag.pointerId) endDrag(false);
});
// No long-press menus, text selection or image lookup inside the game.
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('selectstart', (e) => e.preventDefault());
// No zooming the page: double-tap and pinch (iOS sends its own gesture events for pinch).
document.addEventListener('dblclick', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());
window.addEventListener(
  'wheel',
  (e) => {
    if (busy() || (!drag?.started && e.target !== canvas)) return;
    e.preventDefault();
    rotate(e.deltaY > 0 ? 1 : -1);
  },
  { passive: false },
);

$('#btn-discard').addEventListener('click', discard);

/** Level picked on the map. */
let mapPick = 1;
/** Wide screens name the shapes beside the mosaic. */
const wide = matchMedia('(min-aspect-ratio: 1/1)');

/**
 * The map (home screen): the 15 levels as one mosaic, and a panel for the picked level. Tapping a level picks it,
 * tapping it again plays it. Opened from the menu during a level, it can also go back to the board.
 */
function showMap(pick = nextLevel(progress).n): void {
  cancelDrag();
  progress = loadProgress();
  mapPick = pick;
  const back = playing ? `<button type="button" class="icon-btn" id="map-back" aria-label="Oyuna dön" title="Oyuna dön">${ICON.close}</button>` : '';
  mapEl.innerHTML = `
    <header>
      <img src="${import.meta.env.BASE_URL}favicon.svg" alt="" draggable="false">
      <h1>Sheqil${TRIAL ? '<small>deneme</small>' : ''}</h1>
      <span class="stars-total">${starIcon()}<span>${totalStars(progress)}/${LEVELS.length * 3}</span></span>
      <button type="button" class="icon-btn" id="map-menu" aria-label="Menü" title="Menü">${ICON.menu}</button>${back}
    </header>
    <div class="art"></div>
    <div class="panel">
      <div class="pick"><h2></h2><p></p></div>
      <div class="goal"></div>
      <p class="note" aria-live="polite"></p>
      <button type="button" class="big-btn" id="map-play"></button>
    </div>`;
  mapEl.hidden = false;
  endEl.hidden = true;
  mapEl.querySelector('#map-menu')!.addEventListener('click', showMenu);
  mapEl.querySelector('#map-back')?.addEventListener('click', closeMap);
  mapEl.querySelector('#map-play')!.addEventListener('click', playPick);
  drawMap();
}

function closeMap(): void {
  mapEl.hidden = true;
  usePalette(kind);
}

function playPick(): void {
  if (playing && mapPick === level.n) closeMap();
  else startLevel(LEVELS[mapPick - 1]);
}

function drawMap(): void {
  const l = LEVELS[mapPick - 1];
  usePalette(l.kind);
  const art = mapEl.querySelector('.art')!;
  art.innerHTML = mosaicSvg(
    { stars: LEVELS.map((x) => starsFor(x, progress.best[x.n] ?? 0)), open: LEVELS.map((x) => isOpen(progress, x)), selected: mapPick },
    wide.matches && innerHeight > 520,
  );
  art.querySelectorAll<SVGGElement>('.mz').forEach((g) => {
    const n = Number(g.dataset.n);
    const hit = () => {
      if (!isOpen(progress, LEVELS[n - 1])) {
        sfx.invalid();
        mapNote(`Bölüm ${n} kilitli. Önce ${n - 1}. bölümü geç.`);
        g.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(0)' }], { duration: 200 });
      } else if (n === mapPick) playPick();
      else {
        mapPick = n;
        sfx.select();
        drawMap();
      }
    };
    g.addEventListener('click', hit);
    g.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      hit();
      (mapEl.querySelector(`.mz[data-n="${mapPick}"]`) as SVGGElement | null)?.focus();
    });
  });
  const b = progress.best[l.n] ?? 0;
  const cur = playing && l.n === level.n;
  mapEl.querySelector('.pick h2')!.textContent = `Bölüm ${l.n}`;
  mapEl.querySelector('.pick p')!.innerHTML = `${LAYOUT_NAMES[l.kind]}, ${STEP_NAMES[l.step - 1].toLocaleLowerCase('tr')}${b ? `<br>En iyi ${b} puan` : ''}`;
  setGoal(mapEl.querySelector('.goal')!, b, l.stars);
  mapNote(playing && !cur ? 'Yarım kalan oyunun silinir.' : '');
  mapEl.querySelector('#map-play')!.textContent = cur ? 'Devam et' : 'Oyna';
}

function mapNote(text: string): void {
  mapEl.querySelector('.note')!.textContent = text;
}
wide.addEventListener('change', () => {
  if (!mapEl.hidden) drawMap();
});

function askEnd(): void {
  if (game.finished) return levelEnd();
  const ok = game.score >= level.stars[0];
  showModal(
    `<h2>Bölümü bitir?</h2><p>${game.score}/${level.stars[0]} puan. ${ok ? 'Hedefe ulaştın: bölüm geçilmiş sayılır.' : 'Hedefe henüz ulaşmadın: bölüm geçilmez.'}</p>`,
    [
      { label: 'Vazgeç', action: () => {} },
      { label: 'Bitir', primary: true, action: levelEnd },
    ],
    { dismissible: true },
  );
}

const SPEAKER = '<path d="M4 9v6h4l5 4V5L8 9z"/>';
const svg = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICON = {
  menu: svg('<path d="M4 6h16M4 12h16M4 18h10"/>'),
  help: svg('<path d="M9.2 9a3 3 0 1 1 4.3 2.7c-.9.5-1.5 1.1-1.5 2.1v.7"/><circle cx="12" cy="18" r="1.1" fill="currentColor" stroke="none"/>'),
  sound: svg(`${SPEAKER}<path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>`),
  hint: svg('<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/>'),
  eye: svg('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
  new: svg('<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v5h-5"/>'),
  end: svg('<path d="M6 21V4"/><path d="M6 4h11l-2.5 4L17 12H6"/>'),
  chevron: svg('<path d="m9 6 6 6-6 6"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  levels: svg('<path d="M12 3 7.5 11h9ZM4 14h7v7H4ZM17 13.5l4 3.7-4 3.8-4-3.8Z"/>'),
  check: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
};

/** What is being played, for the menu header. */
function modeLine(): string {
  return `Bölüm ${level.n}: ${LAYOUT_NAMES[kind]}, ${STEP_NAMES[level.step - 1].toLocaleLowerCase('tr')}${best() ? `. Rekorun ${best()}` : ''}`;
}

/** A sample tile with all four terrains, for the theme previews and the menu header. */
const THEME_SAMPLE: Tile = [0, 0, 1, 2, 2, 3];

/** The menu: game summary, look (theme), settings and actions. A centred card on desktop, a bottom sheet on phones. */
function showMenu(): void {
  const inGame = playing && mapEl.hidden;
  const themes = THEMES.map(
    (t) => `<button type="button" class="m-theme${t === theme() ? ' on' : ''}" data-theme="${t.id}" aria-pressed="${t === theme()}">
      <canvas></canvas><span class="m-theme-text"><b>${t.name}</b><em>${t.desc}</em></span><i class="m-tick">${ICON.check}</i></button>`,
  ).join('');
  const sw = (id: string, icon: string, label: string, on: boolean) =>
    `<button type="button" class="m-row" id="${id}" role="switch" aria-checked="${on}">
      <i class="m-ico">${icon}</i><span>${label}</span><span class="m-switch"></span></button>`;
  const act = (id: string, icon: string, label: string) =>
    `<button type="button" class="m-row" id="${id}"><i class="m-ico">${icon}</i><span>${label}</span><i class="m-chev">${ICON.chevron}</i></button>`;
  showModal(
    `<header class="m-head">
       <div class="m-title"><h2>Menü</h2>${inGame ? `<p>${modeLine()}</p>` : ''}</div>
       <button type="button" class="icon-btn m-close" aria-label="Kapat">${ICON.close}</button>
     </header>
     ${inGame ? `<div class="m-game">${act('m-levels', ICON.levels, 'Harita')}${act('m-new', ICON.new, 'Yeniden başla')}${act('m-end', ICON.end, 'Bölümü bitir')}</div>` : ''}
     <h3>Görünüm</h3>
     <div class="m-themes">${themes}</div>
     <h3>Ayarlar</h3>
     <div class="m-group">
       ${sw('m-sound', ICON.sound, 'Ses', !sfx.isMuted())}
       ${sw('m-hints', ICON.hint, 'Uygun yerleri göster', hintsOn)}
       ${sw('m-patterns', ICON.eye, 'Renk körü desenleri', renderer.patternsOn)}
       ${act('m-help', ICON.help, 'Nasıl oynanır')}
     </div>
     <p class="m-foot">Ada teması dokuları: <b>Tiny Swords</b> · Pixel Frog</p>`,
    [],
    { cls: 'menu', dismissible: true },
  );
  const body = modalBody;
  const drawPreviews = () => {
    body.querySelectorAll<HTMLButtonElement>('.m-theme').forEach((b) => {
      const t = THEMES.find((x) => x.id === b.dataset.theme)!;
      drawTileIcon(b.querySelector('canvas')!, THEME_SAMPLE, getLayout('hex'), b.querySelector('canvas')!.getBoundingClientRect().width || 56, t);
    });
  };
  drawPreviews();
  requestAnimationFrame(drawPreviews);
  menuRedraw = drawPreviews;

  body.querySelector('.m-close')!.addEventListener('click', closeModal);
  body.querySelectorAll<HTMLButtonElement>('.m-theme').forEach((b) =>
    b.addEventListener('click', () => {
      setTheme(b.dataset.theme as ThemeId);
      body.querySelectorAll<HTMLButtonElement>('.m-theme').forEach((x) => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      });
      sfx.select();
    }),
  );
  const toggle = (id: string, flip: () => boolean) => {
    const el = body.querySelector<HTMLButtonElement>(`#${id}`)!;
    el.addEventListener('click', () => el.setAttribute('aria-checked', String(flip())));
  };
  toggle('m-sound', () => {
    sfx.toggle();
    return !sfx.isMuted();
  });
  toggle('m-hints', () => {
    hintsOn = !hintsOn;
    localStorage.setItem('sheqil.hints', hintsOn ? '1' : '0');
    return hintsOn;
  });
  toggle('m-patterns', () => {
    renderer.patternsOn = !renderer.patternsOn;
    localStorage.setItem('sheqil.patterns', renderer.patternsOn ? '1' : '0');
    return renderer.patternsOn;
  });
  const then = (id: string, f: () => void) =>
    body.querySelector(`#${id}`)?.addEventListener('click', () => {
      closeModal();
      f();
    });
  then('m-help', () => showHelp());
  then('m-levels', () => showMap(level.n));
  then('m-new', () => startLevel(level));
  then('m-end', askEnd);
}

/** Redraws the open menu's previews (textures load asynchronously). */
let menuRedraw: (() => void) | null = null;
onThemeChange(() => {
  refreshSlots();
  refreshSpecials();
  refreshQuests();
  if (!modal.hidden) menuRedraw?.();
  if (!mapEl.hidden) drawMap();
});

$('#btn-menu').addEventListener('click', showMenu);

window.addEventListener('keydown', (e) => {
  if (!modal.hidden) {
    if (e.key === 'Escape' && modalDismissible) closeModal();
    return;
  }
  if (!mapEl.hidden) {
    if (e.key === 'Escape' && playing) closeMap();
    return;
  }
  if (!endEl.hidden) return;
  if (e.key >= '1' && e.key <= '3') select(Number(e.key) - 1);
  else if (e.key === 'm' || e.key === 'M') showMenu();
  else if (e.key === 'r' || e.key === 'R' || e.key === ' ' || e.key === 'e' || e.key === 'E') rotate(1);
  else if (e.key === 'q' || e.key === 'Q') rotate(-1);
  else if (e.key === 'Escape') cancelDrag();
  else return;
  e.preventDefault();
});

/** Tell the camera which parts of the board area are covered by the HUD and the missions panel. */
function updateInsets(): void {
  const st = canvas.getBoundingClientRect();
  const side = document.querySelector('.side')!.getBoundingClientRect();
  const portrait = st.height > st.width;
  // the status line needs its strip only while it says something
  const bottom = statusEl.textContent ? 34 : 12;
  renderer.insets = portrait
    ? { top: side.bottom - st.top + 10, right: 0, bottom, left: 0 }
    : { top: 12, right: 12, bottom, left: side.right - st.left + 12 };
  renderer.frameShape(game);
}

// The board re-lays itself out every frame if needed; slot icons and insets follow size changes here.
const relayout = () => {
  refreshSlots();
  refreshSpecials();
  updateInsets();
};
window.addEventListener('resize', relayout);
window.visualViewport?.addEventListener('resize', relayout);
new ResizeObserver(relayout).observe(document.querySelector('.tray')!);
new ResizeObserver(relayout).observe(document.querySelector('.side')!);

// ---- go -----------------------------------------------------------------------

// Keys of the free game, the daily board and runs (removed in v0.13).
for (const k of Object.keys(localStorage)) {
  if (/^sheqil\.(best\d?\.|daily\.|run\.|grid$)/.test(k)) localStorage.removeItem(k);
}
// Old links carried ?seed= and ?grid= for free games; levels have neither.
if (location.search) history.replaceState(null, '', location.pathname);
// The next level waits behind the map, which opens at every launch (with the rules on top on a first visit).
level = nextLevel(progress);
startGame(randomSeed(), level.kind, level.opts);
showMap();
if (!localStorage.getItem(saveKey('seenHelp'))) showHelp();
// the canvas can only write in the game's typeface once it is loaded
void document.fonts?.load("700 20px Gabarito", 'Bölüm ğış');

function frame(): void {
  const held = !!drag?.started;
  const target = drag?.target ?? null;
  const ghosts = !held ? [] : hintsOn ? drag!.ghosts : target ? [target] : [];
  renderer.draw(game, ghosts, target?.k ?? null, held);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// For automated tests and the console.
(window as unknown as { sheqil: unknown }).sheqil = { get game() { return game; }, level: (n: number, seed?: string) => startLevel(LEVELS[n - 1], seed), place: (slot: number, k: string, rot: number) => place(slot, k, rot), special: (i: number, k: string, rot: number) => useSpecial(i, k, rot), screen: (k: string) => { const b = canvas.getBoundingClientRect(); const p = renderer.center(k); return { x: b.left + p.x, y: b.top + p.y, size: renderer.size }; } };
