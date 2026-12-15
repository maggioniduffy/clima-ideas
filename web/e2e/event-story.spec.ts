import { readFileSync } from "node:fs";
import { expect, setLayer, test } from "./fixtures/test";
import type { HindcastCases } from "../src/layers/hindcast";

const cases: HindcastCases = JSON.parse(readFileSync(new URL("./fixtures/processed/hindcast-verification/cases.json", import.meta.url), "utf8"));

for (const theme of ["light", "dark"] as const) {
  test(`event story uses the selected event and fits 390 px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: theme });
    let requests = 0;
    await page.route("**/api/layers/hindcast-verification/data?file=cases.json", async (route) => {
      requests += 1;
      const ifs = cases.models.ifs!;
      await route.fulfill({
        json: { ...cases, models: { ifs: { ...ifs, events: [{ ...ifs.events[0], event_id: "AR-2000-002", date: "2000-07-21" }] } } },
      });
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await setLayer(page, "ar-events");
    const open = page.getByRole("button", { name: "Ver historia del evento" });
    await expect(open).toHaveCount(0);
    await page.getByTestId("year-expand-2000").click();
    await page.getByTestId("month-expand-2000-07").click();
    await page.getByTestId("event-AR-2000-002").click();
    await expect(page.getByTestId("ar-response-chart-1001")).toBeVisible();
    expect(requests).toBe(0);
    await open.focus();
    await page.keyboard.press("Enter");

    const story = page.getByRole("region", { name: "Historia del evento · AR-2000-002" });
    await expect(story.getByRole("heading", { level: 3 })).toHaveText(["Aire", "Lluvia", "Río", "Pronóstico"]);
    await expect(story.getByTestId("story-ar-response-chart-1001")).toBeVisible();
    await expect(story.getByTestId("hindcast-forecast-chart")).toBeVisible();
    await expect(story.getByText("21/07/2000")).toBeVisible();
    await expect(story.getByText("Un solo miembro: sin rango")).toBeVisible();
    const lead = story.getByRole("combobox", { name: "Anticipación (días)" });
    await lead.focus();
    await page.keyboard.press("End");
    await expect(lead).toHaveValue("10");
    await expect(story.getByTestId("hindcast-forecast-marker")).toHaveAttribute("data-lead", "10");
    expect(requests).toBe(1);
    expect(await story.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    // a long value must not squeeze its label column down to one letter per line
    const labelWidths = await story.locator("dl.kv dt").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
    expect(Math.min(...labelWidths)).toBeGreaterThanOrEqual(100);

    await page.getByTestId("tour-toggle").click();
    await expect(story).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(story).toBeVisible();
    const close = story.getByRole("button", { name: "Cerrar historia" });
    await close.focus();
    await page.keyboard.press("Enter");
    await expect(story).toHaveCount(0);
    await expect(open).toBeFocused();
    await page.keyboard.press("Enter");
    await page.getByTestId("month-expand-2000-03").click();
    await page.getByTestId("event-AR-2000-001").click();
    const nextStory = page.getByRole("region", { name: "Historia del evento · AR-2000-001" });
    await expect(nextStory.getByTestId("event-story-river")).toContainText("Sin datos");
    await expect(nextStory.getByTestId("event-story-forecast")).toContainText("Sin datos");
    await setLayer(page, "ar-events", false);
    await expect(nextStory).toHaveCount(0);
    expect(requests).toBe(1);
  });
}
