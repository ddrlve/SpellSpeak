/**
 * The spell book. Each spell keeps the same effect at every level; only the
 * incantation grows longer and uses less common words (team design, see
 * "SpellSpeak spells per level.csv"). Lines are design content, not data.
 */

export type SpellKind = "attack" | "defense";

export type SpellId =
  | "fire_burn"
  | "three_flames"
  | "golden_sun"
  | "thunder_strike"
  | "crown_break"
  | "world_of_thunder"
  | "stones_crush"
  | "roots_bind"
  | "whirlpool"
  | "throw_back"
  | "stones_wall"
  | "wind_gust"
  | "roots_lift"
  | "flames_dome";

export type Element = "fire" | "sun" | "thunder" | "earth" | "roots" | "water" | "wind";

export interface Spell {
  id: SpellId;
  name: string;
  kind: SpellKind;
  element: Element;
  /** What the effect does, in Indonesian, for the spell book. */
  effect: string;
  /** Incantation for level 1 to 4. */
  lines: [string, string, string, string];
}

export const LEVELS = 4;

/** Below this share of clear words a spell fizzles: no damage, no shield. Design rule. */
export const FIZZLE = 0.25;
/** Ice shards the ghoul throws at a defense spell. Design rule. */
export const SHARDS = 5;

export const SPELLS: Spell[] = [
  {
    id: "fire_burn",
    name: "Fire Burn",
    kind: "attack",
    element: "fire",
    effect: "Bola api ke satu musuh, membakar beberapa saat.",
    lines: ["Fire, burn the beast", "Fire, burn the frozen beast", "Fire, scorch the thick frost", "Ferocious fire, scorch their frozen throats"],
  },
  {
    id: "three_flames",
    name: "Three Flames",
    kind: "attack",
    element: "fire",
    effect: "Tiga api menyebar seperti kipas.",
    lines: ["Three flames, burn him", "Three flames, melt his armor", "Three fierce flames, melt everything", "Three thousand flames, melt their armor"],
  },
  {
    id: "golden_sun",
    name: "Golden Sun",
    kind: "attack",
    element: "sun",
    effect: "Matahari terbit dan mencairkan es di sekitar musuh.",
    lines: ["Warm sun, melt ice", "Golden sun, thaw this valley", "Golden sunlight, thaw this valley", "Radiant golden sun, thaw these mountains"],
  },
  {
    id: "thunder_strike",
    name: "Thunder Strike",
    kind: "attack",
    element: "thunder",
    effect: "Satu petir dari langit ke satu musuh.",
    lines: ["Thunder, strike the ice", "Thunder, strike through the ice", "Thunder, shatter their frozen throne", "Thunder, strike through the thickest glaciers"],
  },
  {
    id: "crown_break",
    name: "Crown Break",
    kind: "attack",
    element: "thunder",
    effect: "Mahkota petir mengurung kepala musuh lalu pecah.",
    lines: ["Lightning, break his crown", "Lightning, break the frozen crown", "Lightning, fracture the frosty crown", "Vicious lightning, fracture the frostbitten crown"],
  },
  {
    id: "world_of_thunder",
    name: "World of Thunder",
    kind: "attack",
    element: "thunder",
    effect: "Badai petir menyambar seluruh layar.",
    lines: ["Great thunder, obey me", "World of thunder, obey me", "Furious world of thunder, rise", "Throughout this world, thunder, obey me"],
  },
  {
    id: "stones_crush",
    name: "Stones Crush",
    kind: "attack",
    element: "earth",
    effect: "Batu jatuh satu per satu menghantam musuh.",
    lines: ["Big rocks, crush him", "Ancient stones, crush that monster", "Ancient boulders, crush that creature", "Ancient boulders, thoroughly crush those creatures"],
  },
  {
    id: "roots_bind",
    name: "Roots Bind",
    kind: "attack",
    element: "roots",
    effect: "Akar tumbuh dan mengikat kaki musuh.",
    lines: ["Roots, bind his feet", "Thick roots, bind his feet", "Thorny roots, strangle their feet", "Thick thorny roots, strangle their ankles"],
  },
  {
    id: "whirlpool",
    name: "Whirlpool",
    kind: "attack",
    element: "water",
    effect: "Pusaran air menarik musuh ke bawah.",
    lines: ["Water, pull him under", "Whirlpool, pull the beast under", "Whirlpool, drag the villain under", "Furious whirlpool, drag the villain underneath"],
  },
  {
    id: "throw_back",
    name: "Throw Back",
    kind: "attack",
    element: "wind",
    effect: "Angin kencang melempar musuh ke belakang.",
    lines: ["Wind, throw him back", "Wild wind, throw it back", "Violent wind, throw them backward", "Violent whirlwind, hurl their bodies backward"],
  },
  {
    id: "stones_wall",
    name: "Stones Wall",
    kind: "defense",
    element: "earth",
    effect: "Tembok batu menahan serangan.",
    lines: ["Stones, build a wall", "Ancient stones, build a wall", "Weathered stones, build a barrier", "Weathered stones, form an unbreakable barrier"],
  },
  {
    id: "wind_gust",
    name: "Wind Gust",
    kind: "defense",
    element: "wind",
    effect: "Pusaran angin membelokkan serpihan es.",
    lines: ["Wind, blow it back", "Wild wind, blow it away", "Swirling wind, deflect their weapons", "Swirling winds, thoroughly deflect those shards"],
  },
  {
    id: "roots_lift",
    name: "Roots Lift",
    kind: "defense",
    element: "roots",
    effect: "Akar mengangkat penyihir sehingga serangan lewat di bawah.",
    lines: ["Roots, lift me up", "Thick roots, lift me higher", "Thick roots, lift me upward", "Twisted thick roots, lift me upward"],
  },
  {
    id: "flames_dome",
    name: "Flames Dome",
    kind: "defense",
    element: "fire",
    effect: "Kubah api mencairkan es sebelum sampai.",
    lines: ["Flames, protect my path", "Warm flames, protect my path", "Warm flames, surround my body", "Fervent flames, shelter me from frostbite"],
  },
];

export const KIND_LABEL: Record<SpellKind, string> = { attack: "Serang", defense: "Lindung" };

export function spellById(id: SpellId): Spell {
  return SPELLS.find((s) => s.id === id)!;
}

/** Shards a defense spell stops. Only a fully clear reading stops all of them. */
export function shardsBlocked(power: number): number {
  if (power < FIZZLE) return 0;
  return power === 1 ? SHARDS : Math.min(SHARDS - 1, Math.round(power * SHARDS));
}
