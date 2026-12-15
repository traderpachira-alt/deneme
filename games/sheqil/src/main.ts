import { sfx } from './audio';
import { BIG_MULTIPLIER, BIG_REGION, CONTINUE_VALUE, DISCARD_COST, Game, UNLOCK_THRESHOLD } from './game';
import { key, type Hex } from './hex';
import { drawTileIcon, Renderer, type Preview } from './render';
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

const renderer = new Renderer(canvas);
const BEST_KEY = 'sheqil.best';

let game: Game;
let selected = 0;
let rotations = [0, 0, 0];
let hover: Hex | null = null;
let hints = new Set<string>();
let slotFits = [true, true, true];
let shownScore = 0;
let busy = false; // a modal is open

const fmt = (v: number) => (v === CONTINUE_VALUE ? '½' : String(v));

function best(): number {
  return Number(localStorage.getItem(BEST_KEY) ?? 0);
}

function newGame(seed = randomSeed()): void {
  game = new Game(seed);
  const url = new URL(location.href);
  url.searchParams.set('seed', seed);
  history.replaceState(null, '', url);
  selected = 0;
  rotations = [0, 0, 0];
  hover = null;
  shownScore = 0;
  renderer.resize(game);
  refresh();
}

function currentTile(): Tile | null {
  const t = game.slots[selected];
  return t ? rotateTile(t, rotations[selected]) : null;
}

// ---- view state -----------------------------------------------------------

function refresh(): void {
  // hint dots: cells where the selected tile fits in some rotation
  hints = new Set();
  const front = game.frontier();
  const tile = game.slots[selected];
  if (tile) for (const c of front) if (game.validRotations(c.q, c.r, tile).length) hints.add(c.k);
  slotFits = game.slots.map((t) => !!t && front.some((c) => game.validRotations(c.q, c.r, t).length > 0));
  refreshSlots();
  refreshHud();
}

