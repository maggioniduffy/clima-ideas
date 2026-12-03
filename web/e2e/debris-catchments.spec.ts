import { expect, test, setLayer, openLayerMenu, closeLayerMenu } from "./fixtures/test";

test("debris: choose a catchment and inspect its panel", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/");
  await openLayerMenu(page);
  await expect(page.getByTestId("layer-item-debris-catchments")).toHaveAttribute("title", "Aluviones: cuencas chicas");
  await closeLayerMenu(page);
  await setLayer(page, "debris-catchments", true);
  await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-deck-layers", /polygons-debris-catchments/);
  await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-deck-layers", /outlets-debris-catchments/);

  // ranked list, largest peak first; scenario label and legend
  const panel = page.getByTestId("debris-panel");
  await expect(panel).toBeVisible();
  await expect(page.getByTestId("debris-scenario-label")).toHaveText("Escenarios de CN (TR-55), no medidos");
  await expect(page.locator('[data-testid^="debris-rank-"]')).toHaveCount(4);
  await expect(page.locator('[data-testid^="debris-rank-"]').first()).toContainText("1. RP5");
  await expect(page.getByTestId("debris-legend")).toBeVisible();
  await expect(page.getByTestId("debris-empty")).toBeVisible();

  // the laminar-flow front (no channel; D8 artifact) is hidden and unranked by default; the toggle shows it
  await expect(page.getByRole("heading", { name: "Mayores caudales pico: 4 de 4 cuencas con cauce" })).toBeVisible();
  const toggle = page.getByTestId("debris-planar-toggle");
  await expect(toggle).not.toBeChecked();
  await expect(page.getByText("Mostrar frentes de escurrimiento laminar (1 cuenca)")).toBeVisible();
  await expect(panel).toHaveAttribute("data-map-shown", "4"); // polygons and dots drawn on the map
  await toggle.check();
  await expect(panel).toHaveAttribute("data-map-shown", "5");
  await expect(page.locator('[data-testid^="debris-rank-"]')).toHaveCount(4); // shown but still unranked
  await toggle.uncheck();
  await expect(panel).toHaveAttribute("data-map-shown", "4");

  // changing T or CN reorders / rescales
  await page.getByTestId("debris-t-100").click();
  await expect(page.getByTestId("debris-t-100")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("debris-cn-hsg-d").click();
  await expect(page.getByTestId("debris-cn-hsg-d")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("debris-t-10").click();
  await page.getByTestId("debris-cn-hsg-c").click();

  // choose a catchment: its panel shows geometry, peaks per T with CN range, critical duration and caveats
  const canvas = page.getByTestId("map-canvas");
  const view = async () => ({
    zoom: Number(await canvas.getAttribute("data-view-zoom")),
    center: await canvas.getAttribute("data-view-center"),
  });
  const before = await view();
  await page.getByTestId("debris-rank-2").click();
  // the map flies to the chosen catchment (zoom in, centre moves)
  await expect.poll(async () => (await view()).zoom, { timeout: 8000 }).toBeGreaterThan(before.zoom + 2);
  expect((await view()).center).not.toBe(before.center);
  const detail = page.getByTestId("debris-detail");
  await expect(detail).toBeVisible();
  await expect(page.getByTestId("debris-target")).toHaveText("RP7");
  await expect(page.getByTestId("debris-area")).toContainText("4 km²");
  await expect(page.getByTestId("debris-slope")).toContainText("5°");
  await expect(page.getByTestId("debris-relief")).toContainText("120 m");
  await expect(page.getByTestId("debris-flowpath")).toContainText("4.200 m");
  await expect(page.getByTestId("debris-dinf-area")).toContainText("3,9 km²");
  await expect(page.getByTestId("debris-prominence")).toContainText("12,5 veces");
  await expect(page.getByTestId("debris-channel-note")).toContainText("criterio propio, sin verificar");
  await expect(page.locator('[data-testid^="debris-peak-row-"]')).toHaveCount(6);
  await expect(page.getByTestId("debris-peak-10")).toHaveText("3,45");
  await expect(page.getByTestId("debris-range-10")).toContainText("–");
  await expect(page.getByTestId("debris-crit-10")).toContainText("h");
  await expect(page.getByTestId("debris-peak-row-100")).toContainText("T 100†");
  await expect(page.getByTestId("debris-peak-row-10")).toHaveAttribute("data-current", "true");
  const caveats = page.getByTestId("debris-caveats");
  await expect(caveats).toContainText("piso de IMERG");
  await expect(caveats).toContainText("TR-55");
  await expect(caveats).toContainText("bardas patagónicas");
  await expect(caveats.getByText(/No es un sistema de alerta oficial/)).toBeVisible();
  const notes = page.getByTestId("debris-notes");
  const method = notes.getByText("Ver notas", { exact: true });
  await expect(page.getByTestId("debris-source")).toBeHidden();
  await notes.locator(":scope > summary").click();
  await expect(page.getByTestId("debris-source")).toBeVisible();
  await expect(page.getByTestId("debris-source")).toContainText("2000/01–2024/25");
  await expect(page.getByTestId("debris-source")).toContainText("2021-01-01/2021-12-31");
  await method.click();
  await expect(page.getByTestId("debris-rain-note")).toBeVisible();

  // another catchment replaces the panel content
  const second = await view();
  await page.getByTestId("debris-rank-0").click();
  await expect.poll(async () => (await view()).center, { timeout: 8000 }).not.toBe(second.center);
  await expect(page.getByTestId("debris-target")).toHaveText("RP5");
  await expect(page.getByTestId("debris-area")).toContainText("12 km²");
  await expect(page.getByTestId("debris-source")).toBeHidden();
  await notes.locator(":scope > summary").click();
  await expect(page.getByTestId("debris-rain-note")).toBeHidden();

  const overflow = await page.getByTestId("detail-card").evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // turning the layer off removes map layers and panel
  await setLayer(page, "debris-catchments", false);
  await expect(page.getByTestId("debris-panel")).toHaveCount(0);
  await expect(page.getByTestId("map-canvas")).not.toHaveAttribute("data-deck-layers", /debris-catchments/);
  expect(errors).toEqual([]);
});

test("debris: precomputed and live flood extents for a synthetic catchment", async ({ page }) => {
  await page.goto("/");
  await setLayer(page, "debris-catchments", true);
  await page.getByTestId("debris-rank-1").click();
  const flood = page.getByTestId("debris-flood");
  const canvas = page.getByTestId("map-canvas");
  await expect(canvas).toHaveAttribute("data-deck-layers", /debris-flood/);
  await expect(flood.getByTestId("debris-flood-mode")).toHaveText("Precalculada · CPU");
  await expect(flood.getByText("sin verificar para sitios reales", { exact: true })).toBeVisible();
  await expect(flood.locator(":scope > p").getByText("Modelo verificado con casos de referencia; sin verificar para sitios reales", { exact: true })).toBeVisible();
  const drainSlope = flood.getByText("El modelo agrega una pendiente del 1 % al canal de salida fuera de la cuenca (supuesto, sin verificar).");
  await expect(drainSlope).toBeVisible();
  const sources = flood.getByTestId("debris-flood-provenance");
  await expect(sources).not.toHaveAttribute("open");
  await sources.getByText("Fuentes y períodos", { exact: true }).click();
  const terrain = sources.getByText(/^Fuente: Copernicus DEM GLO-30 \(ESA\)$/);
  await terrain.click();
  await expect(sources.getByText(/Copernicus DEM licence/).last()).toBeVisible();
  const notes = flood.getByTestId("debris-flood-notes");
  await expect(notes).not.toHaveAttribute("open");
  await notes.getByText("Notas del modelo").click();
  await expect(notes.getByText(/Manning n = 0,035/)).toBeVisible();

  const simulate = flood.getByRole("button", { name: "Simular" });
  await simulate.click();
  await expect(flood.getByTestId("debris-flood-mode")).toHaveText(/^En vivo · (CPU|GPU)$/, { timeout: 20_000 });
  await expect(canvas).toHaveAttribute("data-deck-layers", /debris-flood/);
  await expect(simulate).toBeVisible();

  await page.getByTestId("debris-t-5").click();
  await expect(canvas).not.toHaveAttribute("data-deck-layers", /debris-flood/);
  await simulate.click();
  await expect(flood.getByTestId("debris-flood-mode")).toContainText("En vivo", { timeout: 20_000 });
  await expect(drainSlope).toBeVisible();
  await expect(canvas).toHaveAttribute("data-deck-layers", /debris-flood/);

  await page.getByTestId("debris-t-100").click();
  await simulate.click();
  await expect(flood.getByText(/^Simulando en/)).toBeVisible();
  await page.getByTestId("debris-t-10").click();
  await expect(flood.getByTestId("debris-flood-mode")).toHaveText("Precalculada · CPU");

  await page.getByTestId("debris-rank-0").click();
  await expect(notes).not.toHaveAttribute("open");
});
