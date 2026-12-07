/**
 * On phones the UI covers much of the screen. This reports the free band
 * between two elements to the 3D stage so the characters stand inside it.
 */
import { app } from "../app";

const small = window.matchMedia("(max-width: 820px), (max-height: 540px), (max-aspect-ratio: 9/10)");

/**
 * With `always`, the band is used on every screen size, not only on phones.
 * The band may be null (too small: keep the last one) or "default" (UI floats
 * over the scene: use the default framing).
 */
export function followArea(band: () => { top: number; bottom: number } | "default" | null, watch: Element[], always = false): () => void {
  let frame = 0;
  const update = () => {
    cancelAnimationFrame(frame);
    // offsetTop based readers are not disturbed by entrance transforms.
    frame = requestAnimationFrame(() => {
      if (!always && !small.matches) return app.stage.setArea(null);
      const b = band();
      if (b === "default") app.stage.setArea(null);
      else if (b) app.stage.setArea({ top: Math.round(b.top), bottom: Math.round(b.bottom) });
    });
  };
  const ro = new ResizeObserver(update);
  watch.forEach((el) => ro.observe(el));
  window.addEventListener("resize", update);
  update();
  return () => {
    cancelAnimationFrame(frame);
    ro.disconnect();
    window.removeEventListener("resize", update);
    app.stage.setArea(null);
  };
}
