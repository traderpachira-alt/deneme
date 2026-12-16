import { sfx } from './audio';
import { BIG_MULTIPLIER, CONTINUE_VALUE, DISCARD_COST, Game, MULTI_BONUS, STREAK_BONUS, UNLOCK_THRESHOLD, type PlaceResult } from './game';
import { SPECIAL_INFO } from './quests';
import { getLayout, GRID_KINDS, LAYOUT_NAMES, type GridKind } from './grid';
import { drawSpecialIcon, drawTileIcon, iconUnit, Renderer, type Ghost } from './render';
import { randomSeed } from './rng';
import { COLORS, rotateTile, type Tile } from './tiles';
import { setTheme, theme, THEMES, onThemeChange, type ThemeId } from './theme';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

const canvas = $<HTMLCanvasElement>('#board');
const scoreEl = $('#score');
const bestEl = $('#best');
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
const isKind = (v: string | null): v is GridKind => GRID_KINDS.includes(v as GridKind);
/** Board layout of the current game; new games keep the last one chosen. */
let kind: GridKind = 'hex';
/** Best scores are kept per layout. v0.10 scores each colour slice, so records start afresh under new keys. */
const bestKeyFor = (k: GridKind) => `sheqil.best2.${k}`;
const bestKey = () => bestKeyFor(kind);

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
let busy = false; // a modal is open

const fmt = (v: number) => (v === CONTINUE_VALUE ? '½' : String(v));

function best(): number {
  return Number(localStorage.getItem(bestKey()) ?? 0);
}

function newGame(seed = randomSeed(), grid: GridKind = kind): void {
  kind = grid;
  localStorage.setItem('sheqil.grid', kind);
  game = new Game(seed, kind);
  const url = new URL(location.href);
  url.searchParams.set('seed', seed);
  if (kind === 'hex') url.searchParams.delete('grid');
  else url.searchParams.set('grid', kind);
  history.replaceState(null, '', url);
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
      const pct = Math.round((q.progress / q.target) * 100);
      const count = q.target > 1 ? `<em>${q.progress}/${q.target}</em>` : '';
      return `<div class="quest${fresh.has(q.id) ? ' fresh' : ''}">
        <div class="q-text">${q.text}${count}</div>
        <div class="q-bar"><i style="width:${pct}%"></i></div>
        <div class="q-reward">Ödül: ${SPECIAL_INFO[q.reward].name}</div>
      </div>`;
    })
    .join('');
}

function refreshSlots(): void {
  slotEls.forEach((el, i) => {
    el.classList.toggle('selected', i === selected);
    el.classList.toggle('nofit', !slotFits[i]);
    const t = game.slots[i];
    drawTileIcon(el.querySelector('canvas')!, t ? rotateTile(t, rotations[i]) : null, game.layout);
  });
}

function refreshHud(): void {
  if (shownScore !== game.score) {
    scoreEl.classList.remove('pop');
    void scoreEl.offsetWidth;
    scoreEl.classList.add('pop');
  }
  shownScore = game.score;
  scoreEl.textContent = String(game.score);
  streakEl.hidden = game.streak < 2;
  streakEl.textContent = `Seri ${game.streak}`;
  bestEl.textContent = String(Math.max(best(), 0));

  const stuck = !game.finished && !game.isBoardFull() && !slotFits.some(Boolean);
  const cost = stuck ? 0 : DISCARD_COST;
  discardCostEl.textContent = cost ? `−${cost}` : 'ücretsiz';
  statusEl.classList.toggle('warn', stuck);
  if (game.finished) statusEl.textContent = 'Oyun bitti.';
  else if (game.isBoardFull()) statusEl.textContent = 'Tahta doldu!';
  else if (stuck) statusEl.textContent = 'Hiçbir karo sığmıyor: "Değiştir" şimdi ücretsiz ve sığan bir karo getirir.';
  else {
    const locked = game.nextLockedZone();
    if (locked) {
      const inner = game.zones[locked.idx - 1];
      const need = game.unlockNeed(inner);
      statusEl.textContent = `${locked.name} (×${fmt(locked.value)}) için ${inner.name.toLowerCase()} bölgesine ${need} karo daha`;
    } else statusEl.textContent = 'Bütün halkalar açık: tahtayı doldur!';
  }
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
    const n = game.n;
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
    sfx.rotate();
    refresh();
  }
}

