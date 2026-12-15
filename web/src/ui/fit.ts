/**
 * Keep a sentence on one line on wide screens by lowering its font size a little
 * (never below `minPx`), so the reading card keeps the same height for short and
 * long mantras and the characters above it stay the same size and on the ground.
 * A sentence too long even at `minPx`, and any narrow screen, wraps as usual.
 */
export function fitOneLine(el: HTMLElement, minPx = 24): void {
  el.style.fontSize = "";
  el.style.whiteSpace = "";
  if (window.innerWidth < 700) return;
  el.style.whiteSpace = "nowrap";
  const base = parseFloat(getComputedStyle(el).fontSize);
  const need = el.scrollWidth;
  const have = el.clientWidth;
  if (have === 0 || need <= have) return;
  const size = Math.floor((base * have * 0.98) / need);
  if (size >= minPx) el.style.fontSize = `${size}px`;
  else el.style.whiteSpace = "";
}
