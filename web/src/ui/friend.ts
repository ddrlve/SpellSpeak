/**
 * A freed friend takes the whole screen: the friend in a glowing aura, a
 * "friend saved" note and one "Lanjut" button. Resolves when the player taps it.
 */
import { sfx } from "../game/sfx";
import { h } from "./dom";

export type Friend = "bunny" | "fox";

const NAMES = { bunny: "Kelinci", fox: "Rubah" } as const;
const LINES = {
  bunny: "Suaramu yang jelas mematahkan sihir es. Kelinci ikut berpetualang bersamamu.",
  fox: "Mantramu cukup kuat untuk membebaskan Rubah. Kini kalian bertiga!",
} as const;

/** Shows the reveal inside `host`; call the returned `remove` when the screen closes early. */
export function friendReveal(host: Element, kind: Friend): { done: Promise<void>; remove: () => void } {
  const name = NAMES[kind];
  const go = h("button.btn.btn-primary", { type: "button" }, "Lanjut");
  const el = h(
    "div.friend-reveal",
    { role: "dialog", "aria-modal": "true", "aria-label": `${name} diselamatkan` },
    h(
      "div.fr-card",
      {},
      h(
        "div.fr-hero",
        {},
        h("span.fr-rays", { "aria-hidden": "true" }),
        h("span.fr-aura", { "aria-hidden": "true" }),
        h("img.fr-friend", { src: `${import.meta.env.BASE_URL}assets/friend_${kind}.png`, alt: name }),
        ...Array.from({ length: 6 }, (_, i) => h(`span.fr-spark.s${i}`, { "aria-hidden": "true" })),
      ),
      h("p.fr-kicker", {}, "Teman diselamatkan!"),
      h("p.fr-title", {}, `${name} bebas dari sihir hantu!`),
      h("p.fr-sub", {}, LINES[kind]),
      go,
    ),
  );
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
