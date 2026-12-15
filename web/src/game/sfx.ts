/**
 * Sound effects, all synthesised with Web Audio (no audio files, so no licences
 * and nothing to download). Every effect is quiet and goes through one soft
 * limiter.
 *
 * Rule for the live ASR: while the mic is open only the word chime may play
 * (see micOpen). Everything else waits until the turn has ended, so the game
 * never talks into its own microphone.
 */
import { FIZZLE, type Element, type SpellId } from "./spells";
import { progress } from "./progress";

let ctx: AudioContext | null = null;
let out: AudioNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let micIsOpen = false;
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];

/** Gets the context (made on first use, after a tap). `always`: plays even while the mic is open. */
function audio(always = false): AudioContext | null {
  if (progress.muted) return null;
  if (micIsOpen && !always) return null;
  if (!ctx) {
    ctx = new AudioContext();
    // One limiter so layered effects never clip, even on a small phone speaker.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 6;
    const master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(comp).connect(ctx.destination);
    out = master;
  }
  void ctx.resume();
  return ctx;
}

interface ToneOpts {
  type?: OscillatorType;
  /** Glide to this frequency over the length of the tone. */
  to?: number;
  /** Seconds to reach full gain. */
  attack?: number;
  always?: boolean;
}

function tone(freq: number, at: number, len: number, gain: number, o: ToneOpts = {}): void {
  const c = audio(o.always);
  if (!c || !out) return;
  const t0 = c.currentTime + at;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(freq, t0);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(o.to, 1), t0 + len);
  const attack = Math.min(o.attack ?? 0.012, len * 0.9);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
  osc.connect(g).connect(out);
  osc.start(t0);
  osc.stop(t0 + len + 0.05);
}

interface NoiseOpts {
  filter?: BiquadFilterType;
  from?: number;
  to?: number;
  q?: number;
  attack?: number;
}

/** A burst of filtered noise; the filter sweeps from `from` to `to` Hz. */
function noise(at: number, len: number, gain: number, o: NoiseOpts = {}): void {
  const c = audio();
  if (!c || !out) return;
  noiseBuf ??= (() => {
    const b = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  })();
  const t0 = c.currentTime + at;
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const f = c.createBiquadFilter();
  f.type = o.filter ?? "bandpass";
  f.frequency.setValueAtTime(o.from ?? 1000, t0);
  if (o.to) f.frequency.exponentialRampToValueAtTime(Math.max(o.to, 1), t0 + len);
  f.Q.value = o.q ?? 0.8;
  const g = c.createGain();
  const attack = Math.min(o.attack ?? 0.01, len * 0.9);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
  src.connect(f).connect(g).connect(out);
  src.start(t0, Math.random());
  src.stop(t0 + len + 0.05);
}

const note = (step: number) => 523.25 * Math.pow(2, step / 12);

/** Seconds after release at which each spell lands its main hit (matches the 3D effect timing). */
const PEAK: Record<SpellId, number> = {
  fire_burn: 0.55,
  three_flames: 0.7,
  golden_sun: 1.3,
  thunder_strike: 0.55,
  crown_break: 0.5,
  world_of_thunder: 1.1,
  stones_crush: 1.15,
  roots_bind: 1.25,
  whirlpool: 1.2,
  throw_back: 0.6,
  stones_wall: 0.75,
  wind_gust: 0.7,
  roots_lift: 0.75,
  flames_dome: 0.75,
};

