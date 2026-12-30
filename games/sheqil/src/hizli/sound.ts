// Sound of the game: real instruments (marimba, hand chimes, vibraphone, harp, log drum; CC0 recordings, see
// README) played through one small room. Music and effects share a key, so every burst sounds like part of the tune.
// Everything takes its time from the audio clock and works on an OfflineAudioContext too, for checking the mix.

/** Clip, and the pitch it was recorded at in Hz. */
const TUNED = {
  marimba: [['marimba0', 130.7], ['marimba1', 196], ['marimba2', 247.3], ['marimba3', 349.2], ['marimba4', 524.5], ['marimba5', 782.9]],
  chime: [['chime0', 523.5], ['chime1', 1321.4], ['chime2', 2090.4]],
  vibes: [['vibes0', 220], ['vibes1', 329.6], ['vibes2', 587.3]],
  harp: [['harp0', 164.2], ['harp1', 291.5], ['harp2', 519.7]],
  log: [['log0', 156.1], ['log1', 155.8]],
} as const;
type Voice = keyof typeof TUNED;
const PLAIN = ['drum', 'belltree', 'shaker0', 'shaker1'] as const;
export const CLIPS: string[] = [...Object.values(TUNED).flatMap((v) => v.map((c) => c[0])), ...PLAIN];

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
/** C major pentatonic from C4 up: no two of its notes clash, whatever the music is doing. */
const PENTA = [0, 2, 4, 7, 9];
const step = (i: number) => 60 + 12 * Math.floor(i / 5) + PENTA[((i % 5) + 5) % 5];

interface Clip { buffer: AudioBuffer; start: number }
interface Note { pan?: number; wet?: number; cut?: number }

export class Mixer {
  private clips = new Map<string, Clip>();
  private fx: GainNode;
  private band: GainNode;
  private room: GainNode;
  private tone: BiquadFilterNode;
  private last = new Map<string, number>();

