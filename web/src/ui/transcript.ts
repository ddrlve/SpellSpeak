/**
 * The full transcript of what the local ASR heard, kept out of the way: a small
 * round icon in the corner of the sheet opens a panel just under the header
 * (it grows from the icon's corner) and the same icon hides it again. The
 * choice is remembered, so it stays as the player left it from one spell to the
 * next. The text is display only; it never scores or ends a turn. After a turn
 * the panel also holds "Dengar suaramu", the player's own reading played back.
 */
import { progress } from "../game/progress";
import { sfx } from "../game/sfx";
import { h, icon } from "./dom";
import { voiceButton } from "./voice";

export interface TranscriptBox {
  /** Round icon button for the corner of the sheet. */
  button: HTMLButtonElement;
  /** The panel; put it under the sheet header. */
  panel: HTMLElement;
  /** Shows the latest text (empty clears it, and the recording with it). */
  set(text: string): void;
  /** The player's voice of the turn that just ended, for the play button. */
  setVoice(audio: Float32Array): void;
  /** The card inside the panel (taps inside it belong to the transcript). */
  card: HTMLElement;
}

export interface TranscriptOptions {
  /** The player started listening to their own recording. */
  onPlay?(): void;
}

let uid = 0;

export function transcriptBox(opts: TranscriptOptions = {}): TranscriptBox {
  const id = `transcript-${++uid}`;
  const text = h("p.tr-text", { lang: "en" });
  const voiceSlot = h("span.tr-voice");
  const card = h("div.tr-card", {}, h("div.tr-head", {}, h("span.tr-label", {}, "Yang terdengar"), voiceSlot), text);
  const panel = h(
    "div.tr-panel",
    { id, role: "region", "aria-label": "Transkrip lengkap" },
    h("div.tr-clip", {}, card),
  );
  const button = h("button.tr-btn", { type: "button", "aria-controls": id }, icon("captions"));

  const apply = (open: boolean) => {
    panel.dataset.open = String(open);
    panel.inert = !open;
    button.setAttribute("aria-expanded", String(open));
    const label = open ? "Sembunyikan transkrip" : "Tampilkan transkrip";
    button.setAttribute("aria-label", label);
    button.title = label;
    button.classList.toggle("on", open);
  };
  button.addEventListener("click", () => {
    const open = panel.dataset.open !== "true";
    progress.showTranscript = open;
    sfx.pop(open);
    apply(open);
  });
  apply(progress.showTranscript);

  return {
    button,
    panel,
    card,
    set(value: string) {
      if (!value) {
        voiceSlot.replaceChildren();
        delete button.dataset.voice;
      }
      text.textContent = value;
      // The newest words stay in view when the text grows past the panel.
      text.scrollTop = text.scrollHeight;
    },
    setVoice(audio: Float32Array) {
      const play = voiceButton(audio, opts.onPlay);
      voiceSlot.replaceChildren(...(play ? [play] : []));
      // A small dot on the closed icon says there is a recording to hear.
      if (play) button.dataset.voice = "true";
      else delete button.dataset.voice;
    },
  };
}
