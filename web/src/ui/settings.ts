/** Settings: participant code and data export for user testing, sound, privacy. */
import { app } from "../app";
import { progress } from "../game/progress";
import { h, icon } from "./dom";

export function openSettings(): void {
  const code = h("input#participant", {
    type: "text",
    value: progress.participant,
    maxlength: 12,
    placeholder: "contoh: P03",
    autocomplete: "off",
    spellcheck: false,
  });
  code.addEventListener("change", () => (progress.participant = code.value));
  const mute = h("input#mute", { type: "checkbox", checked: progress.muted });
  mute.addEventListener("change", () => (progress.muted = mute.checked));

  const download = () => {
    progress.participant = code.value;
    const data = progress.exportJson({
      model: "sherpa-onnx-streaming-zipformer-en-2023-06-26 (int8 encoder and joiner)",
      threads: app.model.threads,
      modelLoadMs: Math.round(app.model.loadMs),
      crossOriginIsolated: self.crossOriginIsolated,
      userAgent: navigator.userAgent,
    });
    const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
    const a = h("a", { href: url, download: `spellspeak-${progress.participant || "data"}.json` });
    a.click();
    URL.revokeObjectURL(url);
  };

  const dlg = h(
    "dialog.settings",
    { "aria-labelledby": "settings-title" },
    h("h2#settings-title", {}, "Pengaturan"),
    h("label.field", { for: "participant" }, h("span", {}, "Kode peserta uji coba"), code),
    h("p.field-help", {}, "Isi hanya jika kamu peserta uji coba. Pakai kode dari tim, jangan nama asli."),
    h(
      "button.btn.btn-quiet",
      { type: "button", onclick: download, disabled: progress.attemptCount() === 0 },
      icon("download"),
      `Unduh data latihan (${progress.attemptCount()} percobaan)`,
    ),
    h("p.field-help", {}, "File berisi teks yang terdengar, WER, dan jeda tiap percobaan. Tidak ada rekaman suara."),
    h("label.check", { for: "mute" }, mute, h("span", {}, "Matikan suara efek")),
    h("p.field-help", {}, "Pengenalan suara berjalan di perangkat ini. Model diunduh sekali dari Hugging Face, lalu tersimpan di browser."),
    h("button.btn.btn-ghost.dialog-close", { type: "button", onclick: () => dlg.close() }, "Tutup"),
  );
  dlg.addEventListener("close", () => {
    progress.participant = code.value;
    dlg.remove();
  });
  document.body.append(dlg);
  dlg.showModal();
}
