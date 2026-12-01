/**
 * Phone layout -- HIGH tier.
 *
 * On a phone held in landscape the height is the scarce dimension, so the
 * video should get all of it: no bottom bar, controls in a side column.
 * In portrait a tap on the live video fills the height, cropping the sides.
 */

import { test, expect, type FrigateApp } from "../fixtures/frigate-test";

const LANDSCAPE = { width: 844, height: 390 };

const playbackTime = Math.floor(Date.now() / 1000) - 300;

async function openRecordingView(frigateApp: FrigateApp) {
  await frigateApp.page.route("**/api/*/recordings**", (route) =>
    route.fulfill({ json: [] }),
  );
  await frigateApp.page.route("**/api/recordings/unavailable**", (route) =>
    route.fulfill({ json: [] }),
  );
  await frigateApp.goto(`/review?timestamp=front_door_${playbackTime}`);
}

async function heightShare(frigateApp: FrigateApp, selector: string) {
  const box = await frigateApp.page.locator(selector).first().boundingBox();
  expect(box).not.toBeNull();
  return box!.height / LANDSCAPE.height;
}

test.describe("Phone landscape layout @high @mobile", () => {
  test.use({ viewport: LANDSCAPE });

  test.beforeEach(({ frigateApp }) => {
    test.skip(!frigateApp.isMobile, "Mobile-only");
  });

  test("live camera: no bottom bar, player uses the full height", async ({
    frigateApp,
  }) => {
    await frigateApp.goto("/#front_door");
    await expect(frigateApp.page.locator("#player-container")).toBeVisible();
    await expect(frigateApp.page.locator('a[href="/review"]')).toBeHidden();
    expect(await heightShare(frigateApp, "#player-container")).toBeGreaterThan(
      0.9,
    );
  });

  test("recording: no bottom bar, header moves to a side column", async ({
    frigateApp,
  }) => {
    await openRecordingView(frigateApp);
    const player = frigateApp.page.locator("#recording-player");
    await expect(player).toBeVisible({ timeout: 15_000 });
    await expect(frigateApp.page.locator('a[href="/review"]')).toBeHidden();
    expect(await heightShare(frigateApp, "#recording-player")).toBeGreaterThan(
      0.9,
    );
  });

  test("bottom bar comes back in portrait", async ({ frigateApp }) => {
    await frigateApp.page.setViewportSize({ width: 390, height: 844 });
    await frigateApp.goto("/#front_door");
    await expect(
      frigateApp.page.locator('a[href="/review"]').first(),
    ).toBeVisible();
  });
});

test.describe("Phone portrait layout @high @mobile", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  // iOS 26+ blurs the top ~105pt of a Home Screen web app unless the point
  // 4px below the top centre hits an opaque, fixed, near full-width box
  test("an opaque fixed strip at the top keeps the iOS status bar solid", async ({
    frigateApp,
  }) => {
    test.skip(!frigateApp.isMobile, "Mobile-only");
    await frigateApp.goto("/review");
    const strip = await frigateApp.page.evaluate(() => {
      // WebKit's hit test ignores pointer-events, elementFromPoint does not
      const x = window.innerWidth / 2;
      const el = Array.from(document.querySelectorAll("body *")).find((e) => {
        const r = e.getBoundingClientRect();
        return (
          getComputedStyle(e).position == "fixed" &&
          r.left <= x &&
          r.right >= x &&
          r.top <= 4 &&
          r.bottom > 6
        );
      });
      if (!el) return null;
      const style = getComputedStyle(el);
      return {
        widthShare: el.getBoundingClientRect().width / window.innerWidth,
        background: style.backgroundColor,
        opacity: style.opacity,
      };
    });
    expect(strip).not.toBeNull();
    expect(strip!.widthShare).toBeGreaterThan(0.9);
    expect(strip!.background).not.toMatch(/rgba\(.*, 0\)|transparent/);
    expect(Number(strip!.opacity)).toBe(1);
  });

  test("live camera: a tap fills the height, a second tap fits it back", async ({
    frigateApp,
  }) => {
    test.skip(!frigateApp.isMobile, "Mobile-only");
    await frigateApp.goto("/#front_door");
    const frame = frigateApp.page.locator("#live-frame");
    await expect(frame).toBeVisible();
    const container = await frigateApp.page
      .locator("#player-container")
      .boundingBox();
    const fitted = (await frame.boundingBox())!.height;
    expect(fitted).toBeLessThan(container!.height * 0.5);

    await frame.tap();
    await expect
      .poll(async () => (await frame.boundingBox())!.height)
      .toBeGreaterThan(container!.height * 0.95);

    await frame.tap();
    await expect
      .poll(async () => Math.round((await frame.boundingBox())!.height))
      .toBe(Math.round(fitted));
  });
});
