/**
 * Level run: all spells of a level, one after another, with no button between
 * them. The mic opens by itself for each spell. The result of each spell floats
 * over the ghoul (stars, clear words, unclear words) next to its HP bar, and the
 * next spell follows. Words to practise and the technical numbers wait for the
 * summary at the end of the run.
 */
import { app } from "../app";
import { CHAPTERS, type PracticeWord, type Scroll } from "../game/content";
import { listen, percentile, type Outcome, type Turn } from "../game/listen";
import { progress } from "../game/progress";
import { GHOUL_HP, PLAYER_HP, runScrolls, scoreTurn, summarize, type RunSummary, type TurnResult, type WeakWord } from "../game/run";
import { sfx } from "../game/sfx";
import { KIND_LABEL, SHARDS } from "../game/spells";
import { finalAlignment, liveProgress, normalizeWords, type FinalAlignment } from "../reading/align";
import { followArea } from "./area";
import { fitOneLine } from "./fit";
import { playStory, storyBefore, storyDue } from "./friend";
import { clear, fill, h, icon } from "./dom";
import { mapScreen, selectChapter, stars } from "./map";
import { openPractice } from "./practice";
import { transcriptBox } from "./transcript";
import { voiceIcon } from "./voice";
import { playback } from "../audio/playback";
import { explain, muteButton, readingScreen, TURN_SECONDS } from "./reading";

type State = "waiting" | "listening" | "casting" | "review" | "paused" | "summary";

/** Game feel, not measurements. */
const STUCK_MS = 4000;
/** How long the result stays over the ghoul before the next spell. */
const POP_MS = 1500;
/** The new sentence shows this long before the mic opens, so the eyes can find the first word. */
const LOOK_MS = 450;

const LOST_TITLE = "Kamu kalah. Nyawamu habis.";

const RUN_TITLES = [
  "Level selesai. Ulangi pelan-pelan, satu kata satu kata.",
  "Level selesai!",
  "Hebat! Level selesai.",
  "Sempurna! Semua kata terdengar jelas.",
];

