/**
 * Game content. Sentences and respellings are written by the team for practice;
 * they are design content, not data or results.
 *
 * Respelling uses Indonesian letter sounds. A part in [brackets] is the sound
 * being trained; it is drawn in colour and has a hint. Hints are drafts to check
 * with a phonetics source (see docs/GAME_DESIGN.md).
 */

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
  words: PracticeWord[];
}

export interface Chapter {
  id: string;
  title: string;
  place: string;
  sound: SoundId;
  /** Ghoul sprite index for each scroll, and the friend freed at the end. */
  ghouls: number[];
  friend: "bunny" | "fox" | "none";
  scrolls: Scroll[];
}

const w = (word: string, say: string, sound: SoundId): PracticeWord => ({ word, say, sound });

export const CHAPTERS: Chapter[] = [
  {
    id: "c1",
    title: "Hutan Bisik",
    place: "Gerbang hutan",
    sound: "th",
    ghouls: [3, 6, 0],
    friend: "bunny",
    scrolls: [
      {
        id: "c1s1",
        text: "I think the three paths meet here.",
        words: [w("think", "[th]ingk", "th"), w("three", "[th]rii", "th"), w("paths", "pae[th]s", "th")],
      },
      {
        id: "c1s2",
        text: "This is the thing that my mother told me.",
        words: [w("this", "[dh]is", "dh"), w("thing", "[th]ing", "th"), w("mother", "ma[dh]er", "dh")],
      },
      {
        id: "c1s3",
        text: "Thank you for the warm weather this month.",
        words: [w("thank", "[th]aengk", "th"), w("weather", "we[dh]er", "dh"), w("month", "man[th]", "th")],
      },
      {
        id: "c1s4",
        text: "Both brothers thanked their father together.",
        words: [w("both", "bo[th]", "th"), w("brothers", "bra[dh]ers", "dh"), w("together", "tuge[dh]er", "dh")],
      },
      {
        id: "c1s5",
        text: "Three thin moths flew through the north path.",
        words: [w("thin", "[th]in", "th"), w("through", "[th]ru", "th"), w("north", "nor[th]", "th")],
      },
    ],
  },
  {
    id: "c2",
    title: "Lembah Angin",
    place: "Tepi sungai",
    sound: "v",
    ghouls: [2, 7, 9],
    friend: "fox",
    scrolls: [
      {
        id: "c2s1",
        text: "A very fine vine grew over the fence.",
        words: [w("very", "[v]eri", "v"), w("vine", "[v]ain", "v"), w("over", "o[v]er", "v")],
      },
      {
        id: "c2s2",
        text: "Five voices called from the far valley.",
        words: [w("five", "fai[v]", "v"), w("voices", "[v]oisis", "v"), w("valley", "[v]aeli", "v")],
      },
      {
        id: "c2s3",
        text: "We gave the brave fox a velvet cover.",
        words: [w("gave", "gei[v]", "v"), w("velvet", "[v]el[v]et", "v"), w("cover", "ka[v]er", "v")],
      },
      {
        id: "c2s4",
        text: "Every evening the village visits the river.",
        words: [w("every", "e[v]ri", "v"), w("village", "[v]ilij", "v"), w("river", "ri[v]er", "v")],
      },
      {
        id: "c2s5",
        text: "I love the vivid violet van.",
        words: [w("love", "la[v]", "v"), w("vivid", "[v]i[v]id", "v"), w("violet", "[v]aiolet", "v")],
      },
    ],
  },
  {
    id: "c3",
    title: "Menara Bulan",
    place: "Puncak menara",
    sound: "ae",
    ghouls: [8, 1, 5, 4],
    friend: "none",
    scrolls: [
      {
        id: "c3s1",
        text: "The bad cat sat on the red bed.",
        words: [w("bad", "b[ae]d", "ae"), w("cat", "k[ae]t", "ae"), w("sat", "s[ae]t", "ae")],
      },
      {
        id: "c3s2",
        text: "The men helped the old man carry his bag.",
        words: [w("man", "m[ae]n", "ae"), w("helped", "hel[pt]", "cluster"), w("bag", "b[ae]g", "ae")],
      },
      {
        id: "c3s3",
        text: "She asked me to read the texts from last month.",
        words: [w("asked", "ae[skt]", "cluster"), w("texts", "te[ksts]", "cluster"), w("last", "l[ae]st", "ae")],
      },
      {
        id: "c3s4",
        text: "That black hat has a magic band.",
        words: [w("black", "bl[ae]k", "ae"), w("hat", "h[ae]t", "ae"), w("magic", "m[ae]jik", "ae")],
      },
      {
        id: "c3s5",
        text: "The happy man packed his jacket and a map.",
        words: [w("happy", "h[ae]pi", "ae"), w("packed", "p[ae]kt", "ae"), w("map", "m[ae]p", "ae")],
      },
      {
        id: "c3s6",
        text: "Pat said the pen and the pan are on the desk.",
        words: [
          { word: "pat", say: "P[ae]t", sound: "ae", display: "Pat" },
          w("pan", "p[ae]n", "ae"),
          w("pen", "pen", "ae"),
        ],
      },
    ],
  },
  {
    id: "c4",
    title: "Gua Gema",
    place: "Mulut gua",
    sound: "cluster",
    ghouls: [5, 9, 2, 6],
    friend: "none",
    scrolls: [
      {
        id: "c4s1",
        text: "She asked if he helped last night.",
        words: [w("asked", "ae[skt]", "cluster"), w("helped", "hel[pt]", "cluster"), w("last", "lae[st]", "cluster")],
      },
      {
        id: "c4s2",
        text: "The months passed and the tests ended.",
        words: [w("months", "man[ths]", "cluster"), w("passed", "pae[st]", "cluster"), w("tests", "te[sts]", "cluster")],
      },
      {
        id: "c4s3",
        text: "He texts his friends and jumps for joy.",
        words: [w("texts", "te[ksts]", "cluster"), w("friends", "fre[ndz]", "cluster"), w("jumps", "ja[mps]", "cluster")],
      },
      {
        id: "c4s4",
        text: "The world needs kind hands and bright minds.",
        words: [w("world", "wor[ld]", "cluster"), w("hands", "hae[ndz]", "cluster"), w("minds", "mai[ndz]", "cluster")],
      },
    ],
  },
];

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
