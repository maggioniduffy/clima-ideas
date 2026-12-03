import { join } from "node:path";
import type { Locator } from "@playwright/test";
import { expect, test, openLayerMenu, setLayer } from "./fixtures/test";

test.use({ tourSeen: false });

const steps = [
  ["Conocé el visor", null],
  ["El mapa", "map-canvas"],
  ["El menú de capas", "layer-menu", "layer-toggle-ar-events"],
  ["El fondo", "map-bg"],
  ["Ríos atmosféricos", "event-card", "event-count"],
  ["El evento elegido", "inspector", "inspector-event"],
  ["La línea de tiempo", "timeline-slot", "replay-slider"],
  ["El Niño y La Niña", "detail-card", "enso-chart"],
  ["Crecidas", "detail-card", "flow-series-chart"],
  ["Convección", "detail-card", "idf-chart"],
  ["Aluviones", "detail-card", "debris-ranking"],
  ["Verificación", "detail-card", "hindcast-forecast-chart"],
  ["Perspectiva", "detail-card", "forecast-variable"],
  ["Listo para explorar", "tour-toggle"],
] as const;

const widths = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
];

async function box(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error(`No browser box for ${locator}`);
  return bounds;
}

type Box = Awaited<ReturnType<typeof box>>;
const edges = ({ x, y, width, height }: Box) => [x, y, x + width, y + height];

function intersects(a: Box, b: Box) {
  return a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 &&
    a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
}

for (const viewport of widths) {
  for (const theme of ["light", "dark"] as const) {
    test(`all 14 tour steps at ${viewport.width}×${viewport.height} in ${theme}`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme: theme });
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const dialog = page.getByRole("dialog");
      const outline = page.getByTestId("tour-outline");
      await expect(page.getByTestId("shell")).toHaveAttribute("inert", "");
      for (const [i, [title, targetId, dataId]] of steps.entries()) {
        await expect(dialog).toHaveAccessibleName(title);
        await expect(dialog).toContainText(`${i + 1} de 14`);
        if (dataId) await expect(page.getByTestId(dataId)).toBeVisible();
        if (i === 0) {
          for (const button of await dialog.getByRole("button").all()) {
            const { width, height } = await box(button);
            expect(width).toBeGreaterThanOrEqual(44);
            expect(height).toBeGreaterThanOrEqual(44);
          }
        }
        if (targetId) {
          const target = page.getByTestId(targetId);
          await expect(outline).toBeVisible();
          await expect.poll(async () => {
            const [card, ring, real] = await Promise.all([box(dialog), box(outline), box(target)]);
            const column = await target.evaluate((node) => {
              const panels = node.closest(".shell-panels");
              if (!panels || getComputedStyle(panels).overflowY !== "auto") return null;
              return panels.getBoundingClientRect().toJSON() as { top: number; bottom: number };
            });
            const clipped = [
              Math.max(0, real.x),
              Math.max(0, real.y, column?.top ?? 0),
              Math.min(viewport.width, real.x + real.width),
              Math.min(viewport.height, real.y + real.height, column?.bottom ?? viewport.height),
            ];
            if (targetId === "map-canvas" && viewport.width > 800) {
              const [panels, timeline, selector] = await Promise.all([
                box(page.getByTestId("panels-slot")),
                box(page.getByTestId("timeline-slot")),
                box(page.getByTestId("map-bg")),
              ]);
              clipped[2] = Math.min(clipped[2]!, panels.x);
              clipped[3] = Math.min(clipped[3]!, timeline.y);
              expect(intersects(card, selector)).toBe(false);
              expect(ring.y + ring.height).toBeGreaterThanOrEqual(selector.y + selector.height - 1);
            }
            const [left, top, right, bottom] = clipped;
            if (intersects(card, { x: left!, y: top!, width: right! - left!, height: bottom! - top! })) {
              // A tall target may continue behind the fixed card and must be cut above it.
              clipped[3] = Math.min(bottom!, card.y - 12);
            }
            return {
              inside: [card, ring].every((b) => b.x >= -1 && b.y >= -1 &&
                b.x + b.width <= viewport.width + 1 && b.y + b.height <= viewport.height + 1),
              apart: !intersects(card, ring),
              aligned: edges(ring).every((edge, j) => Math.abs(edge - clipped[j]!) <= 2),
            };
          }).toEqual({ inside: true, apart: true, aligned: true });
        } else {
          await expect(outline).toBeHidden();
        }
        if (i === 5 && viewport.width === 390) {
          const [bar, help] = await Promise.all([box(page.getByTestId("topbar")), box(page.getByTestId("tour-toggle"))]);
          expect(help.x + help.width).toBeLessThanOrEqual(bar.x + bar.width);
          expect(bar.x + bar.width).toBeLessThanOrEqual(viewport.width);
        }
        if (i === 6) await expect(page.getByTestId("replay-controls")).toHaveAttribute("data-playing", "false");
        if (i === 9) await expect(page.getByTestId("timeline-row-ar")).toHaveCount(0);
        const screenshotDir = process.env.TOUR_SCREENSHOTS;
        if (screenshotDir && viewport.width !== 1024) {
          await page.screenshot({ path: join(screenshotDir, `${viewport.width}-${theme}-${String(i + 1).padStart(2, "0")}.png`) });
        }
        await dialog.getByRole("button", { name: i === 0 ? "Empezar" : i === 13 ? "Cerrar" : "Siguiente", exact: true }).last().click();
      }
      await expect(dialog).toHaveCount(0);
      await expect(page.getByTestId("tour-toggle")).toBeFocused();
      expect(await page.evaluate(() => localStorage.getItem("tour-seen"))).toBe("1");
      await page.reload();
      await expect(page.getByTestId("layer-menu")).toHaveCount(0);
      await openLayerMenu(page);
      await expect(dialog).toHaveCount(0);
    });
  }
}

