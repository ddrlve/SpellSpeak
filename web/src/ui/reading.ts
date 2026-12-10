/**
 * Scroll Reading: the player reads a sentence aloud. Words light up while the
 * local ASR hears them (partial transcript), then the final alignment marks
 * each word and gives WER. The ghoul reacts to every lit word.
 *
 * Tantangan Kilat (after two stars): the same scroll with a time limit; the
 * ghoul walks toward the wizard and every clear word pushes it back.
 */
import { app } from "../app";
import { CHAPTERS, findScroll, SOUNDS, type PracticeWord } from "../game/content";
import { listen, percentile, type Outcome, type Turn } from "../game/listen";
import { progress, starsFor } from "../game/progress";
import { sfx } from "../game/sfx";
import { KIND_LABEL } from "../game/spells";
import { finalAlignment, liveProgress, normalizeWords, type FinalAlignment, type WordResult } from "../reading/align";
import { followArea } from "./area";
import { playStory, storyBefore, storyDue } from "./friend";
import { clear, h, icon } from "./dom";
import { mapScreen, stars } from "./map";
import { openPractice } from "./practice";
import { transcriptBox } from "./transcript";
import { voiceButton } from "./voice";
import { playback } from "../audio/playback";

type State = "ready" | "listening" | "scoring" | "casting" | "result";

const HEADLINES = {
  attack: [
    "Mantranya padam. Baca pelan-pelan, satu kata satu kata.",
    "Hantu melemah. Sedikit lagi!",
    "Hantu terluka parah! Satu mantra lagi untuk mengusirnya.",
    "Sempurna! Hantu lenyap jadi cahaya.",
  ],
  defense: [
    "Perisainya belum jadi. Baca pelan-pelan, satu kata satu kata.",
    "Sebagian es tembus. Sedikit lagi!",
    "Hampir! Sedikit es tembus, hantu membalas.",
    "Sempurna! Tidak ada es yang tembus.",
  ],
};

/** Game design rules, not measurements. */
export const TURN_SECONDS = (words: number) => 6 + words * 1.4;
const CHALLENGE_SECONDS = (words: number) => 2.5 + words * 0.55;
const STUCK_MS = 4000;

