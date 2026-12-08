/**
 * Word practice: one word, its easy respelling with the trained sound in
 * colour, a mouth hint, an optional local example voice, and a try. The check
 * is what the ASR heard (closed set: is the target word in the transcript).
 * Phoneme level scoring (Jalur B) is the next step, see docs/ROADMAP.md.
 */
import { app } from "../app";
import { parseSay, SOUNDS, type PracticeWord } from "../game/content";
import { listen, percentile, type Turn } from "../game/listen";
import { progress } from "../game/progress";
import { sfx } from "../game/sfx";
import { hasVoice, speak } from "../game/voice";
import { joinCompounds, normalizeWords, sameWord } from "../reading/align";
import { clear, h, icon } from "./dom";

export function openPractice(p: PracticeWord): void {
  const sound = p.sound ? SOUNDS[p.sound] : null;
  /** The word was heard, also as a homophone or split in two ("whirl pool"). */
  const heardWord = (text: string) => joinCompounds([p.word], normalizeWords(text)).some((w) => sameWord(p.word, w));
  const segments = parseSay(p.say);
  const say = h("p.say", { "aria-label": `Cara baca: ${p.say.replace(/[[\]]/g, "")}`, hidden: !segments.some((x) => x.focus) });
  for (const seg of segments) say.append(seg.focus ? h("mark", {}, seg.text) : seg.text);
  const feedback = h("p.practice-feedback", { "aria-live": "polite" });
  const tryBtn = h("button.btn.btn-primary", { type: "button" }, icon("mic"), "Ucapkan");
  const listenBtn = h("button.btn.btn-quiet", { type: "button", hidden: !hasVoice(), onclick: () => speak(p.word) }, icon("speaker"), "Dengar contoh");
  const slowBtn = h("button.btn.btn-quiet", { type: "button", hidden: true, onclick: () => speak(p.word, 0.5) }, icon("speaker"), "Dengar pelan");
  const tip = h("p.practice-tip", { hidden: true });
  const moveOn = h("button.btn.btn-ghost.move-on", { type: "button", hidden: true, onclick: () => dlg.close() }, "Lanjut dulu, latih lagi nanti");
  let turn: Turn | null = null;
  let misses = 0;

  const dlg = h(
    "dialog.practice",
    { "aria-labelledby": "practice-word" },
    h("p.practice-kicker", {}, "Latih kata"),
    h("h2#practice-word.practice-word", { lang: "en" }, p.display ?? p.word),
    say,
    h("p.practice-hint", {}, sound?.hint ?? "Dengarkan contohnya, lalu ucapkan pelan dan jelas."),
    h("div.practice-actions", {}, listenBtn, slowBtn, tryBtn),
    feedback,
    tip,
    moveOn,
    h("button.btn.btn-ghost.dialog-close", { type: "button", onclick: () => dlg.close() }, "Tutup"),
  );

  tryBtn.addEventListener("click", () => {
    if (turn) {
      turn.stop();
      return;
    }
    sfx.tap();
    clear(tryBtn);
    tryBtn.append(icon("mic"), "Mendengarkan...");
    feedback.textContent = "";
    feedback.className = "practice-feedback";
    app.stage.setListening(true);
    turn = listen(app.asr, app.source, {
      maxSeconds: 6,
      silenceFrames: 20,
      noSpeechSeconds: 5,
      onPartial: (q) => (feedback.textContent = q.text ? `Terdengar: ${q.text}` : ""),
      onLevel: (l) => app.stage.setLevel(l),
      completeAfterMs: (text) => (heardWord(text) ? 450 : null),
    });
    void turn.done.then((o) => {
      turn = null;
      app.stage.setListening(false);
      clear(tryBtn);
      tryBtn.append(icon("mic"), "Coba lagi");
      if (o.reason === "error" || !o.final.text) {
        feedback.textContent = o.reason === "error" ? `Ada masalah: ${o.error}` : "Belum terdengar. Coba ucapkan sedikit lebih keras.";
        return;
      }
      const heard = normalizeWords(o.final.text);
      const ok = heardWord(o.final.text);
      progress.record(
        {
          at: new Date().toISOString(),
          kind: "word",
          id: p.word,
          reference: p.word,
          heard: o.final.text,
          wer: ok ? 0 : 1,
          substitutions: ok ? 0 : 1,
          deletions: 0,
          insertions: Math.max(0, heard.length - 1),
          correctWords: ok ? 1 : 0,
          totalWords: 1,
          lagMedianMs: percentile(o.lags, 50),
          lagP95Ms: percentile(o.lags, 95),
          audioSeconds: o.final.audioSeconds,
          computeMs: o.final.computeMs,
          threads: app.model.threads,
        },
        null,
      );
      if (ok) {
        feedback.className = "practice-feedback good";
        feedback.textContent = misses > 0 ? "Terdengar jelas! Latihanmu berhasil." : "Terdengar jelas!";
        sfx.win();
        app.stage.sparkle();
        tip.hidden = true;
        moveOn.hidden = true;
      } else {
        misses++;
        feedback.className = "practice-feedback warn";
        feedback.textContent = `Terdengar "${heard.join(" ")}".${sound?.usualSwap ? ` Bunyi ${sound.label} mungkin jadi ${sound.usualSwap}.` : ""} Coba lagi.`;
        sfx.soft();
        // Help grows with each miss, so nobody gets stuck on one word.
        if (misses >= 2) {
          slowBtn.hidden = !hasVoice();
          const parts = segments.map((x) => x.text).join(" · ");
          tip.textContent = segments.some((x) => x.focus)
            ? `Tip: dengarkan versi pelan, lalu ucapkan per bagian: ${parts}.`
            : "Tip: dengarkan versi pelan, lalu tirukan dengan tempo yang sama.";
          tip.hidden = false;
        }
        if (misses >= 3) {
          tip.textContent += " Wajar kalau sulit. Telinga sihir juga lebih sering salah dengar kata yang diucapkan sendirian daripada di dalam kalimat.";
          moveOn.hidden = false;
        }
      }
    });
  });

  dlg.addEventListener("close", () => {
    turn?.cancel();
    turn = null;
    app.stage.setListening(false);
    speechSynthesis?.cancel();
    dlg.remove();
  });
  document.body.append(dlg);
  dlg.showModal();
  tryBtn.focus();
}