/** One sound per element: a build up, then the hit at `peak` seconds. `k` scales the loudness (0 to 1). */
const ELEMENT: Record<Element, (peak: number, k: number) => void> = {
  fire(peak, k) {
    noise(0, peak, 0.05 * k, { filter: "bandpass", from: 400, to: 2200, q: 0.9, attack: peak * 0.7 });
    for (let i = 0; i < 6; i++) noise(peak + 0.04 + i * 0.07, 0.05, 0.03 * k, { filter: "highpass", from: 3000, q: 0.5 });
    noise(peak, 0.45, 0.06 * k, { filter: "lowpass", from: 1400, to: 260, q: 0.7 });
    tone(130, peak, 0.35, 0.06 * k, { type: "triangle", to: 55 });
  },
  sun(peak, k) {
    [0, 4, 7, 12].forEach((s, i) => tone(note(s - 7), peak * 0.2 + i * 0.12, peak * 0.8, 0.022 * k, { attack: 0.08 }));
    tone(note(12), peak, 1.1, 0.045 * k, { attack: 0.02 });
    tone(note(19), peak + 0.03, 0.9, 0.025 * k, { type: "triangle" });
    noise(peak, 0.5, 0.012 * k, { filter: "highpass", from: 6000, q: 0.4 });
  },
  thunder(peak, k) {
    tone(900, peak - 0.12, 0.14, 0.03 * k, { type: "sawtooth", to: 3200, attack: 0.1 });
    noise(peak, 0.06, 0.09 * k, { filter: "highpass", from: 1500, q: 0.4, attack: 0.002 });
    tone(1400, peak, 0.22, 0.05 * k, { type: "sawtooth", to: 70, attack: 0.002 });
    noise(peak + 0.04, 0.9, 0.08 * k, { filter: "lowpass", from: 420, to: 70, q: 0.7, attack: 0.05 });
  },
  earth(peak, k) {
    noise(0, peak, 0.03 * k, { filter: "lowpass", from: 150, to: 500, q: 0.8, attack: peak * 0.8 });
    tone(95, peak, 0.5, 0.11 * k, { to: 38, attack: 0.004 });
    noise(peak, 0.4, 0.07 * k, { filter: "lowpass", from: 900, to: 160, q: 0.8, attack: 0.004 });
    for (let i = 0; i < 4; i++) tone(210 + i * 40, peak + 0.12 + i * 0.07, 0.07, 0.025 * k, { type: "square", to: 120 });
  },
  roots(peak, k) {
    noise(0, peak, 0.03 * k, { filter: "bandpass", from: 1800, to: 900, q: 2.4, attack: peak * 0.7 });
    tone(62, peak * 0.4, peak * 0.9, 0.04 * k, { type: "sawtooth", to: 118, attack: 0.1 });
    tone(150, peak, 0.35, 0.05 * k, { type: "triangle", to: 80 });
    noise(peak, 0.3, 0.04 * k, { filter: "lowpass", from: 700, to: 200, q: 0.7 });
  },
  water(peak, k) {
    noise(0, peak + 0.3, 0.05 * k, { filter: "bandpass", from: 300, to: 1400, q: 1.6, attack: peak * 0.8 });
    for (let i = 0; i < 5; i++) tone(380 + i * 90, peak * 0.3 + i * 0.13, 0.13, 0.03 * k, { to: 900 + i * 200 });
    noise(peak, 0.55, 0.06 * k, { filter: "lowpass", from: 1800, to: 240, q: 0.8 });
    tone(110, peak, 0.4, 0.07 * k, { to: 48 });
  },
  wind(peak, k) {
    noise(0, peak + 0.4, 0.07 * k, { filter: "bandpass", from: 500, to: 1500, q: 1.1, attack: peak * 0.9 });
    noise(peak, 0.55, 0.05 * k, { filter: "bandpass", from: 1500, to: 300, q: 1.2 });
    tone(220, peak, 0.3, 0.03 * k, { type: "triangle", to: 90 });
  },
};

