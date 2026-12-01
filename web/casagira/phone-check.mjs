// Phone check against the real Frigate (unauthenticated port 5000), not mocks:
// serves the local build (npm run e2e:build) with the API proxied to Frigate,
// opens it as an iPhone in portrait and measures the video before and after
// the fill gestures. Screenshots and numbers go to OUT.
//
// usage: PROXY_HOST=10.69.40.3:5000 node casagira/phone-check.mjs CAMERA OUT [webkit|chrome]
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { chromium, webkit } from "@playwright/test";

const [camera, out, engine = "webkit"] = process.argv.slice(2);
if (!camera || !out || !process.env.PROXY_HOST) {
  console.error("usage: PROXY_HOST=host:5000 node casagira/phone-check.mjs CAMERA OUT [webkit|chrome]");
  process.exit(2);
}
mkdirSync(out, { recursive: true });

const PORT = 4174;
const server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], {
  stdio: "ignore",
  env: process.env,
});
const base = `http://localhost:${PORT}`;
for (let i = 0; ; i++) {
  try {
    await fetch(base);
    break;
  } catch {
    if (i > 50) throw new Error("vite preview did not start");
    await new Promise((r) => setTimeout(r, 200));
  }
}

const browser =
  engine === "chrome" ? await chromium.launch({ channel: "chrome" }) : await webkit.launch();
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: engine !== "chrome",
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
});

const rect = (sel) =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  }, sel);
const report = {};
const settle = () => page.waitForTimeout(800);

try {
  await page.goto(`${base}/#${camera}`);
  const frame = page.locator("#live-frame");
  await frame.waitFor({ timeout: 15_000 });
  await page.waitForTimeout(4000);
  report.liveFit = await rect("#live-frame");
  await page.screenshot({ path: `${out}/live-fit.png` });
  await frame.tap();
  await settle();
  report.liveFill = await rect("#live-frame");
  report.livePlayer = await rect("#player-container");
  await page.screenshot({ path: `${out}/live-fill.png` });

  const start = Math.floor(Date.now() / 1000) - 600;
  await page.goto(`${base}/review?timestamp=${camera}_${start}`);
  await page.locator("#recording-player video").waitFor({ timeout: 15_000 });
  await page.waitForFunction(
    () => (document.querySelector("#recording-player video")?.readyState ?? 0) >= 2,
    null,
    { timeout: 20_000 },
  );
  await settle();
  report.recFit = await rect("#recording-player");
  report.recVideoFit = await rect("#recording-player video");
  await page.screenshot({ path: `${out}/rec-fit.png` });
  const fill = page.locator("#recording-player [aria-label='Fill height']");
  const scrub = async (name, dy) => {
    const handle = await rect("[role=scrollbar] .bg-destructive");
    await page.mouse.move(handle.x + handle.w / 2, handle.y + handle.h / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.w / 2, handle.y + dy, { steps: 15 });
    await page.waitForTimeout(2500);
    report[name] = await rect("#recording-player .pointer-events-none > div");
    await page.screenshot({ path: `${out}/${name}.png` });
    await page.mouse.up();
    await page.waitForTimeout(4000);
  };
  await scrub("scrubFit", 100);
  report.fillButton = await fill.count();
  if (report.fillButton) {
    await fill.first().tap();
    await settle();
    report.recFill = await rect("#recording-player");
    report.recVideoFill = await rect("#recording-player video");
    await page.screenshot({ path: `${out}/rec-fill.png` });

    // pan right, then drag the timeline: the zoom and position must hold
    const box = report.recFill;
    const cy = box.y + box.h / 2;
    await page.mouse.move(box.x + 150, cy);
    await page.mouse.down();
    await page.mouse.move(box.x + 250, cy, { steps: 10 });
    await page.mouse.up();
    await settle();
    report.recVideoPanned = await rect("#recording-player video");
    await scrub("scrubFill", 150);
    report.recVideoAfterScrub = await rect("#recording-player video");
    await page.screenshot({ path: `${out}/rec-after-scrub.png` });
    await fill.first().tap();
    await settle();
    report.recBack = await rect("#recording-player");
    report.recVideoBack = await rect("#recording-player video");
  }

  // landscape: zoom with the wheel (pinch stand-in), pan, then drag the
  // timeline: the preview and the video afterwards must keep that framing
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(`${base}/review?timestamp=${camera}_${start}`);
  await page.waitForFunction(
    () => (document.querySelector("#recording-player video")?.readyState ?? 0) >= 2,
    null,
    { timeout: 20_000 },
  );
  await settle();
  const land = await rect("#recording-player");
  await page.mouse.move(land.x + land.w * 0.3, land.y + land.h * 0.4);
  await page.mouse.dblclick(land.x + land.w * 0.3, land.y + land.h * 0.4);
  await settle();
  report.landZoomed = await rect("#recording-player video");
  await page.screenshot({ path: `${out}/land-zoomed.png` });
  const hLand = await rect("[role=scrollbar] .bg-destructive");
  await page.mouse.move(hLand.x + hLand.w / 2, hLand.y + hLand.h / 2);
  await page.mouse.down();
  await page.mouse.move(hLand.x + hLand.w / 2, hLand.y + 80, { steps: 15 });
  await page.waitForTimeout(2500);
  report.landPreview = await rect("#recording-player .absolute.inset-0 > div");
  await page.screenshot({ path: `${out}/land-scrub.png` });
  await page.mouse.up();
  await page.waitForTimeout(4000);
  report.landAfter = await rect("#recording-player video");
  await page.screenshot({ path: `${out}/land-after.png` });
} catch (e) {
  await page.screenshot({ path: `${out}/error.png` });
  console.error(String(e).split("\n")[0], page.url());
  process.exitCode = 1;
} finally {
  console.log(JSON.stringify(report));
  await browser.close();
  server.kill();
}
