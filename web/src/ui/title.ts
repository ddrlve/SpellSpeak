import { app } from "../app";
import { CHAPTERS } from "../game/content";
import { progress } from "../game/progress";
import { sfx } from "../game/sfx";
import { followArea } from "./area";
import { h, icon } from "./dom";
import { mapScreen } from "./map";
import { runScreen } from "./run";
import { openSettings } from "./settings";

const MB = (n: number) => (n / 1048576).toFixed(0);

/** The first open level not played to the end, or without enough stars yet; null when all are done or the next one waits to be opened on the map. */
function nextLevel(): number | null {
  for (let c = 0; c < CHAPTERS.length; c++) {
    if (!progress.isUnlocked(c)) break;
    if (!progress.chapterCleared(c)) return c;
  }
  return null;
}

export function titleScreen(root: HTMLElement): () => void {
  app.stage.setMode("title");
  app.stage.setMood("dusk");
  app.stage.setCompanions(progress.freedFriends());

  const played = progress.attemptCount() > 0 || CHAPTERS.some((c) => c.scrolls.some((sc) => progress.stars(sc.id) > 0));
  const next = nextLevel();
  const streak = progress.streak();

  const bar = h("div.load-bar", {}, h("div.load-fill"));
  const status = h("span.load-text");
  // While loading: a thin bar with a short line. When ready: one small pill.
  const loader = h("div.pill.loader", { role: "status" }, h("span.dot"), status, bar);
  const err = h("p.notice", { role: "alert", hidden: true });

  const go = async (target: "next" | "map", btn: HTMLButtonElement) => {
    sfx.tap();
    btn.disabled = true;
    err.hidden = true;
    try {
      await app.source.open();
      app.stage.cheer();
      if (target === "next" && next !== null) app.show((r) => runScreen(r, next));
      else app.show(mapScreen);
    } catch (e) {
      const kind = (e as { kind?: string }).kind;
      err.textContent =
        kind === "no-device"
          ? "Mikrofon tidak ditemukan. Sambungkan mikrofon, lalu coba lagi."
          : kind === "unsupported"
            ? "Browser ini belum bisa merekam mikrofon untuk game. Coba Chrome, Edge, atau Firefox versi baru."
            : "Akses mikrofon ditolak. Izinkan mikrofon lewat ikon gembok di address bar, lalu coba lagi.";
      err.hidden = false;
      btn.disabled = false;
    }
  };

  const primary = h("button.btn.btn-primary.btn-big", { type: "button" });
  const resumable = played && next !== null;
  primary.append(resumable ? "Lanjutkan" : played ? "Pilih level" : "Mulai bertualang");
  primary.addEventListener("click", () => go(resumable ? "next" : played ? "map" : "next", primary));
  primary.addEventListener("pointerenter", () => app.stage.cheer());
  const secondary = resumable ? h("button.btn.btn-quiet", { type: "button" }, "Pilih level") : null;
  secondary?.addEventListener("click", () => go("map", secondary));

  const heroSpace = h("div.hero-space", { "aria-hidden": "true" });
  let logo!: HTMLElement, tagline!: HTMLElement, actions!: HTMLElement, foot!: HTMLElement;

  root.append(
    h(
      "header.topbar.title-bar",
      {},
      h("span"),
      h(
        "div.title-chips",
        {},
        streak > 0 ? h("p.streak", { title: "Hari berturut-turut kamu membaca" }, icon("flame"), `${streak} hari berturut-turut`) : null,
        h("button.btn.btn-ghost", { type: "button", onclick: openSettings, "aria-label": "Pengaturan" }, icon("gear")),
      ),
    ),
    h(
      "section.title",
      { "aria-labelledby": "game-title" },
      h("h1#game-title.visually-hidden", {}, "SpellSpeak"),
      (logo = h("p.logo", { "aria-hidden": "true" }, h("span", {}, "Spell"), h("span", {}, "Speak"))),
      (tagline = h("p.tagline", {}, "Baca mantra dalam bahasa Inggris. Setiap kata yang terdengar jelas menjadi sihir.")),
      heroSpace,
      (actions = h(
        "div.title-actions",
        {},
        primary,
        secondary,
        resumable ? h("p.continue-note", {}, `${CHAPTERS[next].title}, level ${CHAPTERS[next].level}`) : null,
        err,
      )),
      played
        ? null
        : h(
            "ol.how",
            { "aria-label": "Cara main" },
            h("li", {}, icon("mic"), h("span", {}, "Baca tiap mantra yang muncul, tanpa tombol")),
            h("li", {}, icon("star"), h("span", {}, "Kata yang jelas menyala jadi sihir")),
            h("li", {}, icon("bolt"), h("span", {}, "Kalahkan hantu sampai level selesai")),
          ),
      (foot = h(
        "div.title-foot",
        {},
        loader,
        h("p.pill.privacy", { title: "Pengenalan suara berjalan di perangkat ini" }, icon("lock"), "Suara tidak dikirim ke server"),
      )),
    ),
  );

  const off = app.onModel(() => {
    const m = app.model;
    const fill = bar.firstElementChild as HTMLElement;
    const ratio = m.total ? m.loaded / m.total : 0;
    fill.style.transform = `scaleX(${m.status === "ready" ? 1 : ratio})`;
    loader.dataset.state = m.status;
    if (m.status === "ready") status.textContent = "Telinga sihir siap";
    else if (m.status === "failed") {
      status.textContent = "Model gagal dimuat.";
      status.append(" ", h("button.link", { type: "button", onclick: () => app.loadModel() }, "Coba lagi"));
      loader.title = m.error;
    } else {
      status.textContent = m.total ? `Menyiapkan telinga sihir ${MB(m.loaded)} dari ${MB(m.total)} MB` : "Menyiapkan telinga sihir";
      loader.title = "Diunduh sekali saja, lalu tersimpan di browser";
    }
  });
  const offArea = followArea(() => {
    const parent = heroSpace.offsetParent as HTMLElement | null;
    // Only the tall phone layout has a visible space between text and buttons.
    if (!parent || heroSpace.offsetHeight < 60) return null;
    const top = parent.offsetTop + heroSpace.offsetTop;
    return { top, bottom: top + heroSpace.offsetHeight };
  }, [heroSpace, root]);
  // Side-by-side layout: keep the wizard and friends from standing under the text.
  const textParts = [logo, tagline, actions, foot];
  let limitFrame = 0;
  const updateLimit = () => {
    cancelAnimationFrame(limitFrame);
    limitFrame = requestAnimationFrame(() => {
      const left = Math.min(...textParts.map((el) => el.getBoundingClientRect().left));
      app.stage.setCompanionLimit(left > window.innerWidth * 0.3 ? Math.round(left - 12) : null);
    });
  };
  const limitRo = new ResizeObserver(updateLimit);
  textParts.forEach((el) => limitRo.observe(el));
  window.addEventListener("resize", updateLimit);
  updateLimit();
  return () => {
    off();
    offArea();
    cancelAnimationFrame(limitFrame);
    limitRo.disconnect();
    window.removeEventListener("resize", updateLimit);
    app.stage.setCompanionLimit(null);
  };
}