test("tour keeps keyboard focus inside, navigates, and restores the menu and ENSO", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("tour-seen", "1");
    localStorage.setItem("panel-sizes", '{"panels":440,"timeline":0}');
  });
  await page.goto("/");
  await setLayer(page, "ar-events");
  await page.getByTestId("enso-open").click();
  await page.getByTestId("year-expand-2000").click();
  await page.getByTestId("month-expand-2000-03").click();
  const event = page.getByTestId("event-AR-2000-001");
  await event.click();
  const eventTime = await page.getByTestId("event-start").textContent();
  await openLayerMenu(page);
  await page.getByTestId("tour-toggle").click();
  const dialog = page.getByRole("dialog");
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press(i % 2 ? "Tab" : "Shift+Tab");
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  }
  await dialog.getByRole("button", { name: "Secciones" }).click();
  await dialog.getByRole("button", { name: "El menú de capas" }).click();
  await expect(page.getByTestId("layer-menu")).toBeVisible();
  const checkbox = page.getByTestId("layer-toggle-ar-events");
  const { x, y, width, height } = await box(checkbox);
  await page.mouse.click(x + width / 2, y + height / 2);
  await expect(checkbox).toBeChecked();
  await expect(page.getByTestId("layer-menu")).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(dialog).toHaveAccessibleName("El mapa");
  await page.keyboard.press("ArrowRight");
  await dialog.getByRole("button", { name: "Secciones" }).click();
  await dialog.getByRole("button", { name: "Crecidas" }).click();
  await expect(page.getByTestId("flow-series-chart")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("layer-menu")).toBeVisible();
  await expect(page.getByTestId("layer-toggle-ar-events")).toBeChecked();
  await expect(page.getByTestId("enso-panel")).toBeVisible();
  await expect(page.getByTestId("event-start")).toHaveText(eventTime!);
  await expect(page.getByTestId("timeline-slot")).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("panel-sizes"))).toBe('{"panels":440,"timeline":0}');
});

test("a pending or failed layer never applies a stale step selection", async ({ page }) => {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/layers/flood-stations/data", async (route) => {
    await wait;
    await route.abort();
  });
  await page.goto("/");
  const dialog = page.getByRole("dialog");
  const jump = async (title: string) => {
    await dialog.getByRole("button", { name: "Secciones" }).click();
    await dialog.getByRole("button", { name: title }).click();
  };
  try {
    await jump("Crecidas");
    await expect(dialog).toHaveAccessibleName("Crecidas");
    await expect(page.getByTestId("tour-outline")).toBeHidden();
    await jump("El fondo");
  } finally {
    release();
  }
  await expect(dialog).toHaveAccessibleName("El fondo");
  await jump("Crecidas");
  await expect(dialog).toHaveAccessibleName("Convección");
  await page.keyboard.press("Escape");
  await page.getByTestId("tour-toggle").click();
  await expect(dialog).toHaveAccessibleName("Conocé el visor");
});

test("the event steps use the visible order and restore filters after revealing a fallback", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tour-seen", "1"));
  await page.goto("/");
  await setLayer(page, "ar-events");
  await page.getByTestId("top-toggle").click();
  const dialog = page.getByRole("dialog");
  const openEventStep = async (title: string) => {
    await page.getByTestId("tour-toggle").click();
    await dialog.getByRole("button", { name: "Secciones" }).click();
    await dialog.getByRole("button", { name: title }).click();
    await expect(page.getByTestId("tour-outline")).toBeVisible();
  };

  await openEventStep("El evento elegido");
  await expect(page.getByTestId("inspector")).toContainText("AR-2000-002");
  await page.keyboard.press("Escape");

  await page.getByTestId("year-toggle-2000").uncheck();
  await expect(page.getByTestId("event-count")).toHaveText("0");
  await openEventStep("La línea de tiempo");
  await expect(page.getByTestId("inspector")).toContainText("AR-2000-001");
  await expect(page.getByTestId("year-toggle-2000")).toBeChecked();
  await expect(page.getByTestId("replay-controls")).toHaveAttribute("data-playing", "false");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("year-toggle-2000")).not.toBeChecked();
  await expect(page.getByTestId("inspector-event")).toHaveCount(0);
});
