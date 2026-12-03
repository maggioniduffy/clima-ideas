import { readFileSync } from "node:fs";
import type { LayerManifest } from "../src/api/client";
import { expect as baseExpect, setLayer, test } from "./fixtures/test";

const expect = baseExpect.configure({ timeout: 15_000 });

const INDEX = "tiles/index.json";

test("switches between base relief and fine dots without double drawing", async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  let withTiles = false;
  const manifests = ["relief", "ar-events"].map((id) =>
    JSON.parse(readFileSync(new URL(`./fixtures/processed/${id}/manifest.json`, import.meta.url), "utf8")) as LayerManifest,
  );
  const files = (id: string, scale: number) => Array.from({ length: 72 * scale * scale }, (_, i) =>
    `tiles/${id}/${i % (8 * scale)}_${Math.floor(i / (8 * scale))}.bin`,
  ).sort();
  const index = {
    version: 1, origin: [-74.0001388889, -33.9998611111], core: 225, border: 1, nodata: -32768,
    levels: [
      { id: "1", step: 1 / 225, span: 1, cols: 8, rows: 9, files: files("1", 1) },
      { id: "2", step: 1 / 900, span: 0.25, cols: 32, rows: 36, files: files("2", 4) },
    ],
  };
  const elevation = (lon: number, lat: number) => Math.round(
    1200 + 420 * Math.sin((lon + 70) * 6) * Math.cos((lat + 38.6) * 6)
      + 100 * Math.sin((lon + lat + 108.6) * 17),
  );
  const baseStep = 0.008;
  const baseSide = 160;
  const base = Buffer.alloc(baseSide * baseSide * 12);
  for (let row = 0; row < baseSide; row++) for (let col = 0; col < baseSide; col++) {
    const lon = -70.64 + (col + 0.5) * baseStep;
    const lat = -38 - (row + 0.5) * baseStep;
    const offset = (row * baseSide + col) * 12;
    base.writeFloatLE(lon, offset);
    base.writeFloatLE(lat, offset + 4);
    base.writeFloatLE(elevation(lon, lat), offset + 8);
  }
  await page.route(/\/api\/layers\/?$/, (route) => route.fulfill({
    json: manifests.map((manifest) => withTiles && manifest.id === "relief"
      ? { ...manifest, files: [...manifest.files, INDEX] }
      : manifest),
  }));
  await page.route(/\/api\/layers\/relief\/data\?file=/, async (route) => {
    const file = new URL(route.request().url()).searchParams.get("file");
    const piece = file?.match(/^tiles\/([12])\/(\d+)_(\d+)\.bin$/);
    if (piece) {
      const { step, span } = index.levels[Number(piece[1]) - 1]!;
      const west = index.origin[0]! + Number(piece[2]) * span;
      const north = index.origin[1]! - Number(piece[3]) * span;
      const samples = Buffer.alloc(227 * 227 * 2);
      for (let row = 0; row < 227; row++) for (let col = 0; col < 227; col++) {
        samples.writeInt16LE(elevation(west + (col - 0.5) * step, north - (row - 0.5) * step), 2 * (row * 227 + col));
      }
      await route.fulfill({ body: samples, contentType: "application/octet-stream" });
    } else if (file === INDEX) {
      await route.fulfill({ json: index });
    } else if (file === "relief.bin") {
      await route.fulfill({ body: base, contentType: "application/octet-stream" });
    } else if (file === "relief.meta.json") {
      await route.fulfill({ json: { step: baseStep } });
    } else {
      await route.fallback();
    }
  });
  const canvas = page.getByTestId("map-canvas");
  async function zoomIn() {
    await expect(canvas).toHaveAttribute("data-deck-layers", /(^|,)relief-relief(,|$)/);
    const box = (await canvas.boundingBox())!;
    const [right, top, bottom] = (await canvas.getAttribute("data-view-insets"))!.split(",").map(Number) as [number, number, number];
    await page.mouse.move(box.x + (box.width - right) / 2, box.y + (box.height + top - bottom) / 2);
    for (let i = 0; i < 20; i++) {
      const zoom = Number(await canvas.getAttribute("data-view-zoom"));
      if (zoom === 12) return;
      await page.mouse.wheel(0, -480);
      await expect.poll(async () => Number(await canvas.getAttribute("data-view-zoom"))).toBeGreaterThan(zoom);
    }
    await expect(canvas).toHaveAttribute("data-view-zoom", "12.00");
  }
  await page.goto("/");
  await zoomIn();
  await expect(canvas).toHaveAttribute("data-hidden-layers", "");
  await expect(canvas).not.toHaveAttribute("data-deck-layers", /relief-tile-/);
  await canvas.screenshot({ path: test.info().outputPath("before.png") });

  withTiles = true;
  await page.reload();
  await zoomIn();
  await expect(canvas).toHaveAttribute("data-deck-layers", /relief-tile-2-/);
  await expect(canvas).not.toHaveAttribute("data-deck-layers", /relief-tile-1-/);
  await expect(canvas).toHaveAttribute("data-hidden-layers", "relief-relief");
  await canvas.screenshot({ path: test.info().outputPath("after.png") });

  const startCenter = await canvas.getAttribute("data-view-center");
  const box = (await canvas.boundingBox())!;
  const [right, top, bottom] = (await canvas.getAttribute("data-view-insets"))!.split(",").map(Number) as [number, number, number];
  const x = box.x + (box.width - right) / 2;
  const y = box.y + (box.height + top - bottom) / 2;
  const frames = await canvas.evaluateHandle((element) => {
    const frames: { hidden: string[]; levels: string[]; center: string | null }[] = [];
    const sampler = { frames, stop: false };
    const sample = () => {
      if (sampler.stop) return;
      const layers = (element.getAttribute("data-deck-layers") ?? "").split(",");
      const hidden = (element.getAttribute("data-hidden-layers") ?? "").split(",");
      const levels = layers.filter((id) => !hidden.includes(id)).flatMap((id) => {
        const level = /^relief-tile-([12])-/.exec(id)?.[1];
        return level ? [level] : [];
      });
      frames.push({ hidden, levels: [...new Set(levels)], center: element.getAttribute("data-view-center") });
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
    return sampler;
  });
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 12, y + 8, { steps: 12 });
  await expect(canvas).not.toHaveAttribute("data-view-center", startCenter!);
  await page.mouse.up();
  await page.waitForFunction((sampler) => new Set(sampler.frames.map(({ center }) => center)).size >= 3, frames);
  const observed = await frames.evaluate((sampler) => {
    sampler.stop = true;
    return sampler.frames;
  });
  await frames.dispose();
  expect(observed.every(({ hidden, levels }) => hidden.includes("relief-relief") &&
    levels.length === 1 && levels[0] === "2")).toBe(true);

  await page.getByTestId("map-bg-both").click();
  await expect(canvas).toHaveAttribute("data-deck-layers", /relief-tile-2-/);
  await expect(canvas).toHaveAttribute("data-hidden-layers", "relief-relief");
  await page.getByTestId("theme-toggle").click();
  await expect(canvas).toHaveAttribute("data-deck-layers", /relief-tile-2-/);
  await expect(canvas).toHaveAttribute("data-hidden-layers", "relief-relief");

  await setLayer(page, "ar-events", true);
  await page.getByTestId("timeline-event-AR-2000-001").click();
  await expect(canvas).toHaveAttribute("data-deck-layers", /ivt-ar-events/);
  await expect(canvas).not.toHaveAttribute("data-deck-layers", /relief-tile-/);
  await expect(canvas).toHaveAttribute("data-hidden-layers", "");

  await page.getByTestId("ivt-view-isolines").click();
  await expect(canvas).toHaveAttribute("data-deck-layers", /relief-tile-2-/);
  await expect(canvas).toHaveAttribute("data-hidden-layers", "relief-relief");
  await page.getByTestId("map-bg-basemap").click();
  await expect(canvas).not.toHaveAttribute("data-deck-layers", /relief-tile-/);
  await expect(canvas).toHaveAttribute("data-hidden-layers", "relief-relief");
  expect(errors).toEqual([]);
});
