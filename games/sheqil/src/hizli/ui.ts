// Interface parts that every screen of the game shares: icons, buttons, the sheet and the pictures in the help.
import { GOLD, PAPER, palette } from '../palette';
import { paint, paintJoker, pieceTris, sizeCanvas, trace } from './draw';
import { turned, type Piece } from './rules';
import { sound } from './sound';

export const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;

const svg = (body: string, cls = '') => `<svg viewBox="0 0 24 24" aria-hidden="true"${cls ? ` class="${cls}"` : ''}>${body}</svg>`;
const SPEAKER = '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z" fill="currentColor"/>';
const NOTE = '<path d="M9 17.5V5.5l10-2v11.5"/><ellipse cx="6.6" cy="17.6" rx="2.5" ry="2.1" fill="currentColor"/><ellipse cx="16.6" cy="15.3" rx="2.5" ry="2.1" fill="currentColor"/>';
export const ICON = {
  play: svg('<path d="M8 5.2v13.6L19 12Z" fill="currentColor"/>'),
  pause: svg('<path d="M8.5 6v12M15.5 6v12" stroke-width="4"/>'),
  home: svg('<path d="M4 11.5 12 5l8 6.5M6.5 10v9h11v-9"/>'),
  again: svg('<path d="M19 12a7 7 0 1 1-2.2-5.1M19 3v5h-5"/>'),
  crown: svg('<path d="M4 18.5 2.8 8l5 3.8L12 5l4.2 6.8 5-3.8L20 18.5Z" fill="currentColor"/>', 'crown'),
  sound: svg(`${SPEAKER}<path d="M15.5 9.2a4 4 0 0 1 0 5.6M18.3 6.6a7.6 7.6 0 0 1 0 10.8"/>`),
  mute: svg(`${SPEAKER}<path d="m16 9.7 4.6 4.6M20.6 9.7 16 14.3"/>`),
  music: svg(NOTE),
  noMusic: svg(`${NOTE}<path d="M3.5 3.5l17 17"/>`),
  help: svg('<path d="M8.6 9a3.4 3.4 0 1 1 5 3c-1 .6-1.6 1.2-1.6 2.4"/><circle cx="12" cy="18.6" r="1.3" fill="currentColor" stroke="none"/>'),
};

export function button(text: string, icon: string, run: () => void, cls = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `btn ${cls}`.trim();
  b.innerHTML = `${icon}<span>${text}</span>`;
  b.onclick = run;
  return b;
}

/** Throws a round away, so it asks once more: the first tap only changes the label. */
export function sureButton(text: string, sure: string, icon: string, run: () => void): HTMLButtonElement {
  let armed = 0;
  const label = (t: string) => { b.querySelector('span')!.textContent = t; b.classList.toggle('armed', t === sure); };
  const b = button(text, icon, () => {
    if (armed) { clearTimeout(armed); run(); return; }
    label(sure);
    armed = window.setTimeout(() => { armed = 0; label(text); }, 2600);
  });
  return b;
}

/** Sound, music and help: the same row on the first screen and in the pause sheet. */
export function tools(help: () => void): HTMLElement {
  const row = document.createElement('div');
  row.className = 'tools';
  const add = (name: string, draw: () => [icon: string, on: boolean | null], run: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tool';
    const show = () => {
      const [icon, on] = draw();
      b.innerHTML = `<i>${icon}</i><span>${name}</span>`;
      if (on !== null) { b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(on)); }
    };
    b.onclick = () => { run(); show(); };
    show();
    row.append(b);
  };
  add('Ses', () => (sound.isMuted() ? [ICON.mute, false] : [ICON.sound, true]), () => sound.toggle());
  add('Müzik', () => (sound.hasMusic() ? [ICON.music, true] : [ICON.noMusic, false]), () => sound.toggleMusic());
  add('Nasıl oynanır', () => [ICON.help, null], help);
  return row;
}

// ---------------------------------------------------------------- the sheet

const modal = $('#modal');
/** What a tap beside the sheet does; nothing if unset. */
let aside: (() => void) | null = null;

