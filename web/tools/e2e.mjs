/**
 * End to end smoke test in a real browser (Microsoft Edge or Chrome) with
 * Chromium's fake mic fed from a WAV file. It plays the first scroll and
 * saves screenshots. The WAV is a test fixture, never evaluation data.
 *
 * Usage: node tools/e2e.mjs <url> <wav> <outDir> [msedge|chrome]
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const [url = "http://localhost:5180/", wav, out = "e2e-out", channel = "msedge"] = process.argv.slice(2);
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

await page.goto(url);
await page.waitForSelector(".title .btn-primary");
await page.waitForTimeout(1800);
await shot("1-title");
await page.waitForFunction(() => document.querySelector(".loader")?.dataset.state === "ready", null, { timeout: 120000 });
log(`model ready: ${await page.textContent(".load-text")}`);
log(`crossOriginIsolated: ${await page.evaluate(() => self.crossOriginIsolated)}`);
// A new player goes straight from the title to the first scroll.
await page.click(".title .btn-primary");
await page.waitForSelector(".btn-cast:not([disabled])");
await page.waitForTimeout(2600);
await shot("3-reading");
await page.click(".btn-cast");
log("reading started");
await page.waitForTimeout(2600);
await shot("4-listening");
await page.waitForSelector(".result:not([hidden])", { timeout: 40000 });
log(`heard: ${await page.textContent(".heard")}`);
log(`result: ${await page.textContent(".result-title")} / ${await page.textContent(".result-sub")}`);
await page.click(".tech summary");
log(`tech: ${(await page.textContent(".tech dl")).replace(/\s+/g, " ")}`);
await page.waitForTimeout(1800);
await shot("5-result");
if (await page.$(".btn-bolt")) {
  await page.click(".btn-bolt");
  log("challenge started");
  await page.waitForTimeout(1500);
  await shot("5b-challenge");
  await page.waitForSelector(".result:not([hidden])", { timeout: 40000 });
  log(`challenge: ${await page.textContent(".result-title")} / ${await page.textContent(".result-sub")}`);
  await page.waitForTimeout(1200);
  await shot("5c-challenge-result");
}
await page.click(".chip");
await page.waitForSelector("dialog.practice[open]");
await page.waitForTimeout(600);
await shot("6-practice");
await page.keyboard.press("Escape");
await page.click(".topbar .btn-ghost");
await page.waitForSelector(".chapter-card");
await page.waitForTimeout(1400);
await shot("2-map");
await page.goto(url);
await page.waitForSelector(".title .btn-primary");
await page.waitForTimeout(1800);
await shot("1b-title-returning");

await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(1200);
await shot("7-mobile-reading");
console.log(errors.length ? `Console:\n${errors.join("\n")}` : "No console errors or warnings.");
await browser.close();
