import { WebMercatorViewport } from "@deck.gl/core";
import { COVER_BOX, minZoom, toCanvasViewState } from "../src/app/mapCamera";
import { expect, test } from "./fixtures/test";

test("basemap tiles come from the routed fixture and the attribution is always visible", async ({ page }) => {
  const tiles: string[] = [];
  page.on("request", (r) => r.url().includes("basemaps.cartocdn.com") && tiles.push(r.url()));
  await page.goto("/");
  const attribution = page.getByTestId("map-attribution");
  await expect(attribution).toBeVisible();
  await expect(attribution).toContainText("© OpenStreetMap contributors © CARTO");
  await expect(attribution.getByRole("link", { name: "CARTO" })).toHaveAttribute("href", /carto\.com/);
  await expect.poll(() => tiles.length).toBeGreaterThan(0);
  expect(tiles.every((u) => /^https:\/\/basemaps\.cartocdn\.com\/rastertiles\/(light_all|dark_all)\/\d+\/\d+\/\d+@2x\.png\?key=e2e-fixture-key$/.test(u))).toBe(true);
  // the basemap is the bottom layer but is not listed among the data layers
  await expect(page.getByTestId("map-canvas")).not.toHaveAttribute("data-deck-layers", /basemap/);
});

test("off-center wheel zoom on a phone stops at the floor with the camera centre inside the covered box", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const card = page.getByTestId("map-canvas");
  await expect(card).toHaveAttribute("data-view-zoom", /./);
  const box = (await card.boundingBox())!;
  const [right, top, bottom] = (await card.getAttribute("data-view-insets"))!.split(",").map(Number);
  const insets = { right, top, bottom };
  const size = await card.evaluate(({ clientWidth, clientHeight }) => ({ width: clientWidth, height: clientHeight }));
  const floor = minZoom(size, insets);
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height / 2);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 600);
  const zoomValue = async () => Number(await card.getAttribute("data-view-zoom"));
  await expect.poll(async () => Math.abs((await zoomValue()) - floor)).toBeLessThanOrEqual(0.02);

  const [longitude, latitude] = (await card.getAttribute("data-view-center"))!.split(",").map(Number);
  const view = toCanvasViewState({ longitude, latitude, zoom: await zoomValue(), pitch: 40, bearing: 0 }, insets);
  const viewport = new WebMercatorViewport({ ...view, ...size });
  // The free-area centre stays inside the covered box (the zoom anchor may move the province off-centre).
  const [west, south, east, north] = COVER_BOX;
  const [lon, lat] = viewport.unproject([(size.width - insets.right) / 2, insets.top + (size.height - insets.top - insets.bottom) / 2]);
  expect(lon).toBeGreaterThanOrEqual(west - 1e-3);
  expect(lon).toBeLessThanOrEqual(east + 1e-3);
  expect(lat).toBeGreaterThanOrEqual(south - 1e-3);
  expect(lat).toBeLessThanOrEqual(north + 1e-3);
});

test("background control: default Relieve, persists the choice and ignores invalid stored values", async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("map-background", "garbage");
    }
  });
  await page.goto("/");
  await expect(page.getByTestId("map-bg-relief")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("map-bg-both").click();
  await expect(page.getByTestId("map-bg-both")).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => localStorage.getItem("map-background"))).toBe("both");
  await page.getByTestId("map-bg-basemap").click();
  expect(await page.evaluate(() => localStorage.getItem("map-background"))).toBe("basemap");
  await page.reload();
  await expect(page.getByTestId("map-bg-basemap")).toHaveAttribute("aria-pressed", "true");
});

test("camera reaches the inset-aware zoom floor with the whole province in view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  const card = page.getByTestId("map-canvas");
  await expect(card).toHaveAttribute("data-view-zoom", /./);
  const box = (await card.boundingBox())!;
  const { right, bottom } = await page.getByTestId("shell").evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      right: parseFloat(style.getPropertyValue("--right-inset")),
      bottom: parseFloat(style.getPropertyValue("--bottom-inset")),
    };
  });
  const top = 68; // Desktop map inset above the free area.
  const freeWidth = box.width - right;
  const freeHeight = box.height - top - bottom;
  // Floor: the province bbox (web/public/geo/neuquen-province.geojson) fits the free area with a 0.5-level margin.
  const [west, south, east, north] = [-71.956, -41.095, -68.01, -36.129];
  const mercator = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const provinceWidth = (512 * (east - west)) / 360;
  const provinceHeight = (512 * (mercator(north) - mercator(south))) / (2 * Math.PI);
  const floor = Math.min(Math.log2(freeWidth / provinceWidth), Math.log2(freeHeight / provinceHeight)) - 0.5;

  await page.mouse.move(box.x + freeWidth / 2, box.y + top + freeHeight / 2);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 600);
  await expect.poll(async () => Math.abs(Number(await card.getAttribute("data-view-zoom")) - floor)).toBeLessThanOrEqual(0.02);

  const zoom = Number(await card.getAttribute("data-view-zoom"));
  const [longitude, latitude] = (await card.getAttribute("data-view-center"))!.split(",").map(Number);
  // Wheel zoom preserves the initial pitch. Translate the reported center to canvas coordinates.
  const view = toCanvasViewState({ longitude, latitude, zoom, pitch: 40, bearing: 0 }, { right, top, bottom });
  const viewport = new WebMercatorViewport({ ...view, width: box.width, height: box.height });
  // Allow 2 px for rounded DOM camera attributes.
  for (const corner of [[west, south], [west, north], [east, south], [east, north]]) {
    const [x, y] = viewport.project(corner);
    expect(x).toBeGreaterThanOrEqual(-2);
    expect(x).toBeLessThanOrEqual(freeWidth + 2);
    expect(y).toBeGreaterThanOrEqual(top - 2);
    expect(y).toBeLessThanOrEqual(box.height - bottom + 2);
  }

  const canvas = await card.locator("canvas").first().boundingBox();
  expect(canvas!.width).toBeCloseTo(box.width, 0);
  expect(canvas!.height).toBeCloseTo(box.height, 0);
});