export function openSheet(kind: string, body: (string | HTMLElement)[], actions: HTMLElement[], beside: (() => void) | null): void {
  modal.className = kind;
  const box = $('#modal-body');
  box.replaceChildren(...body.map((x) => {
    if (typeof x !== 'string') return x;
    const t = document.createElement('template');
    t.innerHTML = x;
    return t.content;
  }));
  $('#modal-buttons').replaceChildren(...actions);
  aside = beside;
  modal.hidden = false;
  box.parentElement!.scrollTop = 0;
}
export const closeSheet = () => { modal.hidden = true; aside = null; };
export const sheetOpen = () => !modal.hidden;
modal.addEventListener('click', (e) => { if (e.target === modal) aside?.(); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetOpen()) aside?.(); });

// ---------------------------------------------------------------- pictures in the help

/** A row of joined triangles, starting with one that points up. */
const row = (...colors: number[]): Piece => ({ id: 0, up: true, home: '', cells: colors.map((color, i) => ({ dx: i * 1.1, dy: i % 2 ? -0.635 : 0, color })) });

const ART: ((c: CanvasRenderingContext2D, w: number, h: number) => void)[] = [
  // place: the piece above its spot
  (c, w, h) => {
    const u = h / 6.4, m = pieceTris(row(0, 0, 3));
    const at = (y: number) => (p: { x: number; y: number }) => ({ x: w / 2 + (p.x - m.cx) * u, y: y + (p.y - m.cy) * u });
    paint(c, m.tris, () => ({ s: 1, alpha: 0.35 }), at(h * 0.76), u);
    paint(c, m.tris, () => ({ s: 1, alpha: 1 }), at(h * 0.24), u);
    c.strokeStyle = PAPER;
    c.lineWidth = 2.5;
    c.beginPath();
    c.moveTo(w / 2, h * 0.44); c.lineTo(w / 2, h * 0.57);
    c.moveTo(w / 2 - 4.5, h * 0.52); c.lineTo(w / 2, h * 0.58); c.lineTo(w / 2 + 4.5, h * 0.52);
    c.stroke();
  },
  // burst: four of a colour, lit up, with bits flying off
  (c, w, h) => {
    const u = h / 5, m = pieceTris(row(1, 1, 1, 1));
    const map = (p: { x: number; y: number }) => ({ x: w / 2 + (p.x - m.cx) * u, y: h / 2 + (p.y - m.cy) * u });
    paint(c, m.tris, () => ({ s: 1, alpha: 1 }), map, u);
    c.beginPath();
    trace(c, m.tris, map, u);
    c.strokeStyle = PAPER;
    c.lineWidth = 2.5;
    c.stroke();
    [[-0.44, -0.2], [-0.3, -0.4], [0, -0.42], [0.3, -0.38], [0.45, -0.1], [0.4, 0.3], [0.1, 0.42], [-0.22, 0.4], [-0.45, 0.2]].forEach(([x, y], i) => {
      const r = 3 + (i % 3) * 1.4, a = i * 1.3;
      c.beginPath();
      for (let k = 0; k < 3; k++) c.lineTo(w / 2 + x * w + r * Math.cos(a + k * 2.094), h / 2 + y * h + r * Math.sin(a + k * 2.094));
      c.closePath();
      c.fillStyle = i % 3 ? '#6fd6b2' : GOLD;
      c.fill();
    });
  },
  // turn: before, an arrow, after with the half mark
  (c, w, h) => {
    const u = h / 6.6, p = row(2, 2, 0), q = turned(p);
    for (const [piece, x] of [[p, 0.2], [q, 0.73]] as const) {
      const m = pieceTris(piece);
      paint(c, m.tris, () => ({ s: 1, alpha: 1 }), (v) => ({ x: w * x + (v.x - m.cx) * u, y: h * 0.56 + (v.y - m.cy) * u }), u);
    }
    c.strokeStyle = PAPER;
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(w * 0.45, h * 0.34, h * 0.17, Math.PI * 1.1, Math.PI * 1.95);
    c.stroke();
    c.beginPath();
    const x = w * 0.45 + h * 0.17, y = h * 0.32;
    c.moveTo(x - 6, y - 2); c.lineTo(x, y + 3); c.lineTo(x + 4, y - 4);
    c.stroke();
    c.beginPath();
    c.arc(w * 0.89, h * 0.16, 9, 0, 7);
    c.fillStyle = PAPER;
    c.fill();
    c.fillStyle = palette().deep;
    c.font = '800 12px Gabarito, sans-serif';
    c.fillText('½', w * 0.89, h * 0.17);
  },
  // joker: one triangle in every colour above the gap it fills
  (c, w, h) => {
    const u = h / 5.6, m = pieceTris(row(1, 1, 1, 3, 3)), x = w / 2, y = h * 0.78;
    paint(c, m.tris.filter((t) => t.k !== '2'), () => ({ s: 1, alpha: 1 }), (v) => ({ x: x + (v.x - m.cx) * u, y: y + (v.y - m.cy) * u }), u);
    paintJoker(c, x, h * 0.28, u * 1.15);
  },
  // streak: every burst in a row gives more
  (c, w, h) => {
    ['+12', '+14', '+16'].forEach((t, i) => {
      c.font = `800 ${17 + i * 4}px Gabarito, sans-serif`;
      c.fillStyle = [palette().muted, PAPER, GOLD][i];
      c.fillText(t, w * (0.2 + i * 0.29), h * (0.74 - i * 0.23));
    });
  },
];