/** The word as written in the scroll (without punctuation). One word per token, see tests/content.test.ts. */
const shownWord = (s: Scroll, index: number) => (s.text.split(" ")[index] ?? "").replace(/[^A-Za-z']/g, "");

function practiceWord(s: Scroll, word: string, index: number): PracticeWord {
  const shown = shownWord(s, index) || word;
  return s.words.find((p) => p.word === word) ?? { word, say: shown, sound: null, display: shown };
}

function popTitle(r: TurnResult): string {
  if (r.scroll.spell.kind === "defense") {
    if (r.blocked === SHARDS) return "Semua es tertahan!";
    if (r.blocked === 0) return "Perisainya belum jadi";
    return `${r.blocked} dari ${SHARDS} es tertahan`;
  }
  if (r.hpAfter === 0) return r.stars === 3 ? "Sempurna! Hantu lenyap" : "Hantu lenyap!";
  if (r.damage === 0) return "Mantranya padam";
  return ["Mantranya lemah", "Sepertiga nyawa hantu hilang", "Setengah nyawa hantu hilang!", "Sempurna!"][r.stars];
}

/** Space (CSS px) between the top of a head and the HP bar above it. */
const HP_GAP = 22;

export function runScreen(root: HTMLElement, chapterIndex: number): () => void {
  const chapter = CHAPTERS[chapterIndex];
  const order = runScrolls(chapter);
  const results: TurnResult[] = [];
  /** The player's voice per turn, same order as results; in memory only. */
  const clips: Float32Array[] = [];
  /** Spell cards this run opened on the map (read here for the first time). */
  let freshCards = 0;
  let state: State = "waiting";
  let alive = true;
  /** Index in `order` of the spell being read. */
  let at = 0;
  let hp = GHOUL_HP;
  let playerHp = PLAYER_HP;
  let ghouls = 0;
  let turn: Turn | null = null;
  let abortTurn: (() => void) | null = null;
  let pauseWanted = false;
  let pauseReason = "";
  let resume: (() => void) | null = null;
  let modelWaiter: (() => void) | null = null;

  const timers = new Set<number>();
  const wait = (ms: number) =>
    new Promise<void>((r) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        r();
      }, ms);
      timers.add(id);
    });

  app.stage.setMode("battle");
  app.stage.setMood(chapter.id);

  /** Every way out to the map opens it on this level. */
  const toMap = () => {
    selectChapter(chapterIndex);
    app.show(mapScreen);
  };

  // ------------------------------------------------------------ over the ghoul

  const hpFill = h("i.hp-fill");
  const hpTrail = h("i.hp-trail");
  const hpBar = h("span.hp", { role: "meter", "aria-label": "Nyawa hantu", "aria-valuemin": "0", "aria-valuemax": "100" }, hpTrail, hpFill);
  const foeName = h("span.foe-name");
  const foeHp = h("div.foe-hp.gone", {}, foeName, hpBar);
  const pop = h("div.foe-pop", { role: "status" });
  const foe = h("div.foe", { hidden: true }, pop, foeHp);

  const meFill = h("i.hp-fill");
  const meTrail = h("i.hp-trail");
  const meBar = h("span.hp", { role: "meter", "aria-label": "Nyawamu", "aria-valuemin": "0", "aria-valuemax": String(PLAYER_HP) }, meTrail, meFill);
  const meNum = h("span.me-num");
  const meHp = h("div.foe-hp.me-hp", {}, h("img.me-heart", { src: `${import.meta.env.BASE_URL}assets/heart.png`, alt: "" }), h("span.me-label", {}, "Kamu"), meBar, meNum);
  /** Holder that follows the cat witch's head; the bar inside keeps its own shake animation. */
  const me = h("div.me", {}, meHp);

  /** A heart with the HP lost rises from the cat witch and fades. */
  const floatHurt = (lost: number) => {
    const a = app.stage.catAnchor();
    const el = h(
      "div.cat-hurt",
      { role: "status", "aria-label": `Nyawamu berkurang ${lost}` },
      h("img", { src: `${import.meta.env.BASE_URL}assets/heart.png`, alt: "" }),
      `-${lost}`,
    );
    // Starts just above her HP bar, which sits on her hat.
    el.style.left = `${Math.round(a.x)}px`;
    el.style.top = `${Math.round(a.y - HP_GAP - me.offsetHeight - 24)}px`;
    hurtLayer.append(el);
    el.addEventListener("animationend", () => el.remove());
  };
  const hurtLayer = h("div.hurt-layer", { "aria-live": "polite" });

  const setPlayerHp = (value: number, lost = 0) => {
    const f = value / PLAYER_HP;
    for (const el of [meFill, meTrail]) el.style.transform = `scaleX(${f})`;
    meBar.setAttribute("aria-valuenow", String(value));
    meNum.textContent = `${value}/${PLAYER_HP}`;
    meHp.dataset.low = String(f > 0 && f <= 0.3);
    if (lost > 0) {
      floatHurt(lost);
      meHp.classList.remove("hurt");
      void meHp.offsetWidth;
      meHp.classList.add("hurt");
    }
  };
  setPlayerHp(PLAYER_HP);

  const setHp = (f: number, instant = false) => {
    for (const el of [hpFill, hpTrail]) {
      if (instant) el.style.transition = "none";
      el.style.transform = `scaleX(${f})`;
      if (instant) {
        void el.offsetWidth;
        el.style.transition = "";
      }
    }
    hpBar.setAttribute("aria-valuenow", String(Math.round(f * 100)));
    foeHp.dataset.low = String(f > 0 && f <= 0.3);
  };

  let popTimer = 0;
  const showPop = (r: TurnResult) => {
    clear(pop);
    const weak = r.alignment.words.flatMap((w, k) => (w.status === "correct" ? [] : [shownWord(r.scroll, k) || w.word])).slice(0, 3);
    fill(
      pop,
      stars(r.stars),
      h("p.pop-title", {}, popTitle(r)),
      h("p.pop-sub", {}, `${r.correct} dari ${r.total} kata jelas`),
      weak.length ? h("p.pop-weak", { lang: "en" }, ...weak.map((w) => h("span", {}, w))) : null,
    );
    pop.classList.remove("show");
    void pop.offsetWidth;
    pop.classList.add("show");
    window.clearTimeout(popTimer);
    popTimer = window.setTimeout(() => pop.classList.remove("show"), POP_MS + 900);
  };
  const hidePop = () => {
    window.clearTimeout(popTimer);
    pop.classList.remove("show");
  };

  /** Puts `el` centred just above a head point, kept on screen and below the top bar. */
  const placeOver = (el: HTMLElement, at: { x: number; y: number }) => {
    const half = el.offsetWidth / 2 + 8;
    const x = Math.min(Math.max(at.x, half), window.innerWidth - half);
    // Never under the top bar; then it may cover the top of the head, which is fine.
    const y = Math.max(at.y - HP_GAP, 62 + el.offsetHeight);
    el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) translate(-50%, -100%)`;
  };

  // The HUD stays where the ghoul was last seen, so "Hantu lenyap!" stays readable while it dissolves.
  let lastAnchor: { x: number; y: number } | null = null;
  let raf = 0;
  const follow = () => {
    raf = requestAnimationFrame(follow);
    if (!me.hidden) placeOver(me, app.stage.catAnchor());
    const a = app.stage.ghoulAnchor();
    foeHp.classList.toggle("gone", !a);
    if (a) lastAnchor = a;
    if (!lastAnchor) return;
    foe.hidden = false;
    placeOver(foe, lastAnchor);
  };
  raf = requestAnimationFrame(follow);

  const nextGhoul = async () => {
    hp = GHOUL_HP;
    ghouls++;
    hidePop();
    foeName.textContent = `Hantu ${ghouls}`;
    setHp(1, true);
    await app.stage.summonGhoul(chapter.ghouls[(ghouls - 1) % chapter.ghouls.length]);
  };

  // ------------------------------------------------------------ the sheet

  const where = h("p.where");
  const track = h(
    "ol.track",
    { "aria-label": "Mantra di level ini" },
    ...order.map((s) => h("li.pip", { dataset: { kind: s.spell.kind }, title: s.spell.name })),
  );
  const spellHead = h("p.spell-head");
  const sentenceBox = h("div.sentence-box");
  // Playing back your own reading holds the run before the next spell, until you tap outside the transcript.
  const tr = transcriptBox({ onPlay: () => holdForReview() });
  const meter = h("div.meter", { "aria-hidden": "true" }, ...Array.from({ length: 7 }, () => h("i")));
  const action = h("button.btn.btn-primary.btn-cast", { type: "button" });
  const hint = h("p.hint");
  // The pause is a modal over the dimmed battle: the scene and the sheet stay as they are.
  const pausePanel = h("dialog.pause-panel", { "aria-labelledby": "pause-title" }) as HTMLDialogElement;
  const summaryBox = h("div.run-summary", { hidden: true });
  const parchment = h("div.parchment.run-sheet", {}, tr.button, track, tr.panel, spellHead, sentenceBox, h("div.controls", {}, meter, action), hint, summaryBox);
  const pauseBtn = h("button.btn.btn-ghost", { type: "button" });

  const paint = () => {
    parchment.dataset.state = state;
    clear(action);
    if (state === "listening") action.append(icon("mic"), "Selesai membaca");
    else if (state === "casting") action.append("Mantra dilepas...");
    else if (state === "review") action.append(icon("play"), "Lanjut");
    else if (app.model.status !== "ready") action.append(app.model.status === "failed" ? "Model gagal dimuat" : "Menyiapkan telinga sihir...");
    else action.append("Bersiap...");
    action.disabled = state !== "listening" && state !== "review";
    clear(pauseBtn);
    pauseBtn.append(...(state === "summary" ? [icon("back"), "Peta"] : [icon("pause"), "Jeda"]));
    pauseBtn.disabled = state === "paused";
  };

  // ------------------------------------------------------------ one sentence

  let spans: HTMLSpanElement[] = [];
  let ref: string[] = [];
  let litOnce = new Set<number>();
  let lastCursor = 0;
  let lastAdvanceAt = 0;
  let stuckShown = false;
  /** Words were already heard in the reading that is open now. */
  let heardWords = false;

  /** Re-fits the sentence that is on screen (a new window size, or the first frame after it was added). */
  let fitNow: () => void = () => {};
  const onResize = () => fitNow();
  window.addEventListener("resize", onResize);

  const showSpell = (s: Scroll) => {
    ref = normalizeWords(s.text);
    clear(spellHead);
    spellHead.append(
      h("span.spell-badge", { dataset: { element: s.spell.element } }, s.spell.name),
      h("span.spell-kind", { dataset: { kind: s.spell.kind } }, KIND_LABEL[s.spell.kind]),
      h("span.spell-effect", {}, s.spell.effect),
    );
    const sentence = h("p.sentence.enter", { lang: "en" });
    spans = s.text.split(" ").map((token, k) => {
      const span = h("span.word", { dataset: { i: String(k) } }, token);
      sentence.append(span, " ");
      return span;
    });
    clear(sentenceBox);
    sentenceBox.append(sentence);
    fitNow = () => fitOneLine(sentence);
    fitNow();
    requestAnimationFrame(fitNow);
    tr.set("");
    clear(where);
    where.append(h("span.where-title", {}, chapter.title), ` Mantra ${at + 1} dari ${order.length}`);
    [...track.children].forEach((pip, k) => pip.classList.toggle("now", k === at));
    app.stage.prepareSpell(s.spell);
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
    if (normalizeWords(text).length > 0) heardWords = true;
  };

  const paintFinal = (a: FinalAlignment) => {
    spans.forEach((s, i) => {
      const w = a.words[i];
      s.classList.remove("here");
      s.classList.toggle("lit", w.status === "correct");
      s.classList.toggle("sub", w.status === "substituted");
      s.classList.toggle("miss", w.status === "missed");
      if (w.status === "substituted") s.title = `Terdengar: ${w.heard}`;
    });
  };

  const setLevel = (level: number) => {
    app.stage.setLevel(level);
    const bars = meter.children;
    for (let i = 0; i < bars.length; i++) bars[i].classList.toggle("on", level * bars.length > i + 0.2);
    if (state === "listening" && !stuckShown && level > 0.2 && lastCursor > 0 && lastCursor < ref.length && performance.now() - lastAdvanceAt > STUCK_MS) {
      stuckShown = true;
      hint.textContent = "Kata ini sulit ya? Lanjut saja ke kata berikutnya. Nanti kita latih kata ini.";
    }
  };

  /** Listens to one reading. Resolves null when the turn was dropped (pause). */
  const listenTurn = (s: Scroll): Promise<Outcome | null> =>
    new Promise((resolve) => {
      litOnce = new Set();
      lastCursor = 0;
      lastAdvanceAt = performance.now();
      stuckShown = false;
      heardWords = false;
      spans[0]?.classList.add("here");
      hint.textContent =
        s.spell.kind === "defense" ? "Hantu menyiapkan es! Baca mantra pelindung dengan jelas." : "Baca mantranya. Setiap kata yang jelas menambah kekuatan.";
      app.stage.beginSpell();
      app.stage.setListening(true);
      state = "listening";
      paint();
      let settled = false;
      const settle = (o: Outcome | null) => {
        if (settled) return;
        settled = true;
        turn = null;
        abortTurn = null;
        app.stage.setListening(false);
        resolve(o);
      };
      const t = listen(app.asr, app.source, {
        maxSeconds: TURN_SECONDS(ref.length),
      hotwords: ref,
        silenceFrames: 40,
        noSpeechSeconds: 10,
        onPartial: (p) => paintLive(p.text),
        onLevel: setLevel,
        completeAfterMs: (text) => {
          const live = liveProgress(ref, text);
          if (live.cursor < ref.length) return null;
          return live.matched.has(ref.length - 1) ? 450 : 900;
        },
      });
      turn = t;
      abortTurn = () => {
        t.cancel();
        settle(null);
      };
      void t.done.then(settle);
    });

  // ------------------------------------------------------------ one spell

  /** Scores the reading, plays the spell at that strength, then the ghoul reacts. */
  const castTurn = async (s: Scroll, o: Outcome) => {
    state = "casting";
    paint();
    hint.textContent = "";
    paintLive(o.final.text);
    tr.setVoice(o.audio);
    const a = finalAlignment(ref, o.final.text);
    const r: TurnResult = {
      scroll: s,
      alignment: a,
      heard: o.final.text,
      ...scoreTurn(s, a, hp, playerHp, chapter.level),
      lags: o.lags,
      audioSeconds: o.final.audioSeconds,
      computeMs: o.final.computeMs,
      reason: o.reason,
    };
    results.push(r);
    clips.push(o.audio);
    progress.record(
      {
        at: new Date().toISOString(),
        kind: "scroll",
        id: s.id,
        reference: ref.join(" "),
        heard: o.final.text,
        wer: a.wer,
        substitutions: a.substitutions,
        deletions: a.deletions,
        insertions: a.insertions,
        correctWords: r.correct,
        totalWords: r.total,
        lagMedianMs: percentile(o.lags, 50),
        lagP95Ms: percentile(o.lags, 95),
        audioSeconds: o.final.audioSeconds,
        computeMs: o.final.computeMs,
        threads: app.model.threads,
        run: true,
      },
      // Stars are kept only when the whole run is finished.
      null,
    );
    // The card opens now, so a lost run still leaves the spells it reached to practise.
    if (!progress.canPractice(chapter.id, s.id)) freshCards++;
    progress.markRead(s.id);
    paintFinal(a);
    (track.children[at] as HTMLElement).dataset.stars = String(r.stars);
    if (r.correct < r.total) sfx.soft();

    sfx.spell(s.spell.id, s.spell.element, r.power);
    await app.stage.releaseSpell(r.power);
    if (!alive) return;
    hp = r.hpAfter;
    setHp(hp / GHOUL_HP);
    showPop(r);
    if (s.spell.kind === "attack" && r.damage > 0 && hp > 0) sfx.hit(r.stars);
    // Shards that got through already hit the witch in the defense animation.
    if (s.spell.kind === "defense") hurtPlayer(r);
    if (s.spell.kind === "attack" && r.damage > 0 && hp === 0) {
      sfx.banish();
      await wait(350);
      await app.stage.banishGhoul();
      if (!alive) return;
      // More spells to read: the next ghoul walks in.
      if (at < order.length - 1) await nextGhoul();
      return;
    }
    if (r.blocked === SHARDS) sfx.shield();
    // Attacks are never answered: the ghoul only strikes on defense turns.
    await wait(POP_MS);
  };

  const hurtPlayer = (r: TurnResult) => {
    if (r.playerDamage <= 0) return;
    playerHp = r.playerHpAfter;
    setPlayerHp(playerHp, r.playerDamage);
    sfx.hurt();
  };

  // ------------------------------------------------------------ pause

  const showPausePanel = () => {
    clear(pausePanel);
    pausePanel.append(
      h("h2#pause-title.pause-title", {}, pauseReason ? "Permainan berhenti sebentar" : "Permainan dijeda"),
      // One sentence per line, so a narrow panel never leaves a single word on its own line.
      pauseReason
        ? h("p.pause-why", {}, pauseReason)
        : h("p.pause-why", {}, h("span", {}, `Kamu di mantra ${at + 1} dari ${order.length}.`), " ", h("span", {}, "Lanjutkan kapan saja.")),
      h(
        "div.result-actions",
        {},
        h("button.btn.btn-quiet", { type: "button", onclick: toMap }, "Keluar ke peta"),
        h("button.btn.btn-primary", { type: "button", onclick: () => resume?.() }, icon("play"), "Lanjut"),
      ),
      h("p.pause-note", {}, "Bintang level ini disimpan setelah mantra terakhir."),
    );
    if (!pausePanel.open) pausePanel.showModal();
    (pausePanel.querySelector(".btn-primary") as HTMLButtonElement).focus();
  };

  const pausedUntilResume = () =>
    new Promise<void>((done) => {
      state = "paused";
      hidePop();
      showPausePanel();
      paint();
      resume = () => {
        resume = null;
        pauseWanted = false;
        pauseReason = "";
        if (pausePanel.open) pausePanel.close();
        sfx.tap();
        done();
      };
    });

  const requestPause = () => {
    if (state === "paused" || state === "summary" || pauseWanted) return;
    pauseWanted = true;
    // Esc or a hidden tab during a review: end the review, then the pause takes over.
    if (state === "review") return endReview?.();
    if (state === "listening") {
      // Once words were heard, a pause cannot throw the reading away: it is scored
      // as read so far, and the game pauses after the spell. Otherwise Esc, Jeda or
      // switching tabs would give a free retry of any spell that was going badly.
      if (heardWords) {
        hint.textContent = "Jeda setelah mantra ini. Kata yang sudah terdengar tetap dinilai.";
        turn?.stop();
      } else abortTurn?.();
    } else if (state === "casting") hint.textContent = "Jeda setelah mantra ini.";
  };

  // ------------------------------------------------------------ listening back

  /** The player pressed "Dengar suaramu": the next spell waits until they are done. */
  let reviewWanted = false;
  let endReview: (() => void) | null = null;

  const holdForReview = () => {
    if (state !== "casting" && state !== "review") return;
    reviewWanted = true;
    hint.textContent = "Dengarkan dulu sampai selesai. Ketuk di luar kotak transkrip untuk lanjut.";
  };

  /** Waits until the player taps anywhere outside the transcript card, or presses Lanjut. */
  const reviewDone = () =>
    new Promise<void>((resolve) => {
      state = "review";
      paint();
      hint.textContent = "Dengarkan dulu sampai selesai. Ketuk di luar kotak transkrip untuk lanjut.";
      const onDown = (e: PointerEvent) => {
        if (tr.card.contains(e.target as Node)) return;
        endReview?.();
      };
      endReview = () => {
        document.removeEventListener("pointerdown", onDown, true);
        endReview = null;
        reviewWanted = false;
        hint.textContent = "";
        state = "waiting";
        paint();
        resolve();
      };
      // Capture: a tap on the stage or the pause button also ends the review first.
      document.addEventListener("pointerdown", onDown, true);
    });

  // ------------------------------------------------------------ the run

  const modelReady = () => (app.model.status === "ready" ? Promise.resolve() : new Promise<void>((r) => (modelWaiter = r)));

  const play = async () => {
    showSpell(order[0]);
    hint.textContent = app.replay ? "Mode replay: suara diambil dari file WAV, bukan mikrofon." : "Hantu datang... bersiaplah membaca.";
    await Promise.all([modelReady(), nextGhoul()]);
    while (alive && at < order.length) {
      if (pauseWanted) await pausedUntilResume();
      if (!alive) return;
      const s = order[at];
      // A fresh sentence (also after a pause: the dropped reading starts over).
      showSpell(s);
      state = "waiting";
      paint();
      await wait(LOOK_MS);
      if (!alive) return;
      if (pauseWanted) continue;
      const o = await listenTurn(s);
      if (!alive) return;
      if (!o || o.reason === "error" || o.reason === "nospeech" || !o.final.text) {
        // The half built spell goes away; this spell is read again after the pause.
        app.stage.prepareSpell(s.spell);
        if (!o) continue;
        // Nobody read: stop and wait instead of burning through the spells.
        // (A pause the player asked for keeps its own panel text.)
        if (pauseWanted && o.reason === "manual") continue;
        pauseWanted = true;
        pauseReason =
          o.reason === "error"
            ? `Ada masalah: ${o.error}. Muat ulang halaman jika terus terjadi.`
            : "Belum terdengar suara. Pastikan mikrofon aktif, lalu baca sedikit lebih keras.";
        continue;
      }
      await castTurn(s, o);
      at++;
      if (playerHp === 0) break;
      if (reviewWanted) await reviewDone();
      if (!alive) return;
    }
    if (!alive) return;
    if (playerHp === 0) await lose();
    else await finish();
  };

  /** The witch fell before the last spell: no stars are kept, the run can be played again. */
  const lose = async () => {
    const sum = summarize(results);
    state = "summary";
    cancelAnimationFrame(raf);
    foe.hidden = true;
    me.hidden = true;
    paint();
    await app.stage.catFall(() => sfx.vanish());
    if (!alive) return;
    await app.stage.ghoulFlee();
    if (!alive) return;
    showSummary(sum);
  };

  let removeReveal: (() => void) | null = null;
  const finish = async () => {
    const sum = summarize(results);
    const before = storyBefore(chapterIndex);
    progress.finishRun(
      chapter.id,
      results.map((r) => [r.scroll.id, r.stars]),
      { stars: sum.stars, banished: sum.banished },
    );
    const story = storyDue(chapterIndex, before);
    // The run is over: no pause, no HUD over the ghoul.
    state = "summary";
    cancelAnimationFrame(raf);
    foe.hidden = true;
    me.hidden = true;
    paint();
    await app.stage.ghoulFlee();
    if (!alive) return;
    if (story) {
      // A freed friend (and, after the last level, the ending) gets the whole screen first; the summary waits for "Lanjut".
      parchment.hidden = true;
      sfx.win();
      app.stage.celebrate();
      await playStory(root.querySelector("section.run") ?? root, chapterIndex, before, (r) => (removeReveal = r));
      if (!alive) return;
      parchment.hidden = false;
    } else if (sum.stars >= 2) {
      sfx.win();
      app.stage.celebrate();
    }
    showSummary(sum);
  };

  // ------------------------------------------------------------ summary

  const showSummary = (sum: RunSummary) => {
    state = "summary";
    cancelAnimationFrame(raf);
    foe.hidden = true;
    const next = sum.lost ? undefined : CHAPTERS[chapterIndex + 1];
    const weak = sum.weak.slice(0, 6);
    clear(summaryBox);
    fill(
      summaryBox,
      h("p.run-kicker", {}, `${chapter.place}: ${chapter.title}`),
      h(
        "div.result-head",
        {},
        stars(sum.stars),
        h(
          "div",
          {},
          h("p.result-title", {}, sum.lost ? LOST_TITLE : RUN_TITLES[sum.stars]),
          h("p.result-sub", {}, `${sum.correct} dari ${sum.total} kata terdengar jelas.`),
        ),
      ),
      sum.lost
        ? h("p.lost-note", {}, `Kamu sampai di mantra ${results.length} dari ${order.length}. Bintang level ini tidak disimpan. Baca mantra pelindung lebih jelas supaya es tidak tembus.`)
        : null,
      h(
        "ul.run-stats",
        {},
        h("li", {}, h("b", {}, `${sum.correct}/${sum.total}`), h("span", {}, "kata jelas")),
        h("li", {}, h("b", {}, String(sum.banished)), h("span", {}, "hantu dikalahkan")),
        h("li", {}, h("b", {}, `${sum.blocked}/${sum.shards}`), h("span", {}, "es ditahan")),
        h("li", {}, h("b", {}, `${sum.playerHp}/${PLAYER_HP}`), h("span", {}, "sisa nyawa")),
      ),
      freshCards > 0
        ? h("p.unlock", {}, icon("star"), `${freshCards} kartu mantra baru terbuka di peta. Latih satu per satu sampai bintang tiga.`)
        : null,
      next ? starGate(chapterIndex) : null,
      h("p.run-list-note", {}, sum.lost ? "Mantra yang sempat dibaca." : "Mantra di level ini. Ketuk mantra untuk melatihnya sendiri."),
      h(
        "ol.run-spells",
        {},
        ...results.map((r, k) => {
          const open = progress.canPractice(chapter.id, r.scroll.id);
          const body = [
            h("span.rs-name", {}, r.scroll.spell.name),
            h("span.rs-words", {}, `${r.correct}/${r.total}`),
            open ? stars(r.stars) : h("span.rs-lock", { title: "Baca mantra ini di level dulu" }, icon("lock")),
          ];
          return h(
            "li",
            {},
            open
              ? h("button.run-spell", { type: "button", onclick: () => app.show((root2) => readingScreen(root2, r.scroll.id)) }, ...body)
              : h("span.run-spell.locked", {}, ...body),
            voiceIcon(clips[k], r.scroll.spell.name),
          );
        }),
      ),
      weak.length
        ? h(
            "div.practice-row",
            {},
            h("span.practice-label", {}, "Latih kata kuning:"),
            ...weak.map((w) => {
              const p = practiceWord(w.scroll, w.word, w.index);
              return h("button.chip", { type: "button", onclick: () => openPractice(p) }, p.display ?? p.word);
            }),
          )
        : null,
      h(
        "div.result-actions",
        {},
        h(
          sum.lost ? "button.btn.btn-primary" : "button.btn.btn-quiet",
          { type: "button", onclick: () => app.show((r) => runScreen(r, chapterIndex)) },
          sum.lost ? "Coba lagi" : "Main lagi",
        ),
        sum.lost ? h("button.btn.btn-quiet", { type: "button", onclick: toMap }, "Kembali ke peta") : h("button.btn.btn-quiet", { type: "button", onclick: toMap }, "Sempurnakan mantra"),
        sum.lost
          ? null
          : next && progress.isUnlocked(chapterIndex + 1)
          ? h("button.btn.btn-primary", { type: "button", onclick: () => app.show((r) => runScreen(r, chapterIndex + 1)) }, "Level berikutnya")
          : next && progress.readyToOpen(chapterIndex + 1)
            ? h("button.btn.btn-primary", { type: "button", onclick: toMap }, icon("lock"), `Buka Level ${next.level}`)
            : h("button.btn.btn-primary", { type: "button", onclick: toMap }, "Kembali ke peta"),
      ),
      sum.weak.length ? whyDetails(sum.weak) : null,
      techDetails(sum, results),
    );
    summaryBox.hidden = false;
    if (pausePanel.open) pausePanel.close();
    paint();
    parchment.scrollTop = 0;
  };

  // ------------------------------------------------------------ wiring

  action.addEventListener("click", () => {
    sfx.tap();
    if (state === "listening") turn?.stop();
    else if (state === "review") endReview?.();
  });
  pauseBtn.addEventListener("click", () => {
    sfx.tap();
    if (state === "summary") toMap();
    else requestPause();
  });

  const onKey = (e: KeyboardEvent) => {
    if (e.repeat || document.querySelector("dialog[open]")) return;
    const tag = (e.target as HTMLElement).tagName;
    if (e.code === "Escape") return requestPause();
    if (e.code !== "Space" || tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON") return;
    e.preventDefault();
    if (state === "listening") turn?.stop();
    else if (state === "paused") resume?.();
    else if (state === "review") endReview?.();
  };
  window.addEventListener("keydown", onKey);
  // Escape in the pause popup resumes (the browser would otherwise just close it).
  pausePanel.addEventListener("cancel", (e) => {
    e.preventDefault();
    resume?.();
  });
  // Switching tabs pauses: the run should not go on without the player.
  const onVisibility = () => document.hidden && requestPause();
  document.addEventListener("visibilitychange", onVisibility);

  const offModel = app.onModel(() => {
    if (app.model.status === "ready" && modelWaiter) {
      const w = modelWaiter;
      modelWaiter = null;
      w();
    }
    if (app.model.status === "failed") {
      clear(hint);
      hint.append("Telinga sihir gagal dimuat. ", h("button.link", { type: "button", onclick: () => app.loadModel() }, "Coba lagi"));
    }
    paint();
  });

  root.append(
    h(
      "section.reading.run",
      { "aria-label": `${chapter.title}, level ${chapter.level}` },
      h("header.topbar", {}, pauseBtn, where, muteButton()),
      foe,
      me,
      hurtLayer,
      parchment,
      pausePanel,
    ),
  );
  paint();

  const offArea = followArea(() => {
    const bottom = window.innerHeight - parchment.offsetHeight - 22;
    // The summary sits in the middle of the screen over the scene: default framing,
    // so the forest is never pushed up and cut off under a tall sheet.
    if (state === "summary") return "default";
    // Room above the ghoul for its HP bar and the result.
    const top = 72 + (window.innerWidth < 640 ? 88 : 118);
    return bottom - top < 110 ? null : { top, bottom };
  }, [parchment], true);

  void play();

  return () => {
    alive = false;
    endReview?.();
    playback.stop();
    abortTurn?.();
    turn?.cancel();
    timers.forEach((id) => window.clearTimeout(id));
    window.clearTimeout(popTimer);
    cancelAnimationFrame(raf);
    app.stage.dismissGhoul();
    app.stage.catRecover();
    app.stage.setListening(false);
    app.stage.clearFriend();
    removeReveal?.();
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("resize", onResize);
    document.removeEventListener("visibilitychange", onVisibility);
    offModel();
    offArea();
  };
}

/** Stars of this level against what the next level needs: ready to open, or how many to go. */
function starGate(chapterIndex: number): HTMLElement {
  const chapter = CHAPTERS[chapterIndex];
  const next = CHAPTERS[chapterIndex + 1];
  const { got } = progress.chapterStars(chapter.id);
  const need = progress.starsNeeded(chapterIndex);
  if (progress.isUnlocked(chapterIndex + 1)) return h("p.unlock", {}, icon("play"), `Level ${next.level} sudah terbuka: ${next.title}`);
  if (progress.readyToOpen(chapterIndex + 1))
    return h("p.unlock.ready", {}, icon("lock"), `${got} bintang, cukup untuk Level ${next.level}! Siap dibuka di peta.`);
  return h(
    "div.star-gate",
    {},
    h("p.sg-text", {}, icon("star"), ` ${got}/${need} bintang. Butuh ${need - got} lagi untuk membuka Level ${next.level}.`),
    h("span.sg-bar", { role: "meter", "aria-valuemin": "0", "aria-valuemax": String(need), "aria-valuenow": String(got), "aria-label": "Bintang level ini" }, h("i", { style: `width:${Math.round((100 * got) / need)}%` })),
    h("p.sg-hint", {}, "Latih mantra yang bintangnya sedikit, bintangnya ikut dihitung. Ga perlu ulang dari awal."),
  );
}

function whyDetails(weak: WeakWord[]): HTMLElement {
  return h(
    "details.why",
    {},
    h("summary", {}, "Lihat yang perlu diperbaiki"),
    h(
      "ul.word-notes",
      {},
      ...weak.slice(0, 8).map((w) => {
        const note = explain(w.result, practiceWord(w.scroll, w.word, w.index));
        if (w.misses > 1) note.append(h("small.misses", {}, `${w.misses} kali`));
        return h("li", {}, note);
      }),
    ),
  );
}

function techDetails(sum: RunSummary, turns: TurnResult[]): HTMLElement {
  const fmt = (v: number | null) => (v === null ? "tidak ada" : `${Math.round(v)} ms`);
  const reasons = Object.entries(sum.reasons)
    .map(([k, n]) => `${k} ${n}`)
    .join(", ");
  return h(
    "details.tech",
    {},
    h("summary", {}, "Detail teknis"),
    h(
      "dl",
      {},
      h("dt", {}, "WER seluruh level"),
      h("dd", {}, `${(sum.wer * 100).toFixed(0)}% (S ${sum.substitutions}, D ${sum.deletions}, I ${sum.insertions}, N ${sum.total})`),
      h("dt", {}, "Jeda teks (median, p95)"),
      h("dd", {}, `${fmt(sum.lagMedianMs)}, ${fmt(sum.lagP95Ms)}`),
      h("dt", {}, "Waktu hitung per detik audio (RTF)"),
      h("dd", {}, `${sum.rtf === null ? "tidak ada" : sum.rtf.toFixed(2)} dengan ${app.model.threads} thread`),
      h("dt", {}, "Akhir giliran"),
      h("dd", {}, reasons || "tidak ada"),
    ),
    h(
      "table.turns",
      {},
      h("thead", {}, h("tr", {}, h("th", {}, "Mantra"), h("th", {}, "Transkrip akhir"), h("th", {}, "WER"))),
      h(
        "tbody",
        {},
        ...turns.map((t) =>
          h(
            "tr",
            {},
            h("td", {}, t.scroll.spell.name),
            h("td", { lang: "en" }, t.heard || "(kosong)"),
            h("td", {}, `${(t.alignment.wer * 100).toFixed(0)}%`),
          ),
        ),
      ),
    ),
    h("p.tech-note", {}, "Semua angka ini diukur saat itu juga di perangkat ini."),
  );
}
