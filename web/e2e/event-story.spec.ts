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
    const heading = story.getByRole("heading", { level: 3 });
    const next = story.getByRole("button", { name: "Siguiente" });
    const stepBar = story.locator(".event-story-steps");
    const stepButtons = stepBar.getByRole("button");
    await expect(stepButtons).toHaveText(["Aire", "Lluvia", "Río", "Pronóstico"]);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    async function checkNarrowStep() {
      const barFits = await stepBar.evaluate((bar) => {
        const card = bar.closest(".event-story")!.getBoundingClientRect();
        const bounds = bar.getBoundingClientRect();
        return bar.scrollWidth <= bar.clientWidth && bounds.left >= card.left && bounds.right <= card.right;
      });
      expect(barFits, "step bar fits inside the story").toBe(true);
      const labels = await stepButtons.evaluateAll((buttons) => buttons.map((button) => {
        const range = document.createRange();
        range.selectNodeContents(button);
        const text = range.getBoundingClientRect();
        const bounds = button.getBoundingClientRect();
        return {
          label: button.textContent,
          lines: range.getClientRects().length,
          fits: text.left >= bounds.left && text.right <= bounds.right,
        };
      }));
      expect(labels).toEqual(["Aire", "Lluvia", "Río", "Pronóstico"].map((label) => ({ label, lines: 1, fits: true })));
      expect(await story.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      // Check visible detail tables so hidden steps and the rain figure do not affect the widths.
      const labelWidths = await story.locator("dl.kv dt:visible").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
      if (labelWidths.length) expect(Math.min(...labelWidths)).toBeGreaterThanOrEqual(100);
    }

    await expect(heading).toHaveText(/Aire$/);
    await expect(story.getByRole("button", { name: "Anterior" })).toHaveCount(0);
    await checkNarrowStep();
    await story.getByRole("button", { name: "Aire" }).focus();
    for (const step of ["Lluvia", "Río", "Pronóstico"]) {
      for (let tabs = 0; tabs < 20; tabs++) {
        await page.keyboard.press("Tab");
        if (await next.evaluate((button) => document.activeElement === button)) break;
      }
      await expect(next).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(heading).toHaveText(new RegExp(`${step}$`));
      await expect(heading).toBeFocused();
      await expect(story.getByRole("button", { name: step, exact: true })).toHaveAttribute("aria-current", "step");
      if (step === "Río") await expect(story.getByTestId("story-ar-response-chart-1001")).toBeVisible();
      await checkNarrowStep();
    }
    await expect(next).toHaveCount(0);
    await expect(story.getByTestId("hindcast-forecast-chart")).toBeVisible();
    await expect(story.getByText("21/07/2000")).toBeVisible();
    await expect(story.getByText("Un solo miembro: sin rango")).toBeVisible();
    const lead = story.getByRole("combobox", { name: "Anticipación (días)" });
    await lead.focus();
    await page.keyboard.press("End");
    await expect(lead).toHaveValue("10");
    await expect(story.getByTestId("hindcast-forecast-marker")).toHaveAttribute("data-lead", "10");
    expect(requests).toBe(1);

    await page.getByTestId("tour-toggle").click();
    await expect(story).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(story).toBeVisible();
    await story.getByRole("button", { name: "Pronóstico", exact: true }).click();
    await page.getByTestId("month-expand-2000-03").click();
    await page.getByTestId("event-AR-2000-001").click();
    const nextStory = page.getByRole("region", { name: "Historia del evento · AR-2000-001" });
    await expect(nextStory.getByRole("heading", { level: 3 })).toHaveText(/Aire$/);
    await expect(nextStory.getByRole("heading", { level: 3 })).toBeFocused();
    await nextStory.getByRole("button", { name: "Río", exact: true }).click();
    await expect(nextStory.getByTestId("event-story-river")).toBeVisible();
    await expect(nextStory.getByTestId("event-story-river")).toContainText("Sin datos");
    await nextStory.getByRole("button", { name: "Pronóstico", exact: true }).click();
    await expect(nextStory.getByTestId("event-story-forecast")).toBeVisible();
    await expect(nextStory.getByTestId("event-story-forecast")).toContainText("Sin datos");
    await nextStory.getByRole("button", { name: "Cerrar historia" }).press("Enter");
    await expect(nextStory).toHaveCount(0);
    await expect(open).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(nextStory).toBeVisible();
    await setLayer(page, "ar-events", false);
    await expect(nextStory).toHaveCount(0);
    expect(requests).toBe(1);
  });
}