function refreshSlots(): void {
  slotEls.forEach((el, i) => {
    el.classList.toggle('selected', i === selected);
    el.classList.toggle('nofit', !slotFits[i]);
    const t = game.slots[i];
    drawTileIcon(el.querySelector('canvas')!, t ? rotateTile(t, rotations[i]) : null);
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

function preview(): Preview | null {
  if (!hover || busy || game.finished) return null;
  const cell = game.cellAt(hover.q, hover.r);
  if (!cell || cell.tile || !game.zones[cell.zone].unlocked) return null;
  const tile = currentTile();
  if (!tile) return null;
  return { q: hover.q, r: hover.r, tile, valid: game.canPlace(hover.q, hover.r, tile) };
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
  rotations[selected] = (rotations[selected] + dir + 6) % 6;
  sfx.rotate();
  const el = slotEls[selected].querySelector('canvas')!;
  el.style.transition = 'none';
  el.style.transform = `rotate(${-60 * dir}deg)`;
  refreshSlots();
  requestAnimationFrame(() => {
    el.style.transition = '';
    el.style.transform = '';
  });
}

/** Click/tap on a board cell. Returns true if a tile was placed. */
function tryPlace(h: Hex, confirmOnly: boolean): boolean {
  if (busy || game.finished) return false;
  const cell = game.cellAt(h.q, h.r);
  const tile = currentTile();
  if (!cell || cell.tile || !tile) return false;
  if (!game.zones[cell.zone].unlocked) {
    renderer.invalid(cell.k);
    sfx.invalid();
    return false;
  }
  if (game.canPlace(h.q, h.r, tile) && !confirmOnly) {
    place(h);
    return true;
  }
  const rots = game.validRotations(h.q, h.r, game.slots[selected]!);
  if (game.canPlace(h.q, h.r, tile)) return false;
  if (rots.length) {
    // turn the tile to the next rotation that fits here; next click places it
    const cur = rotations[selected];
    const next = rots.find((r) => r > cur) ?? rots[0];
    rotate((next - cur + 6) % 6 || 6);
  } else {
    renderer.invalid(cell.k);
    sfx.invalid();
  }
  return false;
}

function place(h: Hex): void {
  const res = game.place(selected, h.q, h.r, rotations[selected]);
  if (!res) return;
  rotations[selected] = 0;
  renderer.tilePlaced(key(h.q, h.r));
  sfx.place();
  res.regions.forEach((reg, i) => {
    renderer.regionClosed(game, reg, i);
    sfx.region(reg.color, reg.cells.length, i);
  });
  if (res.unlockedZone !== null) {
    const z = game.zones[res.unlockedZone];
    setTimeout(() => {
      renderer.banner(`${z.name} açıldı: ×${fmt(z.value)}`);
      sfx.unlock();
    }, 250);
  }
  if (game.score > best()) localStorage.setItem(BEST_KEY, String(game.score));
  hover = null;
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
       <li>Alttaki 3 karodan birini seç, tahtada bir hücreye koy. Değen kenarların renkleri <b>aynı olmalı</b>.</li>
       <li>Aynı renkteki parçalar birleşip bölge oluşturur. Bölgenin hiç açık kenarı kalmayınca <b>kapanır</b> ve puan verir.</li>
       <li>Her karo bulunduğu halkanın değerini taşır: <b>merkez ×3</b>, <b>orta ×2</b>, <b>dış ×1</b>. ${BIG_REGION}+ karolu bölgeler <b>×${BIG_MULTIPLIER}</b> puan.</li>
       <li>Halkalar sırayla açılır: içteki bölge %${Math.round(UNLOCK_THRESHOLD * 100)} dolunca bir dıştaki açılır.</li>
       <li>Tahta dolunca istersen <b>devam et</b>: yeni bir dış halka gelir ama değeri ×½.</li>
       <li>"Değiştir" seçili karoyu atar (−${DISCARD_COST}). Hiçbir karo sığmıyorsa ücretsizdir.</li>
     </ul>
     <div class="swatches">${swatches}</div>
     <p class="muted">Döndürmek için: seçili karoya tekrar tıkla, R tuşu, sağ tık ya da fare tekerleği. 1/2/3 karo seçer.
     Dokunmatikte: hücreye dokun (sığarsa karo kendini çevirir), onaylamak için tekrar dokun.</p>`,
    [{ label: 'Oyna', primary: true, action: () => {} }],
  );
}

function boardFull(): void {
  sfx.fanfare();
  showModal(
    `<h2>Tahta doldu!</h2>
     <div class="big">${game.score}</div>
     <p>${game.regionsClosed} bölge kapandı, en büyüğü ${game.bestRegion} puan.</p>
     <p class="muted">Devam edersen bu düzen kalır ve etrafına yeni bir halka eklenir. Yeni halkadaki karolar ×½ değerinde.</p>`,
    [
      { label: 'Bitir', action: finish },
      {
        label: 'Devam et (×½ halka)',
        primary: true,
        action: () => {
          const z = game.continueGame();
          renderer.resize(game);
          renderer.banner(`${z.name} açıldı: ×${fmt(z.value)}`);
          sfx.unlock();
          refresh();
        },
      },
    ],
  );
}

function finish(): void {
  game.finish();
  const prevBest = best();
  const record = game.score > prevBest || (game.score === prevBest && game.score > 0);
  if (game.score > prevBest) localStorage.setItem(BEST_KEY, String(game.score));
  refresh();
  showModal(
    `<h2>${record ? 'Yeni rekor!' : 'Oyun bitti'}</h2>
     <div class="big">${game.score}</div>
     <p>${game.turn} karo yerleştirdin, ${game.regionsClosed} bölge kapattın. En büyük bölge: ${game.bestRegion} puan.
     ${game.continued ? `Devam: ${game.continued} kez.` : ''}</p>
     <p class="muted">Tohum: <b>${game.seed}</b>. Aynı tohum aynı karo sırasını verir (adres çubuğundaki ?seed=).</p>`,
    [
      { label: 'Aynı tohumla tekrar', action: () => newGame(game.seed) },
      { label: 'Yeni oyun', primary: true, action: () => newGame() },
    ],
  );
}

// ---- input ------------------------------------------------------------------

canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') hover = renderer.hexAt(e.clientX, e.clientY);
});
canvas.addEventListener('pointerleave', (e) => {
  if (e.pointerType === 'mouse') hover = null;
});
canvas.addEventListener('pointerdown', (e) => {
  const h = renderer.hexAt(e.clientX, e.clientY);
  if (e.pointerType === 'mouse') {
    if (e.button === 2) rotate(1);
    else if (e.button === 0) tryPlace(h, false);
    return;
  }
  // touch / pen: first tap previews (and turns the tile to fit), second tap on the same cell places
  const same = hover && hover.q === h.q && hover.r === h.r;
  hover = h;
  tryPlace(h, !same);
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    rotate(e.deltaY > 0 ? 1 : -1);
  },
  { passive: false },
);

slotEls.forEach((el, i) => el.addEventListener('click', () => !busy && select(i)));
$('#btn-rotate').addEventListener('click', () => !busy && rotate(1));
$('#btn-discard').addEventListener('click', discard);
$('#btn-help').addEventListener('click', showHelp);
$('#btn-new').addEventListener('click', () =>
  showModal('<h2>Yeni oyun?</h2><p>Bu oyun kaybolacak.</p>', [
    { label: 'Vazgeç', action: () => {} },
    { label: 'Yeni oyun', primary: true, action: () => newGame() },
  ]),
);
$('#btn-end').addEventListener('click', () => {
  if (game.finished) return finish();
  showModal('<h2>Oyunu bitir?</h2><p>Şu anki skorun kaydedilir.</p>', [
    { label: 'Vazgeç', action: () => {} },
    { label: 'Bitir', primary: true, action: finish },
  ]);
});
const soundBtn = $('#btn-sound');
const syncSound = () => (soundBtn.textContent = sfx.isMuted() ? '🔇' : '🔊');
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
  else return;
  e.preventDefault();
});

// The board re-lays itself out every frame if needed; slot icons follow size changes here.
const relayout = () => refreshSlots();
window.addEventListener('resize', relayout);
window.visualViewport?.addEventListener('resize', relayout);
new ResizeObserver(relayout).observe(document.querySelector('.tray')!);

// ---- go -----------------------------------------------------------------------

const params = new URLSearchParams(location.search);
newGame(params.get('seed') || undefined);
if (!localStorage.getItem('sheqil.seenHelp')) showHelp();

function frame(): void {
  renderer.draw(game, preview(), busy ? new Set() : hints);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// For automated tests and the console.
(window as unknown as { sheqil: unknown }).sheqil = { get game() { return game; }, place: (q: number, r: number) => tryPlace({ q, r }, false) };