/** A full row across a corner of the board, the other pieces under it. */
const fullRow: (typeof ART)[number] = (c, w, h) => {
  const u = w / 9.6, top = pieceTris(row(1, 1, 0, 0, 0, 2, 2)), under = pieceTris(row(3, 3, 3));
  const at = (y: number, m: typeof top, x = w / 2) => (p: { x: number; y: number }) => ({ x: x + (p.x - m.cx) * u, y: y + (p.y - m.cy) * u });
  paint(c, top.tris, () => ({ s: 1, alpha: 1 }), at(h * 0.34, top), u);
  paint(c, under.tris, () => ({ s: 1, alpha: 0.45 }), at(h * 0.34 + 1.905 * u, under, w * 0.42), u);
  c.beginPath();
  trace(c, top.tris.map((t) => ({ ...t, color: 0 })), at(h * 0.34, top), u);
  c.strokeStyle = PAPER;
  c.lineWidth = 2.5;
  c.stroke();
};

/** The rules as pictures with a line each. rows: for the trial where full rows burst. */
export function helpBody(rows = false): HTMLElement {
  const box = document.createElement('div');
  box.className = 'steps';
  const lines = rows ? [
    ['Yerleştir', 'Sürükle, sığdığı yere bırak. Yer kalmayınca tur biter.'],
    ['Sırayı doldur', 'Kenardan kenara dolan sıra patlar. Renk fark etmez.'],
    ['Döndür', 'Dokun, dönsün. Dönen parça yarım puan verir.'],
    ['Seri yap', 'En geç üç hamlede bir patlat, puanın büyüsün.'],
  ] : [
    ['Yerleştir', 'Sürükle, sığdığı yere bırak. Yer kalmayınca tur biter.'],
    ['Patlat', 'Aynı renkten 4 üçgen birleşince patlar, yer açılır.'],
    ['Döndür', 'Dokun, dönsün. Dönen parça yarım puan verir.'],
    ['Joker', 'Puan barajlarında gelir, her boşluğu doldurur.'],
    ['Seri yap', 'Art arda patlat, puanın büyüsün.'],
  ];
  lines.forEach(([name, text], i) => {
    const step = document.createElement('div');
    step.className = 'step';
    step.innerHTML = `<canvas></canvas><div><b>${name}</b><p>${text}</p></div>`;
    const c = sizeCanvas(step.querySelector('canvas')!, 92, 72);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineCap = c.lineJoin = 'round';
    (rows ? [ART[0], fullRow, ART[2], ART[4]] : ART)[i](c, 92, 72);
    box.append(step);
  });
  return box;
}
