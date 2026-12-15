/** Information: how to play, privacy and the state of the speech model. Opened from the title screen. */
import { app } from "../app";
import { h } from "./dom";

export function openInfo(): void {
  const m = app.model;
  const state =
    m.status === "ready"
      ? "Siap dipakai."
      : m.status === "failed"
        ? "Tertidur, belum berhasil diunduh."
        : "Sedang bangun. Tunggu sebentar.";
  const retry =
    m.status === "failed"
      ? h("button.btn.btn-quiet", { type: "button", onclick: () => (app.loadModel(), dlg.close()) }, "Bangunkan lagi")
      : null;

  const dlg = h(
    "dialog.settings.info",
    { "aria-labelledby": "info-title" },
    h("h2#info-title", {}, "Informasi"),
    h("h3", {}, "Cara main"),
    h(
      "ol.info-steps",
      {},
      h("li", {}, "Baca tiap mantra yang muncul, tanpa tombol."),
      h("li", {}, "Kata yang jelas menyala jadi sihir."),
      h("li", {}, "Kalahkan hantu sampai level selesai."),
    ),
    h("h3", {}, "Privasi"),
    h("p", {}, "Suara tidak dikirim ke server. Pengenalan suara berjalan di perangkat ini."),
    h("h3", {}, "Telinga sihir"),
    h("p", {}, state),
    retry,
    h("button.btn.btn-ghost.dialog-close", { type: "button", onclick: () => dlg.close() }, "Tutup"),
  );
  dlg.addEventListener("close", () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}
