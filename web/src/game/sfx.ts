/** Short synthesised chimes (no audio files). Quiet, so the mic barely hears them. */
import { progress } from "./progress";

let ctx: AudioContext | null = null;
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];

function audio(): AudioContext | null {
  if (progress.muted) return null;
  ctx ??= new AudioContext();
  void ctx.resume();
  return ctx;
}

function tone(freq: number, at: number, len: number, gain: number, type: OscillatorType = "sine"): void {
  const c = audio();
  if (!c) return;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, c.currentTime + at);
  g.gain.linearRampToValueAtTime(gain, c.currentTime + at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + at + len);
  o.connect(g).connect(c.destination);
  o.start(c.currentTime + at);
  o.stop(c.currentTime + at + len + 0.05);
}

const note = (step: number) => 523.25 * Math.pow(2, step / 12);

export const sfx = {
  /** Rising chime, one step higher for each word lit in the same reading. */
  word(index: number): void {
    const f = note(SCALE[Math.min(index, SCALE.length - 1)]);
    tone(f, 0, 0.35, 0.05);
    tone(f * 2, 0.01, 0.2, 0.015, "triangle");
  },
  soft(): void {
    tone(note(-5), 0, 0.25, 0.035, "triangle");
  },
  win(): void {
    [0, 4, 7, 12].forEach((s, i) => tone(note(s), i * 0.09, 0.5, 0.05));
  },
  tap(): void {
    tone(note(7), 0, 0.08, 0.02, "triangle");
  },
};
