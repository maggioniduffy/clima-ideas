import type { Locator, Page } from "@playwright/test";
import { resolve } from "node:path";
import { minZoom, toCanvasViewState } from "../src/app/mapCamera";
import { expect, test, setLayer } from "./fixtures/test";

const viewports = [
  { width: 1440, height: 900, name: "desktop", collapsed: false },
  { width: 1440, height: 900, name: "desktop-collapsed", collapsed: true },
  { width: 1024, height: 768, name: "tablet", collapsed: false },
  { width: 390, height: 844, name: "phone", collapsed: false },
] as const;
const themes = ["light", "dark"] as const;
const modes = ["relief", "basemap", "both"] as const;
const plainOrigin = process.env.RIVERS_PLAIN_BASE_URL;
const screenshotDir = process.env.RIVERS_SCREENSHOT_DIR;
const screenshotRelief = process.env.RIVERS_RELIEF_DIR;

async function camera(canvas: Locator, mode: "flat" | "floor" | "limay") {
  const [right, top, bottom] = (await canvas.getAttribute("data-view-insets"))!.split(",").map(Number);
  const bounds = (await canvas.boundingBox())!;
  const insets = { right, top, bottom };
  const [longitude, latitude] = (await canvas.getAttribute("data-view-center"))!.split(",").map(Number);
  const zoom = Number(await canvas.getAttribute("data-view-zoom"));
  const pitch = mode === "flat" ? 0 : 40;
  const target = mode === "limay"
    ? { longitude: -68.07, latitude: -38.975, zoom: 10, pitch }
    : { longitude, latitude, zoom: mode === "floor" ? 0 : zoom, pitch };
  const viewState = toCanvasViewState({ ...target, bearing: 0 }, insets);

  // Send the same view change as DeckGL's controller, with deterministic camera inputs.
  await canvas.locator("canvas").first().evaluate((node, value) => {
    type Fiber = { return: Fiber | null; memoizedProps?: { onViewStateChange?: (args: { viewState: typeof value }) => void } };
    const key = Object.keys(node).find((name) => name.startsWith("__reactFiber$"))!;
    let fiber: Fiber | null = (node as unknown as Record<string, Fiber>)[key]!;
    while (fiber && !fiber.memoizedProps?.onViewStateChange) fiber = fiber.return;
    if (!fiber?.memoizedProps?.onViewStateChange) throw new Error("DeckGL controller was not mounted");
    fiber.memoizedProps.onViewStateChange({ viewState: value });
  }, viewState);

  await expect(canvas).toHaveAttribute("data-view-pitch", String(pitch));
  if (mode === "floor") {
    const expected = minZoom(bounds, insets);
    await expect.poll(async () => Math.abs(Number(await canvas.getAttribute("data-view-zoom")) - expected)).toBeLessThan(0.02);
  }
  if (mode === "limay") {
    await expect(canvas).toHaveAttribute("data-view-zoom", "10.00");
    await expect(canvas).toHaveAttribute("data-view-center", "-68.0700,-38.9750");
  }
}

async function expectRivers(page: Page, mode: "relief" | "basemap" | "both" | "none", phone: boolean) {
  const map = page.getByTestId("map-canvas");
  const dots = mode === "relief" || mode === "both";
  if (dots) {
    await expect(map).not.toHaveAttribute("data-deck-layers", /ref-rivers/);
    await expect(map).not.toHaveAttribute("data-hidden-layers", /relief-relief/);
  } else {
    await expect(map).toHaveAttribute("data-deck-layers", /^ref-rivers,.*points-test-points/);
    await expect(map).toHaveAttribute("data-layer-stack", mode === "none" ? /^ref-rivers,/ : /^basemap,ref-rivers,/);
    await expect(map).toHaveAttribute("data-hidden-layers", /relief-relief/);
  }

  const credit = page.getByTestId("river-attribution");
  await expect(credit).toBeVisible();
  await expect(credit).toHaveText(/Ríos: IGN \/ Natural Earth/);
  if (phone) {
    const bounds = (await page.getByTestId("map-attribution").boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(16);
    expect(bounds.y).toBeGreaterThanOrEqual(16);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390 - 16);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(844 - 16);
  }
}

