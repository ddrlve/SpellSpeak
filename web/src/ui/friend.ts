/**
 * Full-screen story moments over the game: a friend freed (when a level gets
 * enough stars) and the ending (every level cleared). Each has one "Lanjut"
 * button and resolves when the player taps it.
 */
import { CHAPTERS } from "../game/content";
import { progress } from "../game/progress";
import { sfx } from "../game/sfx";
import { h, icon } from "./dom";

export type Friend = "bunny" | "fox";

const NAMES = { bunny: "Kelinci", fox: "Rubah" } as const;
const ART = (name: string) => `${import.meta.env.BASE_URL}assets/${name}.png`;

/** Why the friend is free: the stars of this level, and the level they open. */
export interface RevealInfo {
  level: number;
  got: number;
  need: number;
  /** The next level, when it now waits to be opened on the map. */
  nextReady?: number;
}

function sparks(n = 6): HTMLElement[] {
  return Array.from({ length: n }, (_, i) => h(`span.fr-spark.s${i}`, { "aria-hidden": "true" }));
}

function show(host: Element, label: string, hero: HTMLElement, ...body: HTMLElement[]): { done: Promise<void>; remove: () => void } {
  const go = h("button.btn.btn-primary", { type: "button" }, "Lanjut");
  const el = h("div.friend-reveal", { role: "dialog", "aria-modal": "true", "aria-label": label }, h("div.fr-card", {}, hero, ...body, go));
  const done = new Promise<void>((resolve) =>
    go.addEventListener("click", () => {
      sfx.tap();
      el.classList.add("leaving");
      window.setTimeout(() => el.remove(), 250);
      resolve();
    }),
  );
  host.append(el);
  go.focus({ preventScroll: true });
  return { done, remove: () => el.remove() };
}

/** Shows the freed friend inside `host`; call `remove` when the screen closes early. */
export function friendReveal(host: Element, kind: Friend, info: RevealInfo): { done: Promise<void>; remove: () => void } {
  const name = NAMES[kind];
  return show(
    host,
    `${name} diselamatkan`,
    h(
      "div.fr-hero",
      {},
      h("span.fr-rays", { "aria-hidden": "true" }),
      h("span.fr-aura", { "aria-hidden": "true" }),
      h("img.fr-friend", { src: ART(`friend_${kind}`), alt: name }),
      ...sparks(),
    ),
    h("p.fr-kicker", {}, "Teman diselamatkan!"),
    h("p.fr-title", {}, `${name} bebas!`),
    h("p.fr-sub", {}, icon("star"), ` ${info.got}/${info.need} bintang di Level ${info.level}. Suaramu cukup kuat untuk mematahkan sihir hantu, dan ${name} kini ikut menemanimu.`),
    ...(info.nextReady ? [h("p.fr-next", {}, icon("lock"), `Level ${info.nextReady} siap dibuka di peta!`)] : []),
  );
}

/** The ending: the wizard and both friends together again. */
export function endingReveal(host: Element): { done: Promise<void>; remove: () => void } {
  return show(
    host,
    "Semua teman berkumpul",
    h(
      "div.fr-hero.fr-ending",
      {},
      h("span.fr-rays", { "aria-hidden": "true" }),
      h("span.fr-aura", { "aria-hidden": "true" }),
      h(
        "span.fr-trio",
        {},
        h("img.fr-friend.fr-side", { src: ART("friend_fox"), alt: "Rubah" }),
        h("img.fr-friend.fr-cat", { src: ART("cat_ready"), alt: "Kucing penyihir" }),
        h("img.fr-friend.fr-side", { src: ART("friend_bunny"), alt: "Kelinci" }),
      ),
      ...sparks(),
      ...Array.from({ length: 18 }, (_, i) => h(`span.fr-confetti.c${i % 6}`, { "aria-hidden": "true", style: `--x:${(i * 37) % 100}%;--d:${(i * 0.23) % 2.4}s` })),
    ),
    h("p.fr-kicker", {}, "Petualangan selesai!"),
    h("p.fr-title", {}, "Semua teman berkumpul lagi!"),
    h("p.fr-sub", {}, "Kamu menyelesaikan keempat level. Kucing penyihir, Kelinci, dan Rubah akhirnya pulang bersama. Terima kasih sudah berlatih!"),
  );
}

/** What was true before a reading, to tell which story moments it just earned. */
export interface StoryBefore {
  cleared: boolean;
  all: boolean;
}

export const storyBefore = (chapterIndex: number): StoryBefore => ({
  cleared: progress.chapterCleared(chapterIndex),
  all: progress.allCleared(),
});

/** True when the reading earned a friend or the ending. */
export function storyDue(chapterIndex: number, before: StoryBefore): boolean {
  const freed = !before.cleared && progress.chapterCleared(chapterIndex) && CHAPTERS[chapterIndex].friend !== "none";
  return freed || (!before.all && progress.allCleared());
}

/**
 * Plays the moments a reading earned, one after another: the freed friend,
 * then the ending. `track` gets the remover of the moment on screen (null when
 * none), so a screen that closes early can take it away.
 */
export async function playStory(host: Element, chapterIndex: number, before: StoryBefore, track: (remove: (() => void) | null) => void): Promise<void> {
  const ch = CHAPTERS[chapterIndex];
  if (!before.cleared && progress.chapterCleared(chapterIndex) && ch.friend !== "none") {
    const next = CHAPTERS[chapterIndex + 1];
    const m = friendReveal(host, ch.friend, {
      level: ch.level,
      got: progress.chapterStars(ch.id).got,
      need: progress.starsNeeded(chapterIndex),
      nextReady: next && progress.readyToOpen(chapterIndex + 1) ? next.level : undefined,
    });
    track(m.remove);
    await m.done;
  }
  if (!before.all && progress.allCleared()) {
    sfx.win();
    const m = endingReveal(host);
    track(m.remove);
    await m.done;
  }
  track(null);
}