function rotate(dir: number): void {
  // only turns that map the shape onto itself (a rhombus only turns 180°)
  const turns = game.layout.rotations;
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

/** Feedback after a tile landed: effects, chain bonus, missions, unlocks. */
function afterMove(res: PlaceResult, k: string): void {
  renderer.tilePlaced(k);
  sfx.place();
  res.regions.forEach((reg, i) => {
    renderer.regionClosed(game, reg, i);
    sfx.region(reg.color, reg.cells.length, i);
  });
  if (res.bonus > 0) {
    const parts = [];
    if (res.regions.length > 1) parts.push(`${res.regions.length} bölge birden`);
    if (res.streak > 1) parts.push(`seri ${res.streak}`);
    renderer.chainPopup(k, `+${res.bonus}`, parts.join(' · '), res.regions.length * 140 + 150);
  }
  let delay = 250;
  for (const d of res.questsDone) {
    setTimeout(() => {
      renderer.banner(d.reward ? `Görev tamam: ${SPECIAL_INFO[d.reward].name} kazandın` : `Görev tamam: +${d.points}`);
      sfx.unlock();
    }, delay);
    delay += 1200;
  }
  if (res.unlockedZone !== null) {
    const z = game.zones[res.unlockedZone];
    setTimeout(() => {
      renderer.banner(`${z.name} açıldı: ×${fmt(z.value)}`);
      sfx.unlock();
    }, delay);
  }
  if (game.score > best()) localStorage.setItem(bestKey(), String(game.score));
  renderer.frameShape(game);
  refresh();
  if (res.boardFull) setTimeout(boardFull, 1100);
}

function discard(): void {
  if (busy || game.finished) return;
  const cost = game.discard(selected);
  if (cost === null) return;
  rotations[selected] = 0;
  sfx.rotate();
  refresh();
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
  busy = true;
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
  busy = false;
}
modal.addEventListener('pointerdown', (e) => {
  if (e.target === modal && modalDismissible) closeModal();
});

function showHelp(then?: () => void): void {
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
       <li><b>Sürükle, bırak.</b> Alttaki karolardan birini tahtaya sürükle. Sığdığı yerler soluk görünür.</li>
       <li><b>Kenarlar eşleşsin.</b> Değen kenarların rengi aynı olmalı.</li>
       <li><b>Bölgeyi kapat.</b> Aynı renkli parçalar bölge olur. Bölgenin her kenarı başka bir karoya değince kapanır ve puan verir. Tahtanın sınırı kapatmaz.</li>
     </ol>
     <h3>Puan</h3>
     <p>Bölgedeki her <b>renk dilimi</b> ayrı puan verir. Tamamı sarı bir karo, bölgeye ${game.n} dilim katar; tek sarı dilimi olan karo 1 dilim. Her dilimin değeri bulunduğu halkaya bağlı:</p>
     <div class="chips"><span>Merkez <b>×3</b></span><span>Orta <b>×2</b></span><span>Dış <b>×1</b></span><span>${game.bigWedges}+ dilim <b>×${BIG_MULTIPLIER}</b></span></div>
     <ul>
       <li>Halkalar sırayla açılır: içteki %${Math.round(UNLOCK_THRESHOLD * 100)} dolunca dıştaki açılır.</li>
       <li><b>Zincir:</b> tek karoyla ikinci bölge +${MULTI_BONUS}. Art arda kapanışlar seri yapar: +${STREAK_BONUS}/seri.</li>
       <li>Tahta dolunca <b>devam</b> edebilirsin: yeni dış halka ×½ değerinde.</li>
       <li><b>Değiştir</b> seçili karoyu atar (−${DISCARD_COST}). Hiçbir karo sığmıyorsa ücretsiz.</li>
     </ul>
     <h3>Görevler</h3>
     <p>Üstte hep 3 görev var. Biten görev özel bir karo verir:</p>
     <ul>${specials}</ul>
     <h3>Renkler</h3>
     <div class="swatches">${swatches}</div>
     <p class="muted">Menüden görünümü (Sade ya da dokulu Ada) değiştirebilir, renk körü desenlerini açabilirsin.</p>
     <p class="muted">${
       touch
         ? 'Karoya dokunursan döner. Bıraktığında karo, sığdığı yöne kendiliğinden döner.'
         : 'Karoya tıklayınca ya da R tuşu / fare tekerleğiyle döner. Bıraktığında karo sığdığı yöne kendiliğinden döner.'
     } Oyun açılırken dört şekilden birini seçersin: altıgen, kare, üçgen, baklava. Baklava sadece ters dönebilir (180°).</p>`,
    [{ label: 'Oyna', primary: true, action: () => then?.() }],
    { dismissible: !then },
  );
}

function boardFull(): void {
  sfx.fanfare();
  showModal(
    `<h2>Tahta doldu!</h2>
     <div class="big">${game.score}</div>
     <p>${game.regionsClosed} bölge kapandı, en büyüğü ${game.bestRegion} puan.
     ${openCount() ? `<b>${openCount()} bölge</b> sınıra değdiği için açık kaldı.` : ''}</p>
     <p class="muted">Devam edersen bu düzen kalır ve etrafına yeni bir halka eklenir. Sınırdaki açık bölgeleri orada kapatabilirsin. Yeni halkadaki karolar ×½ değerinde.</p>`,
    [
      { label: 'Bitir', action: finish, primary: !game.canContinue() },
      ...(game.canContinue() ? [{
        label: 'Devam et (×½ halka)',
        primary: true,
        action: () => {
          const z = game.continueGame();
          renderer.resize(game);
          renderer.banner(`${z.name} açıldı: ×${fmt(z.value)}`);
          sfx.unlock();
          refresh();
        },
      }] : []),
    ],
  );
}

function openCount(): number {
  return game.openRegions().length;
}

function finish(): void {
  game.finish();
  const prevBest = best();
  const record = game.score > prevBest || (game.score === prevBest && game.score > 0);
  if (game.score > prevBest) localStorage.setItem(bestKey(), String(game.score));
  refresh();
  showModal(
    `<h2>${record ? 'Yeni rekor!' : 'Oyun bitti'}</h2>
     <div class="big">${game.score}</div>
     <p>${game.turn} karo yerleştirdin, ${game.regionsClosed} bölge kapattın, ${openCount()} bölge açık kaldı. En büyük bölge: ${game.bestRegion} puan.
     ${game.continued ? `Devam: ${game.continued} kez.` : ''}</p>
     <p class="muted">Tohum: <b>${game.seed}</b>. Aynı tohum aynı karo sırasını verir (adres çubuğundaki ?seed=).</p>`,
    [
      { label: 'Aynı tohumla tekrar', action: () => newGame(game.seed) },
      { label: 'Yeni oyun', primary: true, action: () => newGame() },
    ],
  );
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
  if (t?.k !== drag.target?.k && t) sfx.rotate();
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
  else renderer.banner('Kırmızı kenarların rengi uymuyor');
}

function cancelDrag(): void {
  drag = null;
  dragEl.hidden = true;
  document.querySelectorAll('.lifted, .pressed').forEach((el) => el.classList.remove('lifted', 'pressed'));
}

function beginPress(e: PointerEvent, el: HTMLElement, src: Source): void {
  if (busy || game.finished || drag || e.button > 0) return;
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
    if (busy || (!drag?.started && e.target !== canvas)) return;
    e.preventDefault();
    rotate(e.deltaY > 0 ? 1 : -1);
  },
  { passive: false },
);

$('#btn-discard').addEventListener('click', discard);
$('#btn-help').addEventListener('click', () => showHelp());
/** A sample tile per layout, so the picker shows each shape in the game's colours. */
const PICK_ICON = 64;
const SAMPLE: Record<GridKind, Tile> = {
  hex: [0, 0, 1, 2, 2, 3],
  square: [0, 1, 2, 3],
  tri: [0, 2, 1],
  rhomb: [3, 2, 0, 1],
};

/** "6 kenar", plus how the tile can turn when it cannot turn freely. */
function turnText(k: GridKind): string {
  const l = getLayout(k);
  const r = l.rotations.length;
  return `${l.edges} kenar${r === 1 ? ' · dönmez' : r < l.edges ? ` · ${r} yön` : ''}`;
}

/**
 * Pick a board layout. At launch a tap on a shape starts right away; from the menu it asks to confirm,
 * because the running game is lost.
 */
function chooseLayout(launch: boolean): void {
  let pick = kind;
  const cards = GRID_KINDS.map(
    (k) => `<button type="button" class="layout-pick${k === kind ? ' on' : ''}" data-kind="${k}">
      <canvas></canvas><span>${LAYOUT_NAMES[k]}</span><em>${turnText(k)}</em><em>rekor ${Number(localStorage.getItem(bestKeyFor(k)) ?? 0)}</em></button>`,
  ).join('');
  showModal(
    launch
      ? `<h2>Hangi şekille oynamak istersin?</h2>
         <div class="layouts">${cards}</div>
         <p class="muted">Sonra menüdeki "Yeni oyun"dan değiştirebilirsin. Her şeklin rekoru ayrı tutulur.</p>`
      : `<h2>Yeni oyun</h2>
         <p class="muted">Tahta düzenini seç. Her düzenin rekoru ayrı tutulur.</p>
         <div class="layouts">${cards}</div>
         <p class="muted">Şu anki oyun kaybolacak.</p>`,
    launch
      ? []
      : [
          { label: 'Vazgeç', action: () => {} },
          { label: 'Başla', primary: true, action: () => newGame(undefined, pick) },
        ],
    { cls: 'picker', dismissible: !launch },
  );
  modalBody.querySelectorAll<HTMLButtonElement>('.layout-pick').forEach((b) => {
    const k = b.dataset.kind as GridKind;
    const cv = b.querySelector('canvas')!;
    const draw = () => drawTileIcon(cv, SAMPLE[k], getLayout(k), PICK_ICON);
    draw();
    requestAnimationFrame(draw); // once more after the card has been laid out
    b.addEventListener('click', () => {
      pick = k;
      modalBody.querySelectorAll('.layout-pick').forEach((x) => x.classList.toggle('on', x === b));
      if (launch) {
        closeModal();
        // a shared link's seed is kept; the layout is the one just picked
        if (pick !== kind) newGame(game.seed, pick);
      }
    });
  });
}

function askEnd(): void {
  if (game.finished) return finish();
  showModal(
    '<h2>Oyunu bitir?</h2><p>Şu anki skorun kaydedilir.</p>',
    [
      { label: 'Vazgeç', action: () => {} },
      { label: 'Bitir', primary: true, action: finish },
    ],
    { dismissible: true },
  );
}

const SPEAKER = '<path d="M4 9v6h4l5 4V5L8 9z"/>';
const svg = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICON = {
  help: $('#btn-help').innerHTML,
  sound: svg(`${SPEAKER}<path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>`),
  eye: svg('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
  new: svg('<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v5h-5"/>'),
  end: svg('<path d="M6 21V4"/><path d="M6 4h11l-2.5 4L17 12H6"/>'),
  chevron: svg('<path d="m9 6 6 6-6 6"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  check: svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
};

/** A sample tile with all four terrains, for the theme previews and the menu header. */
const THEME_SAMPLE: Tile = [0, 0, 1, 2, 2, 3];

/** The menu: game summary, look (theme), settings and actions. A centred card on desktop, a bottom sheet on phones. */
function showMenu(): void {
  const placed = [...game.cells.values()].filter((c) => c.tile).length;
  const themes = THEMES.map(
    (t) => `<button type="button" class="m-theme${t === theme() ? ' on' : ''}" data-theme="${t.id}" aria-pressed="${t === theme()}">
      <canvas></canvas><span class="m-theme-text"><b>${t.name}</b><em>${t.desc}</em></span><i class="m-tick">${ICON.check}</i></button>`,
  ).join('');
  const sw = (id: string, icon: string, label: string, on: boolean, tint: string) =>
    `<button type="button" class="m-row" id="${id}" role="switch" aria-checked="${on}">
      <i class="m-ico" style="--tint:${tint}">${icon}</i><span>${label}</span><span class="m-switch"></span></button>`;
  const act = (id: string, icon: string, label: string, tint: string, cls = '') =>
    `<button type="button" class="m-row${cls}" id="${id}"><i class="m-ico" style="--tint:${tint}">${icon}</i><span>${label}</span><i class="m-chev">${ICON.chevron}</i></button>`;
  showModal(
    `<header class="m-head">
       <canvas class="m-logo"></canvas>
       <div class="m-title"><h2>Sheqil</h2><p>${LAYOUT_NAMES[kind]} tahta</p></div>
       <button type="button" class="m-close" aria-label="Kapat">${ICON.close}</button>
     </header>
     <div class="m-stats">
       <div><b>${game.score}</b><span>Skor</span></div>
       <div><b>${best()}</b><span>Rekor</span></div>
       <div><b>${placed}</b><span>Karo</span></div>
     </div>
     <h3>Görünüm</h3>
     <div class="m-themes">${themes}</div>
     <h3>Ayarlar</h3>
     <div class="m-group">
       ${sw('m-sound', ICON.sound, 'Ses', !sfx.isMuted(), '#3d8bd4')}
       ${sw('m-patterns', ICON.eye, 'Renk körü desenleri', renderer.patternsOn, '#8a63c9')}
     </div>
     <h3>Oyun</h3>
     <div class="m-group">
       ${act('m-help', ICON.help, 'Nasıl oynanır', '#2f9b77')}
       ${act('m-new', ICON.new, 'Yeni oyun', '#d08a1c')}
       ${act('m-end', ICON.end, 'Oyunu bitir', '#c8503a', ' danger')}
     </div>
     <p class="m-foot">Ada teması dokuları: <b>Tiny Swords</b> · Pixel Frog</p>`,
    [],
    { cls: 'menu', dismissible: true },
  );
  const body = modalBody;
  const logo = body.querySelector<HTMLCanvasElement>('.m-logo')!;
  const drawPreviews = () => {
    drawTileIcon(logo, THEME_SAMPLE, getLayout('hex'), 44);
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
      sfx.rotate();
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
  toggle('m-patterns', () => {
    renderer.patternsOn = !renderer.patternsOn;
    localStorage.setItem('sheqil.patterns', renderer.patternsOn ? '1' : '0');
    return renderer.patternsOn;
  });
  const then = (id: string, f: () => void) =>
    body.querySelector(`#${id}`)!.addEventListener('click', () => {
      closeModal();
      f();
    });
  then('m-help', () => showHelp());
  then('m-new', () => chooseLayout(false));
  then('m-end', askEnd);
}

