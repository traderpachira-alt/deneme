// Sound effects: short CC0 clips from Kenney's audio packs (see README),
// played through WebAudio. Until a clip has loaded, or if it fails to load,
// the same event falls back to a tiny synth so the game is never silent.

let ctx: AudioContext | null = null;
let muted = localStorage.getItem('sheqil.muted') === '1';

function ac(): AudioContext | null {
  if (muted) return null;
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    load(ctx);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

// ---- Clips --------------------------------------------------------------

const CLIPS = [
  'place0', 'place1', 'place2', 'place3', 'place4',
  'select', 'rotate', 'snap', 'discard', 'invalid',
  'note', 'quest', 'unlock', 'fanfare', 'fail',
] as const;
type Clip = (typeof CLIPS)[number];

const buffers = new Map<Clip, AudioBuffer>();
let loading = false;

function load(c: AudioContext): void {
  if (loading) return;
  loading = true;
  const base = `${import.meta.env.BASE_URL}sounds/`;
  for (const name of CLIPS) {
    fetch(`${base}${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText))))
      // Old Safari only has the callback form of decodeAudioData.
      .then((data) => new Promise<AudioBuffer>((ok, fail) => c.decodeAudioData(data, ok, fail)))
      .then((buf) => buffers.set(name, buf))
      .catch(() => { /* keep the synth fallback for this clip */ });
  }
}

/** Plays a clip; false when it is not loaded (the caller then synthesises). */
function clip(name: Clip, gain = 1, rate = 1, start = 0): boolean {
  const c = ac();
  if (!c) return true; // muted: nothing to do, and no fallback either
  const buf = buffers.get(name);
  if (!buf) return false;
  const src = c.createBufferSource();
  const g = c.createGain();
  src.buffer = buf;
  src.playbackRate.value = rate;
  g.gain.value = gain;
  src.connect(g).connect(c.destination);
  src.start(c.currentTime + start);
  return true;
}

const jitter = (amount: number) => 1 + (Math.random() * 2 - 1) * amount;

// ---- Synth fallback ------------------------------------------------------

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

/** A tone that falls: a soft thump. */
function drop(from: number, to: number, dur: number, gain: number): void {
  const c = ac();
  if (!c) return;
  const t = c.currentTime + 0.04;
  const o = c.createOscillator();
  const g = c.createGain();
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

// Pentatonic scale, one root per terrain colour (G4, D4, E4, C4).
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
const ROOTS = [392.0, 293.66, 329.63, 261.63];
/** Pitch of the steel-drum note in note.mp3. */
const NOTE_HZ = 396;
const note = (root: number, step: number) => root * Math.pow(2, PENTA[Math.min(step, PENTA.length - 1)] / 12);

export const sfx = {
  place(): void {
    if (clip(`place${Math.floor(Math.random() * 5)}` as Clip, 0.9, jitter(0.06))) return;
    tone(180, 0, 0.09, 'triangle', 0.25);
    tone(90, 0, 0.12, 'sine', 0.3);
  },
  /** Picking a tile in the tray, or a menu switch. */
  select(): void {
    if (clip('select', 0.45)) return;
    tone(660, 0, 0.04, 'square', 0.04);
  },
  rotate(): void {
    if (clip('rotate', 0.5, jitter(0.04))) return;
    tone(660, 0, 0.04, 'square', 0.04);
  },
  /** The dragged tile snapped onto a new spot. */
  snap(): void {
    if (clip('snap', 0.35, jitter(0.05))) return;
    tone(880, 0, 0.025, 'square', 0.025);
  },
  discard(): void {
    if (clip('discard', 0.6)) return;
    tone(330, 0, 0.08, 'triangle', 0.08);
  },
  invalid(): void {
    if (clip('invalid', 0.6)) return;
    tone(140, 0, 0.12, 'sawtooth', 0.08);
    tone(110, 0.06, 0.14, 'sawtooth', 0.08);
  },
  /** A region closed: a rising run of steel-drum notes, longer for bigger regions. */
  region(color: number, tiles: number, order: number): void {
    const root = ROOTS[color % ROOTS.length];
    const steps = Math.min(6, 2 + Math.floor(tiles / 2));
    for (let i = 0; i < steps; i++) {
      const f = note(root, i);
      const at = order * 0.14 + i * 0.07;
      if (!clip('note', 0.42, f / NOTE_HZ, at)) tone(f, at, 0.35, 'triangle', 0.12);
    }
  },
  /** The fast trial's burst: a quick run up, a semitone higher for every burst in a row, over a soft thump. */
  burst(streak: number, tiles: number, level: number): void {
    const root = 261.63 * Math.pow(2, Math.min(12, streak - 1) / 12);
    const steps = Math.min(7, 2 + Math.floor(tiles / 2));
    drop(150, 48, 0.2, 0.32);
    for (let i = 0; i < steps; i++) {
      const f = note(root, i);
      if (!clip('note', 0.4, f / NOTE_HZ, 0.05 + i * 0.05)) tone(f, 0.05 + i * 0.05, 0.3, 'triangle', 0.12);
    }
    // a good one ends on a chord
    if (level > 1) for (const s of [0, 4, 7, 12]) tone(root * 2 * Math.pow(2, s / 12), 0.08 + steps * 0.05, 0.55, 'sine', 0.05);
    for (let i = 0; i < Math.min(6, tiles); i++) clip('snap', 0.4, 0.8 + i * 0.13, 0.07 + i * 0.03);
  },
  /** A mission is done. */
  quest(): void {
    if (clip('quest', 0.7)) return;
    [392, 493.88, 587.33, 783.99].forEach((f, i) => tone(f, i * 0.09, 0.6, 'sine', 0.12));
  },
  /** A new ring opened. */
  unlock(): void {
    if (clip('unlock', 0.7)) return;
    [392, 493.88, 587.33, 783.99].forEach((f, i) => tone(f, i * 0.09, 0.6, 'sine', 0.12));
  },
  fanfare(): void {
    if (clip('fanfare', 0.75)) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.12, 0.8, 'triangle', 0.12));
  },
  /** A run ended without reaching the level target. */
  fail(): void {
    if (clip('fail', 0.7)) return;
    [392, 329.63, 261.63].forEach((f, i) => tone(f, i * 0.14, 0.5, 'triangle', 0.1));
  },
  isMuted: () => muted,
  toggle(): boolean {
    muted = !muted;
    localStorage.setItem('sheqil.muted', muted ? '1' : '0');
    return muted;
  },
};

// Create the audio context inside the first tap (iOS unlocks audio only then)
// so the clips start loading before the first sound is due.
window.addEventListener('pointerdown', () => void ac(), { once: true, capture: true });