for (const viewport of viewports) {
  for (const theme of themes) {
    test(`river mode and attribution at all camera positions · ${viewport.name} · ${theme}`, async ({ page }) => {
      test.setTimeout(50_000);
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme: theme });
      for (const mode of [...modes, "none"] as const) {
        if (mode === "none" && !plainOrigin) continue;
        await page.goto(mode === "none" ? plainOrigin! : "/");
        if (viewport.collapsed) {
          await page.getByRole("separator", { name: "Ancho de los paneles" }).press("Home");
          await expect(page.getByTestId("panels-slot")).toBeHidden();
        }
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await setLayer(page, "test-points");
        const map = page.getByTestId("map-canvas");
        await expect(map).toHaveAttribute("data-deck-layers", /relief-relief/);
        await page.getByTestId(`map-bg-${mode}`).click();
        await expect(map).toHaveAttribute("data-view-pitch", "40");
        await expectRivers(page, mode, viewport.name === "phone");
        for (const position of ["flat", "floor", "limay"] as const) {
          await camera(map, position);
          await expectRivers(page, mode, viewport.name === "phone");
        }
      }
    });
  }
}

async function useScreenshotRelief(page: Page) {
  await page.route("**/api/layers/relief/data?*", (route) => {
    const file = new URL(route.request().url()).searchParams.get("file");
    if (file !== "relief.bin" && file !== "relief.meta.json") return route.continue();
    return route.fulfill({ path: resolve(screenshotRelief!, file) });
  });
}

test("screenshots of river modes with the full relief grid", async ({ page }) => {
  test.skip(!screenshotDir || !screenshotRelief, "Screenshot output and full relief paths are optional.");
  test.setTimeout(120_000);
  await useScreenshotRelief(page);
  await page.setViewportSize(viewports[0]);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const map = page.getByTestId("map-canvas");
  await expect(page.getByTestId("river-attribution")).toBeVisible();
  await expect(map).toHaveAttribute("data-deck-layers", /relief-relief/);
  for (const theme of themes) {
    if (theme === "dark") await page.getByRole("button", { name: "Cambiar tema" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const mode of modes) {
      await page.getByTestId(`map-bg-${mode}`).click();
      await page.screenshot({ path: resolve(screenshotDir!, `${mode}-${theme}-1440x900.png`) });
    }
  }
});

test("screenshots of river matrix corners", async ({ page }) => {
  test.skip(!screenshotDir || !screenshotRelief, "Screenshot output and full relief paths are optional.");
  test.setTimeout(120_000);
  await useScreenshotRelief(page);
  const map = page.getByTestId("map-canvas");
  const corners = [
    { viewport: viewports[1], mode: "both", theme: "dark", position: "limay" },
    { viewport: viewports[2], mode: "basemap", theme: "light", position: "flat" },
    { viewport: viewports[3], mode: "relief", theme: "dark", position: "floor" },
    { viewport: viewports[3], mode: "none", theme: "light", position: "limay" },
  ] as const;
  for (const { viewport, mode, theme, position } of corners) {
    if (mode === "none" && !plainOrigin) continue;
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(mode === "none" ? plainOrigin! : "/");
    await expect(page.getByTestId("river-attribution")).toBeVisible();
    await expect(map).toHaveAttribute("data-deck-layers", /relief-relief/);
    if (viewport.collapsed) await page.getByRole("separator", { name: "Ancho de los paneles" }).press("Home");
    await page.getByTestId(`map-bg-${mode}`).click();
    await camera(map, position);
    await page.screenshot({ path: resolve(screenshotDir!, `${mode}-${theme}-${viewport.name}-${position}.png`) });
  }
});
