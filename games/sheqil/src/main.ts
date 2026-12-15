import { sfx } from './audio';
import { BIG_MULTIPLIER, BIG_REGION, CONTINUE_VALUE, DISCARD_COST, Game, MULTI_BONUS, STREAK_BONUS, UNLOCK_THRESHOLD, type PlaceResult } from './game';
import { SPECIAL_INFO } from './quests';
import { getLayout, LAYOUT_NAMES, type GridKind } from './grid';
import { drawSpecialIcon, drawTileIcon, Renderer, type Ghost } from './render';
import { randomSeed } from './rng';
import { COLORS, rotateTile, type Tile } from './tiles';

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
const GRID_KINDS: GridKind[] = ['hex', 'square', 'tri'];
const isKind = (v: string | null): v is GridKind => GRID_KINDS.includes(v as GridKind);
/** Board layout of the current game; new games keep the last one chosen. */
let kind: GridKind = 'hex';
/** Best scores are kept per layout (the hexagon keeps its original key). */
const bestKey = () => (kind === 'hex' ? 'sheqil.best' : `sheqil.best.${kind}`);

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
}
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
  game.specials.forEach((sp, i) => {
    const b = document.createElement('button');
    b.className = 'special';
    b.title = `${SPECIAL_INFO[sp.kind].name}: ${SPECIAL_INFO[sp.kind].desc}`;
    b.innerHTML = `<canvas></canvas><span>${SPECIAL_INFO[sp.kind].name}</span>`;
    b.addEventListener('pointerdown', (e) => beginPress(e, b, { kind: 'special', i }));
    specialsEl.append(b);
    drawSpecialIcon(b.querySelector('canvas')!, sp, game.layout);
  });
  specialsEl.hidden = !game.specials.length;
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
    if (sp.kind === 'eraser') {
      return [...game.cells.values()]
        .filter((c) => game.canErase(c.k))
        .map((c) => ({ k: c.k, rot: 0, tile: c.tile!, erase: true }));
    }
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
  rotations[selected] = (rotations[selected] + dir + game.n) % game.n;
  sfx.rotate();
  const el = slotEls[selected].querySelector('canvas')!;
  el.style.transition = 'none';
  el.style.transform = `rotate(${(-360 / game.n) * dir}deg)`;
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
  const before = game.cells.get(k)?.tile;
  const res = game.useSpecial(i, k, rot);
  if (!res) return;
  if (res.erased && before) {
    renderer.erased(k, before);
    sfx.invalid();
    renderer.frameShape(game);
    refresh();
    return;
  }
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
  action: () => void;
}

function showModal(html: string, buttons: ModalButton[]): void {
  busy = true;
  modalBody.innerHTML = html;
  modalButtons.innerHTML = '';
  for (const b of buttons) {
    const el = document.createElement('button');
    el.textContent = b.label;
    if (b.primary) el.className = 'primary';
    el.onclick = () => {
      closeModal();
      b.action();
    };
    modalButtons.append(el);
  }
  modal.hidden = false;
  (modalButtons.querySelector('.primary') as HTMLButtonElement | null)?.focus();
}

function closeModal(): void {
  modal.hidden = true;
  busy = false;
}

function showHelp(): void {
  localStorage.setItem('sheqil.seenHelp', '1');
  const swatches = COLORS.map((c) => `<span><i style="background:${c.base}"></i>${c.name}</span>`).join('');
  showModal(
    `<h2>Sheqil nasıl oynanır?</h2>
     <ul>
       <li>Alttaki 3 karodan birini <b>sürükle</b>, tahtaya bırak. Tuttuğun karonun sığdığı yerler soluk hayalet olarak görünür. Değen kenarların renkleri <b>aynı olmalı</b>.</li>
       <li>Aynı renkteki parçalar birleşip bölge oluşturur. Bölgenin her kenarı başka bir karoya değince <b>kapanır</b> ve puan verir. <b>Tahtanın dış sınırı kapatmaz:</b> sınıra değen bölge açık kalır.</li>
       <li>Her karo bulunduğu halkanın değerini taşır: <b>merkez ×3</b>, <b>orta ×2</b>, <b>dış ×1</b>. ${BIG_REGION}+ karolu bölgeler <b>×${BIG_MULTIPLIER}</b> puan.</li>
       <li>Halkalar sırayla açılır: içteki bölge %${Math.round(UNLOCK_THRESHOLD * 100)} dolunca bir dıştaki açılır.</li>
       <li>Yeni oyunda tahta düzenini seçebilirsin: <b>altıgen</b> (6 kenar), <b>kare</b> (4) ya da <b>üçgen</b> (3). Her düzenin rekoru ayrı.</li>
       <li>Tahta dolunca istersen <b>devam et</b>: yeni bir dış halka gelir ama değeri ×½.</li>
       <li>"Değiştir" seçili karoyu atar (−${DISCARD_COST}). Hiçbir karo sığmıyorsa ücretsizdir.</li>
       <li><b>Zincir:</b> tek karoyla birden fazla bölge kapatırsan her ek bölge +${MULTI_BONUS}. Art arda bölge kapatan her hamle seriyi büyütür: seri başına +${STREAK_BONUS}.</li>
       <li><b>Görevler:</b> ekranda hep 3 görev var. Biten görev özel bir karo verir:
         ${Object.values(SPECIAL_INFO).map((x) => `<b>${x.name}</b> (${x.desc.toLowerCase()})`).join(', ')}.
         Özel karoları normal karo gibi sürükle.</li>
     </ul>
     <div class="swatches">${swatches}</div>
     <label class="muted"><input type="checkbox" id="opt-patterns" ${renderer.patternsOn ? 'checked' : ''}/> Renk körü desenleri (dalga, ağaç, çizgi, nokta)</label>
     <p class="muted">Döndürmek için karoya dokun/tıkla (sürüklerken R tuşu ya da fare tekerleği de olur).
     Hayaletler o yere sığan yönde görünür: bıraktığında karo o yönde oturur.</p>`,
    [{ label: 'Oyna', primary: true, action: () => {} }],
  );
  $<HTMLInputElement>('#opt-patterns').addEventListener('change', (e) => {
    renderer.patternsOn = (e.target as HTMLInputElement).checked;
    localStorage.setItem('sheqil.patterns', renderer.patternsOn ? '1' : '0');
  });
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
  srcEl(d.src)?.classList.add('lifted');
  d.ghosts = computeGhosts(d.src);
  dragEl.hidden = false;
  updateDrag();
}

