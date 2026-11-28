import type { Locator, Page } from "@playwright/test";
import { expect, test, setLayer } from "./fixtures/test";

async function box(locator: Locator) {
  await expect(locator).toBeVisible();
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error("Visible element has no bounding box");
  return bounds;
}

async function expectClockClear(page: Page, id: string, time: string) {
  const clock = page.getByTestId(id);
  const timestamp = clock.locator(".map-clock-time");
  await expect(timestamp).toHaveText(time);
  const [clockBox, topbar, panel] = await Promise.all([
    box(clock), box(page.getByTestId("topbar")), box(page.getByTestId("panels-slot")),
  ]);
  expect.soft(clockBox.y).toBeGreaterThanOrEqual(topbar.y + topbar.height);
  expect.soft(clockBox.x).toBeGreaterThanOrEqual(16);
  expect.soft(clockBox.x + clockBox.width).toBeLessThanOrEqual(panel.x);
  expect.soft(await timestamp.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
}

async function expectReadoutFits(readout: Locator, timeline: Locator) {
  const [readoutBox, timelineBox] = await Promise.all([box(readout), box(timeline)]);
  expect.soft(readoutBox.x).toBeGreaterThanOrEqual(timelineBox.x);
  expect.soft(readoutBox.x + readoutBox.width).toBeLessThanOrEqual(timelineBox.x + timelineBox.width);
  expect.soft(readoutBox.y).toBeGreaterThanOrEqual(timelineBox.y);
  expect.soft(readoutBox.y + readoutBox.height).toBeLessThanOrEqual(timelineBox.y + timelineBox.height);
  expect.soft(await readout.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
}

test("replay clocks clear the panels and timeline readouts fit at tablet and desktop widths", async ({ page }) => {
  for (const [width, height] of [[1024, 768], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await setLayer(page, "ar-events");
    await page.getByTestId("timeline-event-AR-2000-001").click();
    const timeline = page.getByTestId("timeline");
    await expectClockClear(page, "map-clock", "2000-03-10 06:00 UTC");
    await expectReadoutFits(page.getByTestId("replay-time"), timeline);

    await setLayer(page, "ar-events", false);
    await setLayer(page, "convection-idf");
    await expectClockClear(page, "rain-clock", "2014-04-06 10:00 UTC");
    await expectReadoutFits(page.getByTestId("rain-time"), timeline);
    await expectReadoutFits(page.getByTestId("compare-readout"), timeline);
  }
});

test("map overlay controls and labels keep a 16px phone inset", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await setLayer(page, "ar-events");
  await page.getByTestId("timeline-event-AR-2000-001").click();
  await page.evaluate(() => window.scrollTo(0, 0));

  for (const id of ["topbar", "map-bg", "map-legend", "map-clock", "map-attribution"]) {
    const { x, y, width, height } = await box(page.getByTestId(id));
    expect.soft(x, `${id} left inset`).toBeGreaterThanOrEqual(16);
    expect.soft(y, `${id} top inset`).toBeGreaterThanOrEqual(16);
    expect.soft(x + width, `${id} right inset`).toBeLessThanOrEqual(390 - 16);
    expect.soft(y + height, `${id} bottom inset`).toBeLessThanOrEqual(844 - 16);
  }
});

test("empty timeline stays compact when expanded and restores the preferred height with tracks", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const timeline = page.getByTestId("timeline-slot");
  await expect(timeline).toContainText("Sin serie temporal");
  expect.soft((await box(timeline)).height).toBeLessThanOrEqual(64);
  const handle = page.getByTestId("resizer-timeline");
  await handle.press("End");
  expect.soft((await box(timeline)).height).toBeLessThanOrEqual(64);
  const preferredHeight = Number(await handle.getAttribute("aria-valuenow"));
  expect(preferredHeight).toBeGreaterThan(148);
  await setLayer(page, "ar-events");
  await expect(page.getByTestId("timeline-track")).toBeVisible();
  expect((await box(timeline)).height).toBe(preferredHeight);
});

test("resting surfaces have no shadow or blur in either theme", async ({ page }) => {
  await page.goto("/");
  const themeToggle = page.getByRole("button", { name: "Cambiar tema" });
  for (const theme of ["light", "dark"]) {
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const id of ["topbar", "panels-slot", "timeline-slot"]) {
      const surface = page.getByTestId(id);
      await expect.soft(surface).toHaveCSS("box-shadow", "none", { timeout: 500 });
      await expect.soft(surface).toHaveCSS("backdrop-filter", "none", { timeout: 500 });
    }
    if (theme === "light") await themeToggle.click();
  }
});

test("numeric values in the panel, replay and map overlays use tabular digits in the text face", async ({ page }) => {
  await page.goto("/");
  await setLayer(page, "ar-events");
  await page.getByTestId("timeline-event-AR-2000-001").click();
  const family = await page.locator("body").evaluate((el) => getComputedStyle(el).fontFamily);
  for (const value of [
    page.getByTestId("event-start"), page.getByTestId("replay-time"), page.locator(".map-clock-time"),
    page.getByTestId("map-legend").locator(".map-legend-ticks span").first(),
  ]) {
    await expect.soft(value).toHaveCSS("font-family", family, { timeout: 500 });
    await expect.soft(value).toHaveCSS("font-variant-numeric", "tabular-nums", { timeout: 500 });
  }
});