  constructor(readonly ctx: BaseAudioContext) {
    // a gentle limiter at the end, so a big burst over the music never crackles
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -10;
    limit.knee.value = 8;
    limit.ratio.value = 8;
    limit.attack.value = 0.003;
    limit.release.value = 0.16;
    limit.connect(ctx.destination);
    this.fx = ctx.createGain();
    this.fx.gain.value = 0.8;
    this.fx.connect(limit);
    this.band = ctx.createGain();
    this.band.gain.value = 0;
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 5200;
    this.band.connect(this.tone).connect(limit);
    // the room: soft noise that dies away, darker the longer it lasts
    const len = Math.floor(ctx.sampleRate * 1.7);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        low += (Math.random() * 2 - 1 - low) * (0.75 * (1 - t) ** 2 + 0.06);
        d[i] = low * (1 - t) ** 3.2 * Math.min(1, i / 300);
      }
    }
    const verb = ctx.createConvolver();
    verb.buffer = ir;
    this.room = ctx.createGain();
    this.room.gain.value = 0.55;
    this.room.connect(verb).connect(limit);
  }

  add(name: string, buffer: AudioBuffer): void {
    // MP3 adds a little silence in front in some browsers: find the attack, so taps answer at once
    const d = buffer.getChannelData(0);
    let i = 0;
    while (i < d.length && Math.abs(d[i]) < 0.01) i++;
    this.clips.set(name, { buffer, start: Math.max(0, i / buffer.sampleRate - 0.002) });
  }

  private play(name: string, rate: number, gain: number, at: number, bus: GainNode, { pan = 0, wet = 0.3, cut }: Note = {}): void {
    const c = this.clips.get(name);
    if (!c) return;
    const { ctx } = this;
    const src = ctx.createBufferSource();
    const g = ctx.createGain();
    const p = ctx.createStereoPanner?.();
    src.buffer = c.buffer;
    src.playbackRate.value = rate;
    g.gain.setValueAtTime(gain, at);
    if (cut) {
      g.gain.setValueAtTime(gain, at + cut * 0.4);
      g.gain.linearRampToValueAtTime(0, at + cut);
    }
    src.connect(g);
    let out: AudioNode = g;
    if (p) { p.pan.value = pan; g.connect(p); out = p; }
    out.connect(bus);
    if (wet) {
      const w = ctx.createGain();
      // the music's share of the room follows the music's volume
      w.gain.value = wet * (bus === this.band ? MUSIC : 1);
      out.connect(w).connect(this.room);
    }
    src.start(at, c.start);
    if (cut) src.stop(at + cut + 0.02);
  }

  private note(v: Voice, midi: number, gain: number, at: number, bus: GainNode, o?: Note): void {
    const want = hz(midi);
    let best = TUNED[v][0] as readonly [string, number];
    for (const c of TUNED[v]) if (Math.abs(Math.log(c[1] / want)) < Math.abs(Math.log(best[1] / want))) best = c;
    this.play(best[0], want / best[1], gain, at, bus, o);
  }

  /** A random pick that differs from the last one, so repeated moves do not sound alike. */
  private vary(what: string, n: number): number {
    let i = Math.floor(Math.random() * n);
    if (i === this.last.get(what)) i = (i + 1) % n;
    this.last.set(what, i);
    return i;
  }

  private get now(): number {
    return this.ctx.currentTime + 0.005;
  }

  // ---- what happens in the game

  /** A piece set down: a warm wooden knock, lower for bigger pieces. */
  place(size: number, pan = 0, at = this.now): void {
    const low = size > 3 ? 48 : 52;
    const midi = low + (size > 3 ? [0, 2, 4] : [0, 3, 5])[this.vary('place', 3)];
    this.play(this.vary('log', 2) ? 'log1' : 'log0', hz(midi) / 156, 0.62 + size * 0.04, at, this.fx, { pan, wet: 0.14 });
    this.note('marimba', midi, 0.2, at, this.fx, { pan, wet: 0.2 });
  }

  /** One turn of a piece: a soft plucked string, stepping up as it goes round. */
  turn(count: number, at = this.now): void {
    this.note('harp', step([0, 2, 3, 4, 5, 3][count % 6]), 0.28, at, this.fx, { wet: 0.2, cut: 0.7 });
  }

  /** A piece is back as it came, worth full points again. */
  whole(at = this.now): void {
    this.note('chime', 79, 0.16, at + 0.05, this.fx, { wet: 0.5 });
    this.note('chime', 84, 0.16, at + 0.13, this.fx, { wet: 0.5 });
  }

  /** A button. */
  tap(at = this.now): void {
    this.note('marimba', 64, 0.16, at, this.fx, { wet: 0.1, cut: 0.25 });
  }

  /** A round begins. */
  go(at = this.now): void {
    [60, 67, 72, 76].forEach((m, i) => this.note('harp', m, 0.26, at + i * 0.06, this.fx, { pan: -0.3 + i * 0.2, wet: 0.5 }));
  }

  /** A burst: a marimba run up with glass on top. Each burst in a row starts one step higher. */
  burst(streak: number, tiles: number, level: number, pan = 0, at = this.now): void {
    const base = Math.min(streak - 1, 8);
    const n = Math.max(4, Math.min(8, tiles));
    this.play('drum', 0.9, Math.min(0.7, 0.3 + tiles * 0.04), at, this.fx, { wet: 0.15 });
    let t = at;
    for (let i = 0; i < n; i++) {
      const v = 0.34 + 0.16 * (i / n) + Math.random() * 0.05;
      const side = pan + (i % 2 ? 0.18 : -0.18);
      this.note('marimba', step(base + i), v, t, this.fx, { pan: side, wet: 0.35 });
      if (i % 2 || i === n - 1) this.note('chime', step(base + i) + 12, 0.1 + 0.05 * level, t + 0.012, this.fx, { pan: -side, wet: 0.6 });
      t += 0.05 + Math.random() * 0.006;
    }
    this.note('chime', step(base + n + 1), 0.2, t + 0.01, this.fx, { pan, wet: 0.7 });
    if (level > 1) {
      for (const [i, m] of [48, 55, 64, 67, 72].entries()) this.note('harp', m, 0.26, t + 0.05 + i * 0.035, this.fx, { pan: -0.4 + i * 0.2, wet: 0.6 });
      this.play('belltree', 1, 0.05 + 0.03 * level, t, this.fx, { pan: 0.3, wet: 0.5 });
    }
    this.duck(at, 0.5 + tiles * 0.04);
  }

  /** A new record, or an empty board. */
  celebrate(at = this.now + 0.45): void {
    [60, 64, 67, 72, 76, 79, 84, 88].forEach((m, i) => {
      this.note('harp', m, 0.34, at + i * 0.07, this.fx, { pan: -0.5 + i / 8, wet: 0.6 });
      if (i > 3) this.note('chime', m, 0.18, at + i * 0.07, this.fx, { wet: 0.7 });
    });
    for (const m of [48, 60, 67, 76]) this.note('vibes', m, 0.26, at + 0.6, this.fx, { wet: 0.6 });
    this.play('belltree', 1, 0.16, at + 0.5, this.fx, { wet: 0.6 });
    this.duck(at, 1.6);
  }

  /** The round is over: a calm close, not a punishment. */
  over(at = this.now): void {
    [76, 72, 69, 67, 60].forEach((m, i) => this.note('vibes', m, 0.3 - i * 0.02, at + i * 0.17, this.fx, { pan: 0.3 - i * 0.15, wet: 0.6 }));
    this.note('harp', 48, 0.35, at + 0.68, this.fx, { wet: 0.5 });
  }

  // ---- music

  private bar = 0;
  private barAt = 0;
  private motif: (number | null)[] = [];
  private level = 0;
  private playing = false;
  /** How lively the music is, 0-1: follows the streak. */
  heat = 0;

  music(on: boolean): void {
    if (on === this.playing) return;
    this.playing = on;
    this.fade(on ? MUSIC : 0, on ? 1.2 : 0.5);
    if (on) this.barAt = this.ctx.currentTime + 0.15;
  }

  private fade(to: number, secs: number, at = this.ctx.currentTime): void {
    this.level = to;
    this.band.gain.cancelScheduledValues(at);
    this.band.gain.setTargetAtTime(to, at, secs / 3);
  }

  /** The music steps back for a moment. */
  private duck(at: number, secs: number): void {
    if (!this.playing) return;
    this.band.gain.cancelScheduledValues(at);
    this.band.gain.setTargetAtTime(this.level * 0.55, at, 0.03);
    this.band.gain.setTargetAtTime(this.level, at + secs, 0.35);
  }

  /** Between rounds the music sounds as if from the next room. */
  far(on: boolean): void {
    this.tone.frequency.setTargetAtTime(on ? 700 : 5200, this.ctx.currentTime, 0.25);
  }

  /** Write the bars that start before `until` (audio time). Call it often enough. */
  compose(until: number): void {
    if (!this.playing) return;
    // after a pause the clock has run on: pick up from now
    if (this.barAt < this.ctx.currentTime - 0.1) this.barAt = this.ctx.currentTime + 0.05;
    while (this.barAt < until) {
      this.writeBar(this.barAt);
      this.bar++;
      this.barAt += BEAT * 4;
    }
  }

  private writeBar(t0: number): void {
    const bar = this.bar % 16;
    const chord = CHORDS[this.bar % CHORDS.length];
    const late = () => Math.random() * 0.012;
    const e = BEAT / 2;
    // eighths lean a little, like a person would play them
    const at = (i: number) => t0 + i * e + (i % 2 ? e * 0.14 : 0) + late();
    // a new little tune every four bars; its second half repeats with a change
    if (bar % 4 === 0 || !this.motif.length) {
      let p = 3 + Math.floor(Math.random() * 4);
      this.motif = Array.from({ length: 8 }, (_, i) => {
        if (Math.random() > [0.95, 0.3, 0.6, 0.65, 0.5, 0.45, 0.65, 0.3][i]) return null;
        p = Math.max(1, Math.min(9, p + Math.floor(Math.random() * 5) - 2));
        return p;
      });
    }
    this.note('harp', chord.bass, 0.6, at(0), this.band, { pan: -0.15, wet: 0.35 });
    if (Math.random() < 0.7) this.note('harp', chord.bass + 12, 0.28, at(5), this.band, { pan: -0.15, wet: 0.35 });
    chord.pad.forEach((m, i) => this.note('vibes', m, 0.3, at(0) + i * 0.03, this.band, { pan: -0.35 + i * 0.35, wet: 0.7 }));
    // the last four of sixteen bars breathe
    const rest = bar >= 12 && this.heat < 0.3;
    if (!rest || bar % 2 === 0) this.motif.forEach((p, i) => {
      if (p === null || (rest && i > 3)) return;
      const q = bar % 4 === 3 && i > 4 ? p - 1 : p;
      this.note('marimba', step(q), 0.3 + (i % 4 ? 0 : 0.08) + Math.random() * 0.05, at(i), this.band, { pan: 0.25, wet: 0.5 });
      if (this.heat > 0.5 && i % 4 === 0) this.note('chime', step(q) + 12, 0.08, at(i), this.band, { pan: 0.4, wet: 0.7 });
    });
    if (this.heat > 0.2) for (let i = 0; i < 8; i++) {
      this.play(i % 2 ? 'shaker1' : 'shaker0', 1 + Math.random() * 0.05, (i % 4 === 2 ? 0.2 : 0.1) * (0.6 + 0.6 * this.heat), at(i), this.band, { pan: -0.4, wet: 0.1 });
    }
    if (this.heat > 0.45) for (const i of [0, 3, 6]) this.play('log1', hz(chord.bass) / 78, 0.16, at(i), this.band, { pan: 0.1, wet: 0.15 });
  }
}

