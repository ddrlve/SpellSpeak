/**
 * "Dengar suaramu": plays the player's own reading back, so they can hear
 * which word came out unclear. The clip lives in memory only.
 */
import { CLIP_RATE, trimSilence } from "../audio/clip";
import { playback } from "../audio/playback";
import { h, icon } from "./dom";

/**
 * A pill button for the transcript panel, or null when the turn has no voice in
 * it. `onPlay` runs each time the player starts the clip.
 */
export function voiceButton(audio: Float32Array, onPlay?: () => void, label = "Dengar suaramu"): HTMLButtonElement | null {
  const clip = trimSilence(audio);
  if (clip.length < CLIP_RATE * 0.25) return null;
  const seconds = clip.length / CLIP_RATE;
  const text = h("span.vb-label", {}, label);
  const btn: HTMLButtonElement = h(
    "button.voice-btn",
    { type: "button", "aria-pressed": "false" },
    h("span.vb-icon", { "aria-hidden": "true" }, icon("speaker"), icon("pause")),
    text,
    h("span.vb-time", {}, `${seconds.toFixed(1)} dtk`),
  );
  const set = (playing: boolean) => {
    // The label stays the same so the pill never changes width; the icon and the fill show the state.
    btn.setAttribute("aria-pressed", String(playing));
    btn.setAttribute("aria-label", playing ? `Berhenti: ${label}` : label);
    if (!playing) btn.style.setProperty("--p", "0");
  };
  btn.addEventListener("click", () => {
    if (btn.getAttribute("aria-pressed") === "true") return playback.stop();
    set(true);
    onPlay?.();
    playback.play(clip, {
      progress: (p) => btn.style.setProperty("--p", p.toFixed(3)),
      end: () => set(false),
    });
  });
  return btn;
}

/** A small round play button for a row in a list (the run summary). */
export function voiceIcon(audio: Float32Array, name: string): HTMLButtonElement | null {
  const clip = trimSilence(audio);
  if (clip.length < CLIP_RATE * 0.25) return null;
  const btn: HTMLButtonElement = h(
    "button.voice-dot",
    { type: "button", "aria-pressed": "false", "aria-label": `Dengar suaramu: ${name}` },
    icon("speaker"),
    icon("pause"),
  );
  btn.addEventListener("click", () => {
    if (btn.getAttribute("aria-pressed") === "true") return playback.stop();
    btn.setAttribute("aria-pressed", "true");
    playback.play(clip, {
      progress: (p) => btn.style.setProperty("--p", p.toFixed(3)),
      end: () => {
        btn.setAttribute("aria-pressed", "false");
        btn.style.setProperty("--p", "0");
      },
    });
  });
  return btn;
}