export function readingScreen(root: HTMLElement, scrollId: string): () => void {
  let removeReveal: (() => void) | null = null;
  const found = findScroll(scrollId)!;
  const { chapter, scroll, index } = found;
  const spell = scroll.spell;
  const ref = normalizeWords(scroll.text);
  let state: State = "ready";
  let turn: Turn | null = null;
  let litOnce = new Set<number>();
  let alive = true;
  let challenge = false;
  let startedAt = 0;
  let lastCursor = 0;
  let lastAdvanceAt = 0;
  let stuckShown = false;
  let challengeTimer: number | null = null;

  app.stage.setMode("battle");
  app.stage.setMood(chapter.id);
  const ghoulIndex = chapter.ghouls[index % chapter.ghouls.length];
  void app.stage.summonGhoul(ghoulIndex);
  app.stage.prepareSpell(spell);

  // One span per word of the sentence; punctuation stays attached for display.
  const spans: HTMLSpanElement[] = [];
  const sentence = h("p.sentence", { lang: "en" });
  const tokens = scroll.text.split(" ");
  // Each token of our scroll texts holds exactly one word (checked in tests/content.test.ts).
  const shownWords = tokens.map((t) => t.replace(/[^A-Za-z']/g, ""));
  tokens.forEach((token, i) => {
    const s = h("span.word", { dataset: { i: String(i) } }, token);
    spans.push(s);
    sentence.append(s, " ");
  });

  const tr = transcriptBox();
  const meter = h("div.meter", { "aria-hidden": "true" }, ...Array.from({ length: 7 }, () => h("i")));
  const action = h("button.btn.btn-primary.btn-cast", { type: "button" });
  const hint = h("p.hint", {}, "");
  const timerBar = h("div.timer", { hidden: true, "aria-hidden": "true" }, h("i"));
  const result = h("div.result", { hidden: true });
  const spellHead = h(
    "p.spell-head",
    {},
    h("span.spell-badge", { dataset: { element: spell.element } }, spell.name),
    h("span.spell-kind", { dataset: { kind: spell.kind } }, KIND_LABEL[spell.kind]),
    h("span.spell-effect", {}, spell.effect),
  );
  const parchment = h("div.parchment", {}, tr.button, timerBar, tr.panel, spellHead, sentence, h("div.controls", {}, meter, action), hint, result);

  const setAction = () => {
    clear(action);
    const ready = app.model.status === "ready";
    action.disabled = state === "scoring" || state === "casting" || (state === "ready" && !ready);
    if (state === "listening") action.append(icon("mic"), "Selesai membaca");
    else if (state === "scoring") action.append("Menilai...");
    else if (state === "casting") action.append("Mantra dilepas...");
    else if (!ready) action.append(app.model.status === "failed" ? "Model gagal dimuat" : "Menyiapkan telinga sihir...");
    else action.append(icon(challenge ? "bolt" : "mic"), challenge ? "Mulai tantangan" : state === "result" ? "Baca lagi" : "Mulai baca");
    parchment.dataset.state = state;
    parchment.dataset.challenge = String(challenge);
  };

  const paintLive = (text: string) => {
    const live = liveProgress(ref, text);
    spans.forEach((s, i) => {
      s.classList.toggle("lit", live.matched.has(i));
      s.classList.toggle("here", i === live.cursor && live.cursor < ref.length);
    });
    for (const i of live.matched) {
      if (litOnce.has(i)) continue;
      litOnce.add(i);
      spans[i].classList.add("ignite");
      sfx.word(litOnce.size - 1);
      app.stage.chargeWord(litOnce.size / ref.length);
    }
    if (live.cursor !== lastCursor) {
      lastCursor = live.cursor;
      lastAdvanceAt = performance.now();
    }
    tr.set(text);
  };

  const setLevel = (level: number) => {
    app.stage.setLevel(level);
    const bars = meter.children;
    for (let i = 0; i < bars.length; i++) bars[i].classList.toggle("on", level * bars.length > i + 0.2);
    // Someone is speaking but the cursor has not moved for a while: suggest moving on.
    if (state === "listening" && !stuckShown && level > 0.2 && lastCursor > 0 && lastCursor < ref.length && performance.now() - lastAdvanceAt > STUCK_MS) {
      stuckShown = true;
      hint.textContent = "Kata ini sulit ya? Lanjut saja ke kata berikutnya. Nanti kita latih kata ini.";
    }
  };

  const start = () => {
    if (state === "listening" || state === "scoring") return;
    state = "listening";
    litOnce = new Set();
    lastCursor = 0;
    lastAdvanceAt = performance.now();
    stuckShown = false;
    startedAt = performance.now();
    result.hidden = true;
    clear(result);
    hint.textContent = challenge
      ? "Baca selancar mungkin sebelum hantu sampai. Setiap kata yang jelas mendorongnya mundur."
      : "Bacalah mantra dengan suara jelas. Aku berhenti sendiri saat kamu selesai.";
    spans.forEach((s) => s.classList.remove("lit", "here", "ignite", "miss", "sub"));
    spans[0]?.classList.add("here");
    tr.set("");
    if (!app.stage.hasGhoul()) void app.stage.summonGhoul(ghoulIndex);
    app.stage.beginSpell();
    app.stage.setListening(true);
    setAction();
    turn = listen(app.asr, app.source, {
      maxSeconds: TURN_SECONDS(ref.length),
      hotwords: ref,
      silenceFrames: 40,
      noSpeechSeconds: 10,
      onPartial: (p) => paintLive(p.text),
      onLevel: setLevel,
      // The reader reached the last word: end soon. Wait a bit longer if that word was not clear yet.
      completeAfterMs: (text) => {
        const live = liveProgress(ref, text);
        if (live.cursor < ref.length) return null;
        return live.matched.has(ref.length - 1) ? 450 : 900;
      },
    });
    if (challenge) {
      const limit = CHALLENGE_SECONDS(ref.length);
      app.stage.ghoulAdvance(limit);
      timerBar.hidden = false;
      const bar = timerBar.firstElementChild as HTMLElement;
      bar.style.transition = "none";
      bar.style.transform = "scaleX(1)";
      void bar.offsetWidth;
      bar.style.transition = `transform ${limit}s linear`;
      bar.style.transform = "scaleX(0)";
      challengeTimer = window.setTimeout(() => turn?.stop(), limit * 1000);
    }
    void turn.done.then((o) => alive && finish(o));
  };

  const finish = (o: Outcome) => {
    turn = null;
    if (challengeTimer !== null) window.clearTimeout(challengeTimer);
    challengeTimer = null;
    app.stage.setListening(false);
    if (o.reason === "error" || o.reason === "nospeech" || !o.final.text) {
      state = "ready";
      void app.stage.releaseSpell(0);
      if (challenge) app.stage.ghoulRetreat();
      timerBar.hidden = true;
      spans.forEach((s) => s.classList.remove("here"));
      hint.textContent =
        o.reason === "error"
          ? `Ada masalah: ${o.error}. Muat ulang halaman jika terus terjadi.`
          : "Belum terdengar suara. Pastikan mikrofon aktif, lalu baca sedikit lebih keras.";
      setAction();
      return;
    }
    state = "scoring";
    setAction();
    paintLive(o.final.text);
    showResult(finalAlignment(ref, o.final.text), o, (performance.now() - startedAt) / 1000);
  };

  const showResult = (a: FinalAlignment, o: Outcome, seconds: number) => {
    // The result sheet waits until the spell has played, so it never hides the effect.
    state = "casting";
    timerBar.hidden = true;
    const correct = a.words.filter((w) => w.status === "correct").length;
    const n = starsFor(correct, ref.length);
    const wasChallenge = challenge;
    const limit = CHALLENGE_SECONDS(ref.length);
    const beatClock = wasChallenge && n === 3 && seconds <= limit + 0.6;
    const before = storyBefore(CHAPTERS.indexOf(chapter));
    const wasDone = before.cleared;
    progress.record(
      {
        at: new Date().toISOString(),
        kind: "scroll",
        id: scroll.id,
        reference: ref.join(" "),
        heard: o.final.text,
        wer: a.wer,
        substitutions: a.substitutions,
        deletions: a.deletions,
        insertions: a.insertions,
        correctWords: correct,
        totalWords: ref.length,
        lagMedianMs: percentile(o.lags, 50),
        lagP95Ms: percentile(o.lags, 95),
        audioSeconds: o.final.audioSeconds,
        computeMs: o.final.computeMs,
        threads: app.model.threads,
        ...(wasChallenge ? { challenge: true } : {}),
      },
      wasChallenge ? null : n,
    );
    if (beatClock) progress.addBolt(scroll.id);
    const nowDone = progress.chapterCleared(CHAPTERS.indexOf(chapter));

    spans.forEach((s, i) => {
      const w = a.words[i];
      s.classList.remove("here");
      s.classList.toggle("lit", w.status === "correct");
      s.classList.toggle("sub", w.status === "substituted");
      s.classList.toggle("miss", w.status === "missed");
      if (w.status === "substituted") s.title = `Terdengar: ${w.heard}`;
      else s.removeAttribute("title");
    });
    const missed = a.words.some((w) => w.status !== "correct");
    if (missed) sfx.soft();

    // The spell plays first, at the strength the reading earned; then the ghoul reacts.
    let revealed = false;
    let afterReveal: (() => void) | null = null;
    const reveal = () => {
      if (revealed || !alive) return;
      revealed = true;
      state = "result";
      result.hidden = false;
      setAction();
      afterReveal?.();
    };
    const fallback = window.setTimeout(reveal, 6000);
    sfx.spell(spell.id, spell.element, correct / ref.length);
    void app.stage.releaseSpell(correct / ref.length).then(() => {
      window.clearTimeout(fallback);
      if (!alive) return;
      window.setTimeout(reveal, n === 3 && !(wasChallenge && !beatClock) ? 700 : 350);
      if (wasChallenge && !beatClock) {
        sfx.hurt();
        app.stage.ghoulBump();
      } else if (n === 3) {
        sfx.banish();
        void app.stage.banishGhoul().then(() => {
          if (!alive) return;
          app.stage.celebrate();
        });
      } else if (spell.kind === "attack") {
        // Attacks are never answered: the ghoul only strikes on defense spells.
        if (n > 0) sfx.hit(n);
      } else {
        sfx.lunge();
        window.setTimeout(() => alive && sfx.hurt(), 360);
        app.stage.ghoulAttack();
      }
    });

    const practiceFor = (i: number): PracticeWord => {
      const word = a.words[i].word;
      const shown = shownWords[i] ?? word;
      return scroll.words.find((p) => p.word === word) ?? { word, say: shown, sound: null, display: shown };
    };
    const weakIdx = a.words.map((w, i) => (w.status === "correct" ? -1 : i)).filter((i) => i >= 0);
    const chipWords = weakIdx.length ? weakIdx.slice(0, 4).map(practiceFor) : scroll.words;
    const chips = chipWords.map((p) =>
      h("button.chip", { type: "button", onclick: () => openPractice(p) }, p.display ?? p.word),
    );
    const notes = weakIdx.slice(0, 3).map((i) => h("li", {}, explain(a.words[i], practiceFor(i))));

    // Practice mode: the next spell that is open for perfecting.
    const next = chapter.scrolls.slice(index + 1).find((s) => progress.canPractice(chapter.id, s.id));
    const chapterIndex = CHAPTERS.indexOf(chapter);
    const nextLevel = CHAPTERS[chapterIndex + 1];
    const nextReady = !wasDone && nowDone && nextLevel !== undefined && progress.readyToOpen(chapterIndex + 1);
    if (!wasChallenge && storyDue(chapterIndex, before))
      afterReveal = () => void playStory(root.querySelector("section.reading") ?? root, chapterIndex, before, (r) => (removeReveal = r));
    const title = wasChallenge
      ? beatClock
        ? "Kilat! Kamu lebih cepat dari hantu."
        : n >= 2
          ? "Hampir! Hantu sampai duluan."
          : "Hantu sampai duluan. Pelan tapi jelas lebih baik."
      : HEADLINES[spell.kind][n];
    const sub = wasChallenge
      ? `${correct} dari ${ref.length} kata jelas dalam ${seconds.toFixed(1)} detik. Batas: ${limit.toFixed(1)} detik.`
      : `${correct} dari ${ref.length} kata terdengar jelas.`;

    challenge = false;
    clear(result);
    hint.textContent = "";
    result.append(
      h("div.result-head", {}, wasChallenge && beatClock ? h("span.bolt-badge", {}, icon("bolt")) : stars(n), h("div", {}, h("p.result-title", {}, title), h("p.result-sub", {}, sub))),
      ...[voiceButton(o.audio)].filter((b) => b !== null),
      ...(nextReady ? [h("p.unlock.ready", {}, icon("lock"), `Bintang cukup! Level ${nextLevel.level} siap dibuka di peta.`)] : []),
      ...(chips.length ? [h("div.practice-row", {}, h("span.practice-label", {}, weakIdx.length ? "Latih kata kuning:" : "Latihan bunyi:"), ...chips)] : []),
      h(
        "div.result-actions",
        {},
        h("button.btn.btn-quiet", { type: "button", onclick: start }, "Baca lagi"),
        n >= 2 || progress.stars(scroll.id) >= 2
          ? h(
              "button.btn.btn-quiet.btn-bolt",
              {
                type: "button",
                onclick: () => {
                  challenge = true;
                  start();
                },
              },
              icon("bolt"),
              progress.hasBolt(scroll.id) ? "Tantangan Kilat lagi" : "Tantangan Kilat",
            )
          : null,
        next
          ? h("button.btn.btn-primary", { type: "button", onclick: () => app.show((r) => readingScreen(r, next.id)) }, "Mantra berikutnya")
          : h(
              "button.btn.btn-primary",
              { type: "button", onclick: () => app.show(mapScreen) },
              chapterIndex < CHAPTERS.length - 1 && progress.isUnlocked(chapterIndex + 1) ? "Bab berikutnya" : "Kembali ke peta",
            ),
      ),
      ...(notes.length ? [h("details.why", {}, h("summary", {}, "Lihat yang perlu diperbaiki"), h("ul.word-notes", {}, ...notes))] : []),
      techDetails(a, o),
    );
    setAction();
  };

  action.addEventListener("click", () => {
    sfx.tap();
    if (state === "listening") turn?.stop();
    else start();
  });

  const onKey = (e: KeyboardEvent) => {
    if (e.code !== "Space" || e.repeat || document.querySelector("dialog[open]")) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON") return;
    e.preventDefault();
    action.click();
  };
  window.addEventListener("keydown", onKey);
  const offModel = app.onModel(setAction);

  root.append(
    h(
      "section.reading",
      { "aria-label": `Mantra ${index + 1} dari ${chapter.scrolls.length}` },
      h(
        "header.topbar",
        {},
        h("button.btn.btn-ghost", { type: "button", onclick: () => app.show(mapScreen) }, icon("back"), "Peta"),
        h("p.where", {}, h("span.where-title", {}, chapter.title), ` Mantra ${index + 1} dari ${chapter.scrolls.length}`),
        muteButton(),
      ),
      parchment,
    ),
  );
  setAction();
  const offArea = followArea(() => {
    // The result sheet may cover the stage; keep the framing used while reading.
    if (state === "result") return null;
    return { top: 72, bottom: window.innerHeight - parchment.offsetHeight - 22 };
  }, [parchment], true);
  if (app.replay) hint.textContent = "Mode replay: suara diambil dari file WAV, bukan mikrofon.";

  return () => {
    removeReveal?.();
    alive = false;
    playback.stop();
    turn?.cancel();
    if (challengeTimer !== null) window.clearTimeout(challengeTimer);
    app.stage.dismissGhoul();
    app.stage.setListening(false);
    app.stage.clearFriend();
    window.removeEventListener("keydown", onKey);
    offModel();
    offArea();
  };
}

/** One plain sentence about a word that was not clear, for the result list. */
export function explain(w: WordResult, p: PracticeWord): HTMLElement {
  const sound = p.sound ? SOUNDS[p.sound] : null;
  const name = h("b", { lang: "en" }, p.display ?? w.word);
  if (w.status === "missed") return h("span", {}, name, h("small", {}, "belum terdengar"));
  const focus = sound?.label ? `perhatikan bunyi ${sound.label}` : sound ? "perhatikan konsonan akhir" : "";
  return h(
    "span",
    {},
    name,
    "terdengar",
    h("q", { lang: "en" }, w.heard ?? ""),
    focus ? h("small", {}, focus) : null,
  );
}

export function muteButton(): HTMLButtonElement {
  const b = h("button.btn.btn-ghost", { type: "button" });
  const paint = () => {
    clear(b);
    b.append(icon(progress.muted ? "mute" : "speaker"));
    b.setAttribute("aria-label", progress.muted ? "Nyalakan suara efek" : "Matikan suara efek");
  };
  b.addEventListener("click", () => {
    progress.muted = !progress.muted;
    paint();
  });
  paint();
  return b;
}

function techDetails(a: FinalAlignment, o: Outcome): HTMLElement {
  const fmt = (v: number | null) => (v === null ? "tidak ada" : `${Math.round(v)} ms`);
  const rtf = o.final.audioSeconds > 0 ? (o.final.computeMs / 1000 / o.final.audioSeconds).toFixed(2) : "tidak ada";
  return h(
    "details.tech",
    {},
    h("summary", {}, "Detail teknis"),
    h(
      "dl",
      {},
      h("dt", {}, "Transkrip akhir"),
      h("dd", { lang: "en" }, o.final.text || "(kosong)"),
      h("dt", {}, "WER"),
      h("dd", {}, `${(a.wer * 100).toFixed(0)}% (S ${a.substitutions}, D ${a.deletions}, I ${a.insertions})`),
      h("dt", {}, "Jeda teks (median, p95)"),
      h("dd", {}, `${fmt(percentile(o.lags, 50))}, ${fmt(percentile(o.lags, 95))}`),
      h("dt", {}, "Waktu hitung per detik audio (RTF)"),
      h("dd", {}, `${rtf} dengan ${app.model.threads} thread`),
      h("dt", {}, "Akhir giliran"),
      h("dd", {}, o.reason),
    ),
    h("p.tech-note", {}, "Semua angka ini diukur saat itu juga di perangkat ini."),
  );
}
