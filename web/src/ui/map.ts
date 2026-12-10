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
  /** Turns a card that just opened from its locked face to its open face, once. */
  reveal(delay: number): void;
}

/**
 * Spell cards already shown open on the map. A card that is open now but not in
 * here was opened by the last run, so it plays its unlock flip once.
 */
const shownOpen = new Set(CHAPTERS.flatMap((c) => c.scrolls.filter((s) => progress.canPractice(c.id, s.id)).map((s) => s.id)));

/** Length of the unlock flip; the face swaps at its middle, when the card is edge on. */
const REVEAL_MS = 620;

/**
 * One spell as a card that turns over top to bottom: name, kind and stars on
 * the front, the sentence on the back with a button to practise it. A card
 * stays locked (it does not turn) until its spell was read in a run of the level.
 */
function spellCard(s: Scroll, i: number, startOpen: boolean, all: SpellCard[]): SpellCard {
  let open = startOpen;
  const end = () => (open ? stars(progress.stars(s.id)) : h("span.sc-lock", { role: "img", "aria-label": "Terkunci" }, icon("lock")));
  let endEl = end();
  const front = h(
    "button.sc-face.sc-front",
    { type: "button", "aria-expanded": "false" },
    h("span.sc-sigil", { "aria-hidden": "true", dataset: { element: s.spell.element } }, String(i + 1).padStart(2, "0")),
    h("span.sc-title", {}, h("span.sc-name", {}, s.spell.name), h("span.sc-kind", {}, KIND_LABEL[s.spell.kind])),
    endEl,
  );
  const lockState = () => {
    el.dataset.locked = String(!open);
    if (open) {
      front.removeAttribute("aria-disabled");
      front.removeAttribute("title");
    } else {
      front.setAttribute("aria-disabled", "true");
      front.title = "Baca mantra ini di level dulu";
    }
  };
  const turn = h("button.sc-turn", { type: "button", "aria-label": `Balik kartu ${s.spell.name}` }, h("span.sc-line", { lang: "en" }, s.text));
  const play = h("button.sc-play", { type: "button", "aria-label": `Latih ${s.spell.name}` }, icon("play"));
  const back = h("div.sc-face.sc-back", {}, turn, play);
  const el = h("div.spell-card", { dataset: { flipped: "false", element: s.spell.element } }, h("div.sc-inner", {}, front, back));
  lockState();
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
    reveal(delay) {
      window.setTimeout(() => {
        if (!el.isConnected) return;
        el.classList.add("unlocking");
        sfx.flip();
        window.setTimeout(() => {
          open = true;
          const fresh = end();
          endEl.replaceWith(fresh);
          endEl = fresh;
          lockState();
          shownOpen.add(s.id);
        }, REVEAL_MS / 2);
      }, delay);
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
  el.addEventListener("animationend", (e) => {
    if (e.animationName === "card-nudge") el.classList.remove("nudge");
    if (e.animationName === "card-unlock") el.classList.remove("unlocking");
  });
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
    let fresh = 0;
    const opened = ch.scrolls.filter((s) => progress.canPractice(ch.id, s.id)).length;
    detail.dataset.level = ch.id;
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
          opened === 0
            ? "Tiap kartu terbuka begitu mantranya kamu baca di level ini."
            : opened < ch.scrolls.length
              ? `${opened} dari ${ch.scrolls.length} kartu terbuka. Ketuk kartu untuk melihat kalimatnya, lalu latih sendiri.`
              : "Ketuk kartu untuk melihat kalimatnya, lalu latih sendiri. Bintang dari latihan ikut dihitung untuk membuka level berikutnya.",
        ),
      ),
      h(
        "ul.scroll-list",
        {},
        ...ch.scrolls.map((s, i) => {
          const open = progress.canPractice(ch.id, s.id);
          const opening = open && !shownOpen.has(s.id);
          const card = spellCard(s, i, open && !opening, cards);
          // Cards the last run opened turn over one by one, after the list has come in.
          if (opening) card.reveal(480 + 140 * fresh++);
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
