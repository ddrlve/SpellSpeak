/**
 * Example pronunciation through the browser's speech synthesis, using only
 * voices that run on this device (localService). Network voices are skipped so
 * no text or audio leaves the device. If there is no local English voice the
 * Listen button is hidden.
 */
let voice: SpeechSynthesisVoice | null = null;

function pick(): SpeechSynthesisVoice | null {
  if (!("speechSynthesis" in window)) return null;
  const local = speechSynthesis.getVoices().filter((v) => v.localService && v.lang.toLowerCase().startsWith("en"));
  return local.find((v) => v.lang === "en-US") ?? local[0] ?? null;
}

export function initVoice(onChange: () => void): void {
  if (!("speechSynthesis" in window)) return;
  voice = pick();
  speechSynthesis.addEventListener("voiceschanged", () => {
    voice = pick();
    onChange();
  });
}

export const hasVoice = () => voice !== null;

export function speak(text: string, rate = 0.8): void {
  if (!voice) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = rate;
  speechSynthesis.speak(u);
}
