/**
 * End to end smoke test in a real browser (Microsoft Edge or Chrome) with
 * Chromium's fake mic fed from a WAV file. It starts the level 1 run, checks
 * that the result floats over the ghoul and that the next spell starts without
 * a button, pauses, and saves screenshots. With "full" it plays the whole run
 * to the summary and opens single spell practice. The WAV is a test fixture,
 * never evaluation data.
 *
 * Usage: node tools/e2e.mjs <url> <wav> <outDir> [msedge|chrome] [full]
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const [url = "http://localhost:5180/", wav, out = "e2e-out", channel = "msedge", mode = ""] = process.argv.slice(2);
if (!wav) throw new Error("Pass a WAV file for the fake mic");
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  channel,
  headless: true,
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`, "--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
const errors = [];
page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && errors.push(`[${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => errors.push(`[pageerror] ${e.message}`));
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const t0 = Date.now();
const log = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s  ${s}`);
const listening = () => page.waitForSelector('.run-sheet[data-state="listening"]', { timeout: 60000 });
const text = async (sel) => (await page.textContent(sel))?.replace(/\s+/g, " ").trim();

await page.goto(url);
await page.waitForSelector(".title .btn-primary");
await page.waitForTimeout(1800);
await shot("1-title");
await page.waitForFunction(() => document.querySelector(".loader")?.dataset.state === "ready", null, { timeout: 120000 });
log(`model ready: ${await page.textContent(".load-text")}`);
log(`crossOriginIsolated: ${await page.evaluate(() => self.crossOriginIsolated)}`);

// A new player goes straight from the title into the level 1 run.
await page.click(".title .btn-primary");
await listening();
log(`run started: ${await text(".topbar .where")}`);
await page.waitForTimeout(1500);
await shot("2-run-listening");
await page.waitForSelector(".foe-pop.show", { timeout: 60000 });
log(`over the ghoul: ${await text(".foe-pop")} | ${await text(".foe-name")}`);
await page.waitForTimeout(500);
await shot("3-result-over-ghoul");
await listening();
log(`next spell started with no button: ${await text(".topbar .where")}`);

if (mode === "full") {
  await page.waitForSelector('.run-sheet[data-state="summary"]', { timeout: 600000 });
  log(`summary: ${await text(".run-summary .result-title")} / ${await text(".run-stats")}`);
  await page.waitForTimeout(2500);
  await shot("4-summary");
  await page.click(".run-summary .tech summary");
  log(`tech: ${await text(".run-summary .tech dl")}`);
  await page.click(".run-summary .btn-quiet:nth-child(2)");
  await page.waitForSelector(".scroll-list");
  await page.waitForTimeout(1400);
  log(`map: ${await page.locator(".scroll-item:not([disabled])").count()} of 14 spells open for practice`);
  await shot("5-map-practice-open");
} else {
  await page.click(".topbar .btn-ghost");
  await page.waitForSelector(".pause-panel:not([hidden])", { timeout: 30000 });
  log(`paused: ${await text(".pause-panel .pause-why")}`);
  await page.waitForTimeout(600);
  await shot("4-paused");
  await page.click(".pause-panel .btn-quiet");
  await page.waitForSelector(".scroll-list");
  await page.waitForTimeout(1400);
  log(`map: ${await page.locator(".scroll-item[disabled]").count()} of 14 spells locked until the run is finished`);
  await shot("5-map-locked");
}

await page.goto(url);
await page.waitForSelector(".title .btn-primary");
await page.waitForTimeout(1800);
await shot("6-title-returning");
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForFunction(() => document.querySelector(".loader")?.dataset.state === "ready", null, { timeout: 120000 });
await page.click(".title .btn-primary");
await page.waitForSelector(".foe-pop.show", { timeout: 90000 });
await page.waitForTimeout(600);
await shot("7-mobile-run");
console.log(errors.length ? `Console:\n${errors.join("\n")}` : "No console errors or warnings.");
await browser.close();