/** Well under the effects: about 13 dB quieter than a burst. */
const MUSIC = 0.161;
const BEAT = 60 / 92;
const CHORDS = [
  { bass: 48, pad: [64, 67, 74] }, // C
  { bass: 45, pad: [60, 67, 76] }, // Am7
  { bass: 53, pad: [60, 64, 69] }, // Fmaj7
  { bass: 43, pad: [59, 62, 69] }, // G
  { bass: 48, pad: [64, 67, 74] }, // C
  { bass: 52, pad: [59, 67, 74] }, // Em7
  { bass: 53, pad: [57, 64, 72] }, // Fmaj7
  { bass: 43, pad: [60, 62, 67] }, // Gsus4
];

// ---- in the page

const flag = (k: string) => localStorage.getItem(k) === '1';
let muted = flag('sheqil.muted');
let noMusic = flag('sheqil.hizli.nomusic');
let live: AudioContext | null = null;
let mixer: Mixer | null = null;
let heat = 0;
let away = false;

async function load(m: Mixer, ctx: AudioContext): Promise<void> {
  await Promise.all(CLIPS.map(async (name) => {
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}sounds/hizli/${name}.mp3`);
      if (!r.ok) return;
      const data = await r.arrayBuffer();
      // old Safari only has the callback form
      m.add(name, await new Promise<AudioBuffer>((ok, no) => void ctx.decodeAudioData(data, ok, no)));
    } catch { /* the game goes on without this clip */ }
  }));
  m.music(!muted && !noMusic);
}

/** Browsers allow sound only from a tap on: everything starts here. */
function wake(): void {
  if (muted) return;
  if (!live) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return;
    live = new C();
    mixer = new Mixer(live);
    mixer.heat = heat;
    mixer.far(away);
    void load(mixer, live);
    setInterval(() => { if (live!.state === 'running') mixer!.compose(live!.currentTime + 1.5); }, 400);
  }
  // iOS calls it "interrupted" after a phone call
  if (live.state !== 'running' && !document.hidden) void live.resume();
}
if (typeof window !== 'undefined') {
  for (const e of ['pointerdown', 'pointerup', 'keydown']) window.addEventListener(e, wake, { capture: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) void live?.suspend(); else if (live && !muted) void live.resume(); });
}

/** Trouble with sound must never reach the game. */
const on = (f: (m: Mixer) => void) => {
  if (muted || !mixer) return;
  try { f(mixer); } catch (e) { console.warn('sound', e); }
};
export const sound = {
  place: (size: number, pan: number) => on((m) => m.place(size, pan)),
  turn: (count: number) => on((m) => m.turn(count)),
  tap: () => on((m) => m.tap()),
  go: () => on((m) => m.go()),
  whole: () => on((m) => m.whole()),
  /** `delay`: seconds until the tiles break on screen. */
  burst: (streak: number, tiles: number, level: number, pan: number, delay: number) => on((m) => m.burst(streak, tiles, level, pan, m.ctx.currentTime + delay)),
  celebrate: () => on((m) => m.celebrate()),
  over: () => on((m) => m.over()),
  setHeat(h: number): void { heat = h; if (mixer) mixer.heat = h; },
  far(f: boolean): void { away = f; mixer?.far(f); },
  isMuted: () => muted,
  hasMusic: () => !noMusic,
  toggle(): void {
    muted = !muted;
    localStorage.setItem('sheqil.muted', muted ? '1' : '0');
    if (muted) void live?.suspend(); else { wake(); mixer?.music(!noMusic); }
  },
  toggleMusic(): void {
    noMusic = !noMusic;
    localStorage.setItem('sheqil.hizli.nomusic', noMusic ? '1' : '0');
    if (!muted) mixer?.music(!noMusic);
  },
};
