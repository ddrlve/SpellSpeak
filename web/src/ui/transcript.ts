/**
 * The full transcript of what the local ASR heard, kept out of the way: a small
 * round icon in the corner of the sheet opens a panel just under the header
 * (it grows from the icon's corner) and the same icon hides it again. The
 * choice is remembered, so it stays as the player left it from one spell to the
 * next. The text is display only; it never scores or ends a turn.
 */
import { progress } from "../game/progress";
import { sfx } from "../game/sfx";
import { h, icon } from "./dom";

export interface TranscriptBox {
  /** Round icon button for the corner of the sheet. */
  button: HTMLButtonElement;
  /** The panel; put it under the sheet header. */
  panel: HTMLElement;
  /** Shows the latest text (empty clears it). */
  set(text: string): void;
}

let uid = 0;

export function transcriptBox(): TranscriptBox {
  const id = `transcript-${++uid}`;
  const text = h("p.tr-text", { lang: "en" });
  const panel = h(
    "div.tr-panel",
    { id, role: "region", "aria-label": "Transkrip lengkap" },
    h("div.tr-clip", {}, h("div.tr-card", {}, h("span.tr-label", {}, "Yang terdengar"), text)),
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
    set(value: string) {
      text.textContent = value;
      // The newest words stay in view when the text grows past the panel.
      text.scrollTop = text.scrollHeight;
    },
  };
}
