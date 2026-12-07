import { app } from "../app";
import { CHAPTERS, type Chapter } from "../game/content";
import { KIND_LABEL } from "../game/spells";
import { progress } from "../game/progress";
import { sfx } from "../game/sfx";
import { clear, h, icon } from "./dom";
import { readingScreen } from "./reading";
import { runScreen } from "./run";
import { openSettings } from "./settings";
import { titleScreen } from "./title";

let selected = 0;

/** The chapter shown when the map opens next. */
export function selectChapter(chapterIndex: number): void {
  selected = chapterIndex;
}

export function stars(n: number, max = 3, label = true): HTMLElement {
  const el = h("span.stars", label ? { role: "img", "aria-label": `${n} dari ${max} bintang` } : { "aria-hidden": "true" });
  for (let i = 0; i < max; i++) {
    const s = icon("star");
    if (i < n) s.classList.add("on");
    el.append(s);
  }
  return el;
}

export function mapScreen(root: HTMLElement): void {
  app.stage.setMode("map");
  const firstLocked = CHAPTERS.findIndex((_, i) => !progress.isUnlocked(i));
  const lastOpen = firstLocked < 0 ? CHAPTERS.length - 1 : firstLocked - 1;
  if (!progress.isUnlocked(selected)) selected = lastOpen;
  app.stage.setMood(CHAPTERS[selected].id);

  const streak = progress.streak();
  const detail = h("div.chapter-detail");
  const trail = h("ol.chapters", { "aria-label": "Level" });

  const renderDetail = (ch: Chapter) => {
    clear(detail);
    const index = CHAPTERS.indexOf(ch);
    const done = progress.runDone(ch.id);
    const best = progress.bestRun(ch.id);
    // The level is played as one run first; single spells open for perfecting after that.
    const playBtn = h(
      "button.btn.btn-primary.btn-run",
      {
        type: "button",
        onclick: () => {
          sfx.tap();
          app.stage.cheer();
          app.show((r) => runScreen(r, index));
        },
      },
      icon("play"),
      done ? "Main lagi" : "Mainkan level",
    );
    detail.append(
      h("p.chapter-place", {}, ch.place),
      h("h2.chapter-title", {}, ch.title),
      h("p.chapter-sound", {}, ch.blurb, " Efek tiap mantra sama di semua level."),
      h(
        "div.run-cta",
        {},
        playBtn,
        best
          ? h("p.run-best", {}, "Terbaik ", stars(best.stars), ` ${best.banished} hantu dikalahkan`)
          : h("p.run-best", {}, `${ch.scrolls.length} mantra tanpa jeda melawan barisan hantu.`),
      ),
      h(
        "div.list-head",
        {},
        h("h3.list-title", {}, "Sempurnakan mantra"),
        h(
          "p.list-note",
          {},
          done
            ? "Pilih mantra berbintang untuk dilatih sendiri. Mantra tanpa bintang terbuka setelah dapat bintang di level."
            : "Terbuka setelah kamu menyelesaikan level ini sekali.",
        ),
      ),
      h(
        "ul.scroll-list",
        {},
        ...ch.scrolls.map((s, i) => {
          const open = progress.canPractice(ch.id, s.id);
          return h(
            "li",
            {},
            h(
              "button.scroll-item",
              {
                type: "button",
                disabled: !open,
                title: open ? undefined : done ? "Dapatkan 1 bintang untuk mantra ini di level" : "Selesaikan level ini sekali dulu",
                onclick: () => {
                  sfx.tap();
                  app.show((r) => readingScreen(r, s.id));
                },
              },
              h("span.scroll-num", { "aria-hidden": "true", dataset: { element: s.spell.element } }, String(i + 1)),
              h(
                "span.scroll-text",
                {},
                h("span.spell-name", {}, s.spell.name, h("span.spell-kind", { dataset: { kind: s.spell.kind } }, KIND_LABEL[s.spell.kind])),
                h("span.spell-line", { lang: "en" }, s.text),
              ),
              open ? stars(progress.stars(s.id)) : h("span.scroll-lock", { role: "img", "aria-label": "Terkunci" }, icon("lock")),
            ),
          );
        }),
      ),
    );
  };

  CHAPTERS.forEach((ch, i) => {
    const open = progress.isUnlocked(i);
    const { got, max } = progress.chapterStars(ch.id);
    const art = h(
      "span.card-art",
      { dataset: { mood: ch.id }, "aria-hidden": "true" },
      h("img", { src: `${import.meta.env.BASE_URL}assets/ghoul_${ch.ghouls[0]}.png`, alt: "", loading: "lazy" }),
    );
    const btn = h(
      "button.chapter-card",
      {
        type: "button",
        disabled: !open,
        "aria-pressed": String(i === selected),
        onclick: () => {
          selected = i;
          sfx.tap();
          app.stage.setMood(ch.id);
          trail.querySelectorAll(".chapter-card").forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
          renderDetail(ch);
        },
      },
      art,
      h("span.card-name", {}, ch.title),
      h("span.card-meta", {}, open ? h("span", {}, icon("star"), ` ${got} dari ${max}`) : h("span", {}, icon("lock"), " Selesaikan level sebelumnya")),
    );
    trail.append(h("li", {}, btn));
  });
  renderDetail(CHAPTERS[selected]);

  root.append(
    h(
      "section.map",
      { "aria-label": "Peta petualangan" },
      h(
        "header.topbar",
        {},
        h("button.btn.btn-ghost", { type: "button", onclick: () => app.show(titleScreen) }, icon("back"), "Judul"),
        h(
          "p.streak",
          { title: "Hari berturut-turut kamu membaca" },
          icon("flame"),
          streak > 0 ? `${streak} hari berturut-turut` : "Mulai rangkaian harianmu hari ini",
        ),
        h("button.btn.btn-ghost", { type: "button", onclick: openSettings, "aria-label": "Pengaturan" }, icon("gear")),
      ),
      h("div.map-body", {}, trail, detail),
    ),
  );
}