/** Redraws the open menu's previews (textures load asynchronously). */
let menuRedraw: (() => void) | null = null;
onThemeChange(() => {
  refreshSlots();
  refreshSpecials();
  if (!modal.hidden) menuRedraw?.();
});

$('#btn-menu').addEventListener('click', showMenu);

window.addEventListener('keydown', (e) => {
  if (busy) {
    if (e.key === 'Escape' && modalDismissible) closeModal();
    else if (e.key === 'Escape' || e.key === 'Enter') (modalButtons.querySelector('.primary') as HTMLButtonElement | null)?.click();
    return;
  }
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
  const q = questsEl.getBoundingClientRect();
  const h = document.querySelector('.hud')!.getBoundingClientRect();
  const portrait = st.height > st.width;
  renderer.insets = portrait
    ? { top: Math.max(q.bottom, h.bottom) - st.top + 8, right: 0, bottom: 44, left: 0 }
    : { top: 0, right: st.right - q.left + 8, bottom: 28, left: h.right - st.left + 8 };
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
new ResizeObserver(relayout).observe(questsEl);

// ---- go -----------------------------------------------------------------------

const params = new URLSearchParams(location.search);
const urlGrid = params.get('grid');
const savedGrid = localStorage.getItem('sheqil.grid');
newGame(params.get('seed') || undefined, isKind(urlGrid) ? urlGrid : isKind(savedGrid) ? savedGrid : 'hex');
// Every launch asks for the shape (a link's ?grid= is preselected). First visit: the rules first.
const askShape = () => chooseLayout(true);
if (!localStorage.getItem('sheqil.seenHelp')) showHelp(askShape);
else askShape();

function frame(): void {
  renderer.draw(game, drag?.started ? drag.ghosts : [], drag?.target?.k ?? null);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// For automated tests and the console.
(window as unknown as { sheqil: unknown }).sheqil = { get game() { return game; }, newGame: (seed?: string, grid?: GridKind) => newGame(seed, grid), place: (slot: number, k: string, rot: number) => place(slot, k, rot), special: (i: number, k: string, rot: number) => useSpecial(i, k, rot), screen: (k: string) => { const b = canvas.getBoundingClientRect(); const p = renderer.center(k); return { x: b.left + p.x, y: b.top + p.y, size: renderer.size }; } };
