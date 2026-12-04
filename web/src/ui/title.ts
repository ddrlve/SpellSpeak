import { app } from "../app";
import { CHAPTERS } from "../game/content";
import { progress } from "../game/progress";
import { sfx } from "../game/sfx";
import { followArea } from "./area";
import { h, icon } from "./dom";
import { mapScreen } from "./map";
import { readingScreen } from "./reading";
import { openSettings } from "./settings";

const MB = (n: number) => (n / 1048576).toFixed(0);

/** The first scroll without a star in an open chapter, or null when all are done. */
function nextScroll(): { chapterTitle: string; id: string; number: number } | null {
  for (let c = 0; c < CHAPTERS.length; c++) {
    if (!progress.isUnlocked(c)) break;
    const i = CHAPTERS[c].scrolls.findIndex((s) => progress.stars(s.id) === 0);
    if (i >= 0) return { chapterTitle: CHAPTERS[c].title, id: CHAPTERS[c].scrolls[i].id, number: i + 1 };
  }
  return null;
}

export function titleScreen(root: HTMLElement): () => void {
  app.stage.setMode("title");
  app.stage.setMood("dusk");

  const played = progress.attemptCount() > 0 || CHAPTERS.some((c) => c.scrolls.some((sc) => progress.stars(sc.id) > 0));
  const next = nextScroll();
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
      if (target === "next" && next) app.show((r) => readingScreen(r, next.id));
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
  primary.append(played && next ? "Lanjutkan" : played ? "Pilih mantra" : "Mulai bertualang");
  primary.addEventListener("click", () => go(played && next ? "next" : played ? "map" : "next", primary));
  primary.addEventListener("pointerenter", () => app.stage.cheer());
  const secondary = played && next ? h("button.btn.btn-quiet", { type: "button" }, "Pilih bab") : null;
  secondary?.addEventListener("click", () => go("map", secondary));

  const heroSpace = h("div.hero-space", { "aria-hidden": "true" });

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
      h("img.logo", { src: `${import.meta.env.BASE_URL}assets/title.png`, alt: "SpellSpeak", width: 766, height: 220 }),
      h("p.tagline", {}, "Baca mantra dalam bahasa Inggris. Setiap kata yang terdengar jelas menjadi sihir."),
      heroSpace,
      h(
        "div.title-actions",
        {},
        primary,
        secondary,
        played && next ? h("p.continue-note", {}, `${next.chapterTitle}, mantra ${next.number}`) : null,
        err,
      ),
      played
        ? null
        : h(
            "ol.how",
            { "aria-label": "Cara main" },
            h("li", {}, icon("mic"), h("span", {}, "Tekan ", h("b", {}, "Mulai baca"))),
            h("li", {}, icon("speaker"), h("span", {}, "Baca mantra dengan suara jelas")),
            h("li", {}, icon("star"), h("span", {}, "Kata yang jelas menyala jadi sihir")),
          ),
      h(
        "div.title-foot",
        {},
        loader,
        h("p.pill.privacy", { title: "Pengenalan suara berjalan di perangkat ini" }, icon("lock"), "Suara tidak dikirim ke server"),
      ),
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
  return () => {
    off();
    offArea();
  };
}
