import { app } from "../app";
import { CHAPTERS, type Chapter, type Scroll } from "../game/content";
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

interface SpellCard {
  el: HTMLElement;
  flip(to: boolean): void;
}

/**
 * One spell as a card that turns over: name, kind and stars on the front, the
 * sentence on the back with a button to practise it. A spell stays locked (it
 * does not turn) until its level was played to the end once.
 */
function spellCard(s: Scroll, i: number, open: boolean, all: SpellCard[]): SpellCard {
  const front = h(
    "button.sc-face.sc-front",
    {
      type: "button",
      "aria-expanded": "false",
      "aria-disabled": open ? undefined : "true",
      title: open ? undefined : "Selesaikan level ini sekali dulu",
    },
    h("span.scroll-num", { "aria-hidden": "true", dataset: { element: s.spell.element } }, String(i + 1)),
    h("span.scroll-text", {}, h("span.spell-name", {}, s.spell.name, h("span.spell-kind", { dataset: { kind: s.spell.kind } }, KIND_LABEL[s.spell.kind]))),
    open ? stars(progress.stars(s.id)) : h("span.scroll-lock", { role: "img", "aria-label": "Terkunci" }, icon("lock")),
  );
  const turn = h("button.sc-turn", { type: "button", "aria-label": `Balik kartu ${s.spell.name}` }, h("span.spell-line", { lang: "en" }, s.text));
  const play = h("button.sc-play", { type: "button", "aria-label": `Latih ${s.spell.name}` }, icon("play"));
  const back = h("div.sc-face.sc-back", {}, turn, play);
  const el = h("div.spell-card", { dataset: { flipped: "false", locked: String(!open), element: s.spell.element } }, h("div.sc-inner", {}, front, back));
  // Only the visible face takes taps and focus.
  back.inert = true;

  const self: SpellCard = {
    el,
    flip(to) {
      if (el.dataset.flipped === String(to)) return;
      el.dataset.flipped = String(to);
      front.inert = to;
      back.inert = !to;
      front.setAttribute("aria-expanded", String(to));
      sfx.flip();
    },
  };
  front.addEventListener("click", () => {
    if (!open) {
      sfx.locked();
      el.classList.remove("nudge");
      void el.offsetWidth;
      el.classList.add("nudge");
      return;
    }
    // One open card at a time keeps the list calm.
    for (const other of all) if (other !== self) other.flip(false);
    self.flip(true);
    play.focus({ preventScroll: true });
  });
  turn.addEventListener("click", () => {
    self.flip(false);
    front.focus({ preventScroll: true });
  });
  play.addEventListener("click", () => {
    sfx.tap();
    app.show((r) => readingScreen(r, s.id));
  });
  el.addEventListener("animationend", (e) => e.animationName === "card-nudge" && el.classList.remove("nudge"));
  return self;
}

export function mapScreen(root: HTMLElement): void {
  app.stage.setMode("map");
  app.stage.setCompanions(progress.freedFriends());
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
    const cards: SpellCard[] = [];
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
            ? "Ketuk kartu untuk melihat kalimatnya, lalu latih sendiri. Bintang dari latihan ikut dihitung untuk membuka level berikutnya."
            : "Terbuka setelah kamu menyelesaikan level ini sekali.",
        ),
      ),
      h(
        "ul.scroll-list",
        {},
        ...ch.scrolls.map((s, i) => {
          const card = spellCard(s, i, progress.canPractice(ch.id, s.id), cards);
          cards.push(card);
          return h("li", { style: `--i:${i}` }, card.el);
        }),
      ),
    );
  };

  const select = (i: number) => {
    selected = i;
    app.stage.setMood(CHAPTERS[i].id);
    trail.querySelectorAll(".chapter-card").forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
    renderDetail(CHAPTERS[i]);
  };

  // The player opens a level that has enough stars with a tap: the lock breaks, then the level is selected.
  const unlock = (i: number, btn: HTMLButtonElement) => {
    if (btn.dataset.state !== "ready") return;
    btn.dataset.state = "unlocking";
    sfx.win();
    app.stage.cheer();
    progress.open(i);
    window.setTimeout(() => {
      const fresh = card(i);
      fresh.classList.add("just-opened");
      btn.replaceWith(fresh);
      select(i);
    }, 1100);
  };

  const card = (i: number): HTMLButtonElement => {
    const ch = CHAPTERS[i];
    const open = progress.isUnlocked(i);
    const ready = progress.readyToOpen(i);
    const { got, max } = progress.chapterStars(ch.id);
    const art = h(
      "span.card-art",
      { dataset: { mood: ch.id }, "aria-hidden": "true" },
      h("img", { src: `${import.meta.env.BASE_URL}assets/ghoul_${ch.ghouls[0]}.png`, alt: "", loading: "lazy" }),
      open ? null : h("span.card-lock", {}, icon("lock")),
    );
    let meta: HTMLElement;
    if (open) meta = h("span", {}, icon("star"), ` ${got} dari ${max}`);
    else if (ready) meta = h("span.ready-text", {}, "Siap dibuka! Ketuk");
    else {
      const prev = CHAPTERS[i - 1];
      const need = progress.starsNeeded(i - 1);
      const have = progress.chapterStars(prev.id).got;
      meta = h("span", {}, icon("lock"), ` ${Math.min(have, need)}/${need} bintang di Level ${prev.level}`);
    }
    const btn: HTMLButtonElement = h(
      "button.chapter-card",
      {
        type: "button",
        disabled: !open && !ready,
        dataset: { state: open ? "open" : ready ? "ready" : "locked" },
        "aria-pressed": String(i === selected),
        "aria-label": ready ? `${ch.title}: siap dibuka, ketuk untuk membuka` : undefined,
        onclick: () => {
          sfx.tap();
          if (btn.dataset.state === "ready") return unlock(i, btn);
          if (btn.dataset.state === "open") select(i);
        },
      },
      art,
      h("span.card-name", {}, ch.title),
      h("span.card-meta", {}, meta),
    );
    return btn;
  };

  CHAPTERS.forEach((_, i) => trail.append(h("li", {}, card(i))));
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
