/**
 * Game content. Each chapter is one level of the spell book (see spells.ts):
 * the same 14 spells, with longer incantations and rarer words at each level.
 *
 * Respellings use Indonesian letter sounds. A part in [brackets] is the sound
 * being trained; it is drawn in colour and has a hint. Respellings and hints are
 * drafts to check with a phonetics source (see docs/GAME_DESIGN.md).
 */
import { SPELLS, type Spell } from "./spells";

export type SoundId = "th" | "dh" | "v" | "ae" | "cluster";

export interface Sound {
  id: SoundId;
  /** How the sound is written in respellings. */
  label: string;
  /** Short Indonesian hint for the mouth. */
  hint: string;
  /** What Indonesian speakers often say instead. */
  usualSwap: string;
}

export const SOUNDS: Record<SoundId, Sound> = {
  th: { id: "th", label: "th", hint: "Ujung lidah di antara gigi, hembuskan udara tanpa suara.", usualSwap: "t" },
  dh: { id: "dh", label: "dh", hint: "Lidah di antara gigi seperti th, tapi tenggorokan ikut bergetar.", usualSwap: "d" },
  v: { id: "v", label: "v", hint: "Gigi atas menyentuh bibir bawah, lalu bersuara. Beda dengan f yang tanpa suara.", usualSwap: "f" },
  ae: { id: "ae", label: "ae", hint: "Buka mulut lebar seperti mau bilang a, tapi lidah di posisi e.", usualSwap: "e" },
  cluster: { id: "cluster", label: "", hint: "Ucapkan semua konsonan di akhir kata, jangan ada yang hilang.", usualSwap: "" },
};

export interface PracticeWord {
  /** Lower case word that the ASR result is checked against. */
  word: string;
  /** Respelling with the trained part in brackets, for example "[th]ingk". */
  say: string;
  /** Trained sound, or null for a word that is not a sound drill. */
  sound: SoundId | null;
  /** How the word is written in the scroll, when it differs (for example "I"). */
  display?: string;
}

export interface Scroll {
  id: string;
  text: string;
  spell: Spell;
  words: PracticeWord[];
}

export interface Chapter {
  id: string;
  level: number;
  title: string;
  place: string;
  /** One line about what changes at this level. */
  blurb: string;
  /** Ghoul sprite index for each scroll (cycled), and the friend freed at the end. */
  ghouls: number[];
  friend: "bunny" | "fox" | "none";
  scrolls: Scroll[];
}

/** Drill words that appear in the incantations, with their respelling. Drafts. */
const DRILLS: Record<string, [string, SoundId]> = {
  three: ["[th]rii", "th"],
  thunder: ["[th]ander", "th"],
  throw: ["[th]rou", "th"],
  thaw: ["[th]o", "th"],
  through: ["[th]ru", "th"],
  throughout: ["[th]ruaut", "th"],
  thoroughly: ["[th]aroli", "th"],
  thick: ["[th]ik", "th"],
  thickest: ["[th]ikest", "th"],
  thorny: ["[th]orni", "th"],
  throne: ["[th]roun", "th"],
  throats: ["[th]routs", "th"],
  thousand: ["[th]auzend", "th"],
  path: ["pae[th]", "th"],
  their: ["[dh]eer", "dh"],
  these: ["[dh]iiz", "dh"],
  this: ["[dh]is", "dh"],
  that: ["[dh]aet", "dh"],
  those: ["[dh]ouz", "dh"],
  them: ["[dh]em", "dh"],
  weathered: ["we[dh]erd", "dh"],
  valley: ["[v]aeli", "v"],
  villain: ["[v]ilen", "v"],
  vicious: ["[v]ishes", "v"],
  violent: ["[v]aielent", "v"],
  fervent: ["fer[v]ent", "v"],
  everything: ["e[v]rithing", "v"],
  back: ["b[ae]k", "ae"],
  backward: ["b[ae]kwerd", "ae"],
  beast: ["bii[st]", "cluster"],
  frost: ["fro[st]", "cluster"],
  bind: ["bai[nd]", "cluster"],
  wind: ["wi[nd]", "cluster"],
  winds: ["wi[ndz]", "cluster"],
  shards: ["shar[dz]", "cluster"],
};

function drillsIn(text: string): PracticeWord[] {
  const seen = new Set<string>();
  const out: PracticeWord[] = [];
  for (const raw of text.toLowerCase().split(" ")) {
    const word = raw.replace(/[^a-z']/g, "");
    const d = DRILLS[word];
    if (!d || seen.has(word)) continue;
    seen.add(word);
    out.push({ word, say: d[0], sound: d[1] });
  }
  return out;
}

const META: Omit<Chapter, "level" | "scrolls">[] = [
  { id: "c1", title: "Hutan Pagi", place: "Level 1, gerbang hutan", blurb: "Mantra pendek, tiga sampai empat kata.", ghouls: [3, 6, 0], friend: "none" },
  { id: "c2", title: "Lembah Senja", place: "Level 2, tepi sungai", blurb: "Efeknya sama, mantranya lebih panjang.", ghouls: [2, 7, 9], friend: "bunny" },
  { id: "c3", title: "Rawa Bintang", place: "Level 3, rawa di bawah bintang", blurb: "Kata yang lebih jarang: scorch, fracture, boulders.", ghouls: [8, 1, 5, 4], friend: "fox" },
  { id: "c4", title: "Rimba Gerhana", place: "Level 4, rimba di bawah gerhana bulan merah", blurb: "Mantra terpanjang dengan kosakata paling sulit.", ghouls: [5, 9, 2, 6], friend: "none" },
];

export const CHAPTERS: Chapter[] = META.map((m, i) => ({
  ...m,
  level: i + 1,
  scrolls: SPELLS.map((spell) => {
    const text = spell.lines[i];
    return { id: `l${i + 1}-${spell.id}`, text, spell, words: drillsIn(text) };
  }),
}));

export interface SaySegment {
  text: string;
  focus: boolean;
}

export function parseSay(say: string): SaySegment[] {
  const out: SaySegment[] = [];
  const re = /\[([^\]]+)\]|([^[]+)/g;
  for (const m of say.matchAll(re)) out.push(m[1] ? { text: m[1], focus: true } : { text: m[2], focus: false });
  return out;
}

export function findScroll(id: string): { chapter: Chapter; scroll: Scroll; index: number } | null {
  for (const chapter of CHAPTERS) {
    const index = chapter.scrolls.findIndex((s) => s.id === id);
    if (index >= 0) return { chapter, scroll: chapter.scrolls[index], index };
  }
  return null;
}