export const sfx = {
  /** Rising chime, one step higher for each word lit in the same reading. The one sound that may play while the mic is open. */
  word(index: number): void {
    const f = note(SCALE[Math.min(index, SCALE.length - 1)]);
    tone(f, 0, 0.35, 0.05, { always: true });
    tone(f * 2, 0.01, 0.2, 0.015, { type: "triangle", always: true });
  },
  /** The listen turn opens or closes the mic: while it is open nothing but the word chime plays. */
  micOpen(open: boolean): void {
    micIsOpen = open;
  },
  soft(): void {
    tone(note(-5), 0, 0.25, 0.035, { type: "triangle" });
  },
  win(): void {
    [0, 4, 7, 12].forEach((s, i) => tone(note(s), i * 0.09, 0.5, 0.05));
  },
  tap(): void {
    tone(note(7), 0, 0.08, 0.02, { type: "triangle" });
  },

  /** A spell is released at this strength (0 to 1). Below the fizzle line it only sputters. */
  spell(id: SpellId, element: Element, power: number): void {
    if (power < FIZZLE) {
      noise(0, 0.28, 0.035, { filter: "bandpass", from: 1400, to: 300, q: 1.4 });
      tone(240, 0, 0.25, 0.025, { type: "triangle", to: 90 });
      return;
    }
    // A weak spell is quieter; a full one is at full level.
    ELEMENT[element](PEAK[id], 0.55 + 0.45 * power);
  },
  /** The attack lands on the ghoul: stronger with more stars. */
  hit(stars: number): void {
    const k = 0.6 + 0.2 * stars;
    tone(170, 0, 0.22, 0.08 * k, { to: 60, attack: 0.004 });
    noise(0, 0.14, 0.05 * k, { filter: "lowpass", from: 1600, to: 300, q: 0.8, attack: 0.003 });
    if (stars >= 2) tone(note(12 + stars), 0.05, 0.3, 0.025, { type: "triangle" });
  },
  /** The ghoul dissolves into light. */
  banish(): void {
    noise(0, 0.9, 0.035, { filter: "bandpass", from: 2400, to: 500, q: 1.2, attack: 0.05 });
    [12, 16, 19, 24].forEach((s, i) => tone(note(s), 0.1 + i * 0.1, 0.5, 0.028, { attack: 0.02 }));
    tone(note(0), 0.05, 0.9, 0.04, { to: note(12), attack: 0.2 });
  },
  /** The witch lost and dissolves into sparks: a soft, falling sparkle. */
  vanish(): void {
    noise(0, 1.0, 0.03, { filter: "bandpass", from: 3200, to: 600, q: 1.1, attack: 0.06 });
    [24, 19, 16, 12, 7].forEach((s, i) => tone(note(s), i * 0.11, 0.55, 0.026, { attack: 0.015 }));
    tone(note(0), 0, 1.1, 0.035, { type: "triangle", to: note(-12), attack: 0.15 });
  },
  /** The ghoul lunges at the witch. */
  lunge(): void {
    noise(0, 0.32, 0.055, { filter: "bandpass", from: 250, to: 1500, q: 1.1, attack: 0.18 });
    tone(150, 0, 0.3, 0.03, { type: "sawtooth", to: 320, attack: 0.15 });
  },
  /** The witch is hurt. */
  hurt(): void {
    tone(150, 0, 0.26, 0.1, { to: 52, attack: 0.004 });
    noise(0, 0.1, 0.06, { filter: "lowpass", from: 1200, to: 250, attack: 0.003 });
    tone(420, 0.03, 0.24, 0.04, { type: "triangle", to: 190 });
  },
  /** A shield held: bright glassy ring. */
  shield(): void {
    tone(note(19), 0, 0.5, 0.04);
    tone(note(24), 0.04, 0.45, 0.03, { type: "triangle" });
    tone(note(28), 0.08, 0.4, 0.02);
  },
  /** A spell card turns over (the swish, then the card lands). */
  flip(): void {
    noise(0, 0.13, 0.04, { filter: "bandpass", from: 1400, to: 3600, q: 0.9, attack: 0.03 });
    tone(note(5), 0.12, 0.06, 0.015, { type: "triangle" });
  },
  /** A locked card does not open. */
  locked(): void {
    tone(note(-3), 0, 0.12, 0.035, { type: "triangle", to: note(-8) });
    tone(note(-8), 0.07, 0.14, 0.03, { type: "triangle" });
  },
  /** A small panel opens (up) or closes (down). */
  pop(open: boolean): void {
    tone(open ? note(2) : note(9), 0, 0.09, 0.025, { type: "triangle", to: open ? note(9) : note(2) });
  },
};
