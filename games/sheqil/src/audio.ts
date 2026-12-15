// Tiny WebAudio synth: no sound files needed.

let ctx: AudioContext | null = null;
let muted = localStorage.getItem('sheqil.muted') === '1';

function ac(): AudioContext | null {
  if (muted) return null;
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(freq: number, start: number, dur: number, type: OscillatorType, gain: number): void {
  const c = ac();
  if (!c) return;
  const t = c.currentTime + start;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

// Pentatonic scale, one root per terrain colour.
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
const ROOTS = [523.25, 392.0, 440.0, 329.63];
const note = (root: number, step: number) => root * Math.pow(2, PENTA[Math.min(step, PENTA.length - 1)] / 12);

export const sfx = {
  place(): void {
    tone(180, 0, 0.09, 'triangle', 0.25);
    tone(90, 0, 0.12, 'sine', 0.3);
  },
  rotate(): void {
    tone(660, 0, 0.04, 'square', 0.04);
  },
  invalid(): void {
    tone(140, 0, 0.12, 'sawtooth', 0.08);
    tone(110, 0.06, 0.14, 'sawtooth', 0.08);
  },
  region(color: number, tiles: number, order: number): void {
    const root = ROOTS[color % ROOTS.length];
    const steps = Math.min(6, 2 + Math.floor(tiles / 2));
    for (let i = 0; i < steps; i++) tone(note(root, i), order * 0.14 + i * 0.06, 0.35, 'triangle', 0.12);
  },
  unlock(): void {
    [392, 493.88, 587.33, 783.99].forEach((f, i) => tone(f, i * 0.09, 0.6, 'sine', 0.12));
  },
  fanfare(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.12, 0.8, 'triangle', 0.12));
  },
  isMuted: () => muted,
  toggle(): boolean {
    muted = !muted;
    localStorage.setItem('sheqil.muted', muted ? '1' : '0');
    return muted;
  },
};
