/**
 * Visual check of the spell effects, without a mic: drives the dev stage API
 * (window.__stage, dev builds only) through every spell and saves screenshots
 * at three moments: charged, mid effect, after. Power is fixed by this script;
 * these images show animation, never a reading result.
 *
 * Usage: node tools/spells.mjs <dev url> <outDir> [msedge|chrome] [spell ids,...]
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const [url = "http://localhost:5173/", out = "spells-out", channel = "msedge", only = ""] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

const SPELLS = only
  ? only.split(",")
  : ["fire_burn", "three_flames", "golden_sun", "thunder_strike", "crown_break", "world_of_thunder", "stones_crush", "roots_bind", "whirlpool", "throw_back", "stones_wall", "wind_gust", "roots_lift", "flames_dome"];
/** Moment of the main hit for each spell, in seconds after release. */
const PEAK = { fire_burn: 0.55, three_flames: 0.7, golden_sun: 1.3, thunder_strike: 0.55, crown_break: 0.5, world_of_thunder: 1.1, stones_crush: 1.15, roots_bind: 1.25, whirlpool: 1.2, throw_back: 0.6, stones_wall: 0.75, wind_gust: 0.7, roots_lift: 0.75, flames_dome: 0.75 };

const browser = await chromium.launch({ channel, headless: true, args: ["--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(url);
await page.waitForFunction(() => document.body.classList.contains("booted"));
await page.addStyleTag({ content: "#ui { display: none !important; }" });

await page.evaluate(async () => {
  const { spellById } = await import("/src/game/spells.ts");
  window.__spell = spellById;
  const s = window.__stage;
  s.setMode("battle");
  s.setMood("c1", 0);
});
await page.waitForTimeout(1500);

for (const id of SPELLS) {
  await page.evaluate(async (id) => {
    const s = window.__stage;
    s.dismissGhoul();
    await new Promise((r) => setTimeout(r, 300));
    s.prepareSpell(window.__spell(id));
    await s.summonGhoul(3);
    s.beginSpell();
    s.setListening(true);
    for (const f of [0.25, 0.5, 0.75, 1]) {
      s.chargeWord(f);
      await new Promise((r) => setTimeout(r, 420));
    }
  }, id);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/${id}-1-charged.png` });
  await page.evaluate(() => {
    const s = window.__stage;
    s.setListening(false);
    window.__done = s.releaseSpell(1).then(() => "done");
  });
  await page.waitForTimeout(PEAK[id] * 1000);
  await page.screenshot({ path: `${out}/${id}-2-peak.png` });
  const finished = await page.evaluate(() => Promise.race([window.__done, new Promise((r) => setTimeout(() => r("timeout"), 6000))]));
  await page.screenshot({ path: `${out}/${id}-3-after.png` });
  console.log(`${id}: release ${finished}`);
}
console.log(errors.length ? `Console errors:\n${errors.join("\n")}` : "No console errors.");
await browser.close();