function updateDrag(): void {
  if (!drag?.started) return;
  // on touch the tile floats above the finger so it stays visible
  const lift = drag.touch ? renderer.size * 1.4 : 0;
  const cx = drag.x;
  const cy = drag.y - lift;
  // floating copy at the board's current zoom (the icon fills 92% of the box)
  const box = renderer.dragBox();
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
  if (!drop || !d.target) return;
  if (d.src.kind === 'slot') place(d.src.i, d.target.k, d.target.rot);
  else useSpecial(d.src.i, d.target.k, d.target.rot);
}

function cancelDrag(): void {
  drag = null;
  dragEl.hidden = true;
  document.querySelectorAll('.lifted').forEach((el) => el.classList.remove('lifted'));
}

function beginPress(e: PointerEvent, el: HTMLElement, src: Source): void {
  if (busy || game.finished || drag || e.button > 0) return;
  e.preventDefault();
  el.setPointerCapture(e.pointerId);
  drag = { src, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', started: false, ghosts: [], target: null };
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
$('#btn-help').addEventListener('click', showHelp);
/** Small outline of a layout's tile, for the picker. */
function layoutIcon(k: GridKind): string {
  const pts = getLayout(k).icon;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const d = pts.map((p) => `${(12 + (p.x - cx) * 10).toFixed(1)},${(12 + (p.y - cy) * 10).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="${d}"/></svg>`;
}

$('#btn-new').addEventListener('click', () => {
  let pick = kind;
  showModal(
    `<h2>Yeni oyun</h2>
     <p class="muted">Tahta düzenini seç. Her düzenin rekoru ayrı tutulur.</p>
     <div class="layouts">${GRID_KINDS.map(
       (k) => `<button type="button" class="layout-pick${k === kind ? ' on' : ''}" data-kind="${k}">${layoutIcon(k)}<span>${LAYOUT_NAMES[k]}</span><em>${getLayout(k).edges} kenar · rekor ${Number(localStorage.getItem(k === 'hex' ? 'sheqil.best' : `sheqil.best.${k}`) ?? 0)}</em></button>`,
     ).join('')}</div>
     <p class="muted">Şu anki oyun kaybolacak.</p>`,
    [
      { label: 'Vazgeç', action: () => {} },
      { label: 'Başla', primary: true, action: () => newGame(undefined, pick) },
    ],
  );
  modalBody.querySelectorAll<HTMLButtonElement>('.layout-pick').forEach((b) =>
    b.addEventListener('click', () => {
      pick = b.dataset.kind as GridKind;
      modalBody.querySelectorAll('.layout-pick').forEach((x) => x.classList.toggle('on', x === b));
    }),
  );
});
$('#btn-end').addEventListener('click', () => {
  if (game.finished) return finish();
  showModal('<h2>Oyunu bitir?</h2><p>Şu anki skorun kaydedilir.</p>', [
    { label: 'Vazgeç', action: () => {} },
    { label: 'Bitir', primary: true, action: finish },
  ]);
});
const soundBtn = $('#btn-sound');
const SPEAKER = '<path d="M4 9v6h4l5 4V5L8 9z"/>';
const syncSound = () =>
  (soundBtn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${SPEAKER}${
    sfx.isMuted() ? '<path d="m17 9 5 6M22 9l-5 6"/>' : '<path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>'
  }</svg>`);
soundBtn.addEventListener('click', () => {
  sfx.toggle();
  syncSound();
});
syncSound();

window.addEventListener('keydown', (e) => {
  if (busy) {
    if (e.key === 'Escape' || e.key === 'Enter') (modalButtons.querySelector('.primary') as HTMLButtonElement | null)?.click();
    return;
  }
  if (e.key >= '1' && e.key <= '3') select(Number(e.key) - 1);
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
    ? { top: Math.max(q.bottom, h.bottom) - st.top + 8, right: 0, bottom: 28, left: 0 }
    : { top: 0, right: st.right - q.left + 8, bottom: 28, left: h.right - st.left + 8 };
  renderer.frameShape(game);
}

// The board re-lays itself out every frame if needed; slot icons and insets follow size changes here.
const relayout = () => {
  refreshSlots();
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
if (!localStorage.getItem('sheqil.seenHelp')) showHelp();

function frame(): void {
  renderer.draw(game, drag?.started ? drag.ghosts : [], drag?.target?.k ?? null);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// For automated tests and the console.
(window as unknown as { sheqil: unknown }).sheqil = { get game() { return game; }, newGame: (seed?: string, grid?: GridKind) => newGame(seed, grid), place: (slot: number, k: string, rot: number) => place(slot, k, rot), special: (i: number, k: string, rot: number) => useSpecial(i, k, rot), screen: (k: string) => { const b = canvas.getBoundingClientRect(); const p = renderer.center(k); return { x: b.left + p.x, y: b.top + p.y, size: renderer.size }; } };
