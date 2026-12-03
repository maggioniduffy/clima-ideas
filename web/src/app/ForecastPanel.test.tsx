import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import type { Outlook } from "../layers/forecast";
import type { ForecastState } from "../layers/useForecastOutlook";
import { ForecastPanel } from "./ForecastPanel";

const fixture = JSON.parse(readFileSync("e2e/fixtures/processed/forecast-outlook/outlook.json", "utf8")) as Outlook;

const panel = (over: Partial<ForecastState> = {}, o: Outlook = fixture) =>
  render(
    <ForecastPanel state={{ status: "ready", outlook: o, ...over } as ForecastState} source="Fuente X" period="2026-11-22/2026-11-22" license="CC0" />,
  );

// Synthetic leads so the assertions do not depend on the fixture's numbers.
const lead = (n: number, over: object = {}) => ({
  ...fixture.regions[0]!.leads[0]!,
  lead: n,
  valid_date: "2026-11-23",
  p: 0.1,
  p_shown: 0.1,
  above_cap: false,
  prob_cap: 0.3,
  estado: "Experimental",
  history: { n: 40, n_events: 3, n_events_pooled: 4, skill: 0.12, ci: [-0.05, 0.3], pod: 0.5, far: 0.6, insufficient: false },
  ...over,
});
const synthetic = (leads: object[]): Outlook => ({ ...fixture, regions: [{ id: "r1", label: "Región uno", threshold_mm: 25, leads: leads as never }] });
const openNumbers = () => fireEvent.click(screen.getByText("Todos los números (tabla)"));

test.each([
  { name: "strictly below", input: { p_low: 0.01, p_high: 0.04 }, group: "below" },
  { name: "lower edge equality", input: { p_low: 0.01, p_high: 0.05 }, group: "usual" },
  { name: "upper edge equality", input: { p_low: 0.08, p_high: 0.12 }, group: "usual" },
  { name: "strictly above", input: { p_low: 0.09, p_high: 0.12 }, group: "above" },
  { name: "above cap", input: { above_cap: true }, group: "capped" },
  { name: "unflagged value above cap", input: { p: 0.35 }, group: "capped" },
  { name: "missing probability", input: { p: null }, group: "missing" },
  { name: "missing interval", input: { p_high: null }, group: "missing" },
  { name: "missing climatology point", input: { clim_p: null }, group: "missing" },
  { name: "missing climatology range", input: { clim_low: null }, group: "missing" },
])("assigns $name to exactly one row", ({ input, group }) => {
  panel({}, synthetic([lead(1, { p_low: 0.04, p_high: 0.07, clim_p: 0.06, clim_low: 0.05, clim_high: 0.08, ...input })]));
  expect(screen.getByTestId(`forecast-group-${group}`)).toHaveTextContent("23 nov");
  expect(screen.getAllByText("23 nov", { selector: ".fc-group-dates" })).toHaveLength(1);
  for (const key of ["below", "usual", "above"].filter((key) => key !== group)) {
    expect(within(screen.getByTestId(`forecast-group-${key}`)).getByText("—")).toBeVisible();
  }
});

test("summarizes a ten-day group across month and year using each day's usual range", () => {
  const end = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"];
  const start = ["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06"];
  const winter = { clim_p: 0.06, clim_low: 0.04, clim_high: 0.08 };
  const summer = { clim_p: 0.15, clim_low: 0.12, clim_high: 0.2 };
  panel({}, synthetic([
    ...end.map((valid_date, i) => lead(i + 1, { valid_date, p_low: 0.06, p_high: 0.1, ...winter })),
    ...start.map((valid_date, i) => lead(i + 5, { valid_date, p_low: 0.06, p_high: 0.12, ...summer })),
  ]));
  expect(screen.getByTestId("forecast-group-usual")).toHaveTextContent("28 a 31 dic 2026; 1 a 6 ene 2027");
  expect(screen.getByTestId("forecast-group-below")).toHaveTextContent("—");
  expect(screen.getByTestId("forecast-group-above")).toHaveTextContent("—");
  for (const group of ["below", "usual", "above"]) {
    expect(screen.getByTestId(`forecast-group-${group}`).querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  }
  expect(screen.getByTestId("forecast-chart")).toHaveAccessibleName("Pronóstico y climatología");
  expect(screen.getByTestId("forecast-climatology-legend")).toHaveTextContent("diciembre 2026: 4,0 % a 8,0 %");
  expect(screen.getByTestId("forecast-climatology-legend")).toHaveTextContent("enero 2027: 12 % a 20 %");
  expect(screen.getByTestId("forecast-clim-point-1").getAttribute("y1")).not.toBe(screen.getByTestId("forecast-clim-point-5").getAttribute("y1"));
});

test("draws capped marks at the cap and uses shape to show hindcast evidence", () => {
  const hindcast = { ...fixture.regions[0]!.leads[0]!.hindcast, verdict: "pasa hindcast" };
  panel({}, synthetic([
    lead(1, { p: 0.8, p_shown: 0.8, p_low: 0.7, p_high: 0.9, above_cap: true, hindcast }),
    lead(2, { p: 0.3, p_shown: 0.3, p_low: 0.1, p_high: 0.4, hindcast: { ...hindcast, verdict: "no pasa" } }),
    lead(3, { hindcast: null }),
  ]));
  const chart = screen.getByTestId("forecast-chart");
  expect(chart).toHaveTextContent("0 %");
  expect(chart).not.toHaveTextContent(/(40|70|80|90) %/);
  const first = screen.getByTestId("forecast-dot-1");
  const second = screen.getByTestId("forecast-dot-2");
  expect(first.getAttribute("cy")).toBe(second.getAttribute("cy"));
  const whisker = screen.getByTestId("forecast-range-1");
  expect(whisker).toHaveAttribute("y1", first.getAttribute("cy"));
  expect(whisker).toHaveAttribute("y2", first.getAttribute("cy"));
  expect(screen.getByTestId("forecast-cap-labels")).toHaveTextContent("> 30 %");
  expect(screen.getByTestId("forecast-confidence-1")).toHaveAttribute("data-evidence", "tested");
  expect(screen.getByTestId("forecast-confidence-2")).toHaveAttribute("data-evidence", "untested");
  expect(screen.getByTestId("forecast-confidence-3")).toHaveAttribute("data-evidence", "missing");
  expect(screen.getByTestId("forecast-dot-2")).toHaveAttribute("data-evidence", "untested");
  expect(screen.getByTestId("forecast-confidence")).toHaveTextContent("sin datos");
});

test("names the measured event, leaves essentials visible and closes the disclosures on selection changes", () => {
  panel();
  expect(screen.getByRole("heading", { name: "Lluvia fuerte" })).toBeVisible();
  expect(screen.getByTestId("forecast-definition")).toHaveTextContent("mm o más en el día, promedio de la región");
  for (const key of ["issued", "status", "official", "chart", "climatology-legend"]) expect(screen.getByTestId(`forecast-${key}`)).toBeVisible();
  const allNumbers = () => screen.getByText("Todos los números (tabla)");
  expect(allNumbers().parentElement).not.toHaveAttribute("open");
  fireEvent.click(allNumbers());
  expect(screen.getByRole("table", { name: `Perspectiva a 1–10 días, ${fixture.regions[0]!.label}` })).toBeVisible();
  fireEvent.click(screen.getByTestId(`forecast-region-${fixture.regions[1]!.id}`));
  expect(allNumbers().parentElement).not.toHaveAttribute("open");
  fireEvent.click(allNumbers());
  fireEvent.click(screen.getByTestId("forecast-view-seasonal"));
  fireEvent.click(screen.getByTestId("forecast-view-riskday"));
  expect(allNumbers().parentElement).not.toHaveAttribute("open");
});

test("shows the published label for another variable and identifies a missing definition", () => {
  const o = synthetic([lead(1)]);
  o.variable = "other";
  o.variable_label = "Otra variable";
  o.regions[0]!.threshold_mm = null;
  panel({}, o);
  expect(screen.getByRole("heading", { name: "Otra variable" })).toBeVisible();
  expect(screen.getByTestId("forecast-definition")).toHaveTextContent("sin datos");
});

test("loading and error states show a message and nothing else", () => {
  const { unmount } = panel({ status: "loading", outlook: null });
  expect(screen.getByText("Cargando la perspectiva…")).toBeInTheDocument();
  expect(screen.queryByTestId("forecast-panel")).toBeNull();
  unmount();
  panel({ status: "error", outlook: null });
  expect(screen.getByText("No se pudo cargar la capa de perspectiva")).toBeInTheDocument();
});

test("always shows the official notice, the audience line and the three official links as real external links", () => {
  panel();
  expect(screen.getByTestId("forecast-official")).toHaveTextContent(fixture.notices.official);
  expect(screen.getByTestId("forecast-audience")).toHaveTextContent(fixture.notices.audience);
  const notices = screen.getByTestId("forecast-notices");
  for (const l of fixture.official_links) {
    const a = within(notices).getByRole("link", { name: l.label });
    expect(a).toHaveAttribute("href", l.url);
    expect(a).toHaveAttribute("target", "_blank");
    expect(a).toHaveAttribute("rel", expect.stringContaining("noopener"));
  }
  expect(fixture.official_links).toHaveLength(3);
  // not dismissible: no buttons inside the notices
  expect(within(notices).queryByRole("button")).toBeNull();
});

test("header shows variable, issue date, GEFS init, model, training period and inputs with latency", () => {
  panel();
  expect(screen.getByTestId("forecast-variable")).toHaveTextContent("Lluvia fuerte");
  expect(screen.getByText(fixture.variable_label)).toBeInTheDocument();
  const dmy = (iso: string) => iso.split("-").reverse().join("/");
  expect(screen.getByTestId("forecast-issued")).toHaveAttribute("datetime", fixture.issue_date);
  expect(screen.getByTestId("forecast-gefs")).toHaveTextContent(dmy(fixture.gefs_init_date));
  expect(screen.getByTestId("forecast-model")).toHaveTextContent(`${fixture.model.name} ${fixture.model.version}`);
  expect(screen.getByTestId("forecast-training")).toHaveTextContent(fixture.model.training_period);
  for (const i of fixture.inputs) expect(screen.getByTestId("forecast-inputs")).toHaveTextContent(i.name);
  expect(screen.getByTestId("forecast-inputs").textContent).toMatch(/(≈ \d+ (h|días))|< 1 h/);
});

test("table has headers and one row per lead; the region selector switches the table", () => {
  panel();
  openNumbers();
  const table = screen.getByRole("table", { name: `Perspectiva a 1–10 días, ${fixture.regions[0]!.label}` });
  expect(within(table).getAllByRole("columnheader")).toHaveLength(4);
  expect(within(table).getAllByRole("row")).toHaveLength(1 + fixture.regions[0]!.leads.length);
  expect(screen.getByTestId("forecast-panel")).toHaveAttribute("data-region", fixture.regions[0]!.id);
  const second = fixture.regions[1]!;
  fireEvent.click(screen.getByTestId(`forecast-region-${second.id}`));
  expect(screen.getByTestId("forecast-panel")).toHaveAttribute("data-region", second.id);
  openNumbers();
  expect(screen.getByRole("table", { name: `Perspectiva a 1–10 días, ${second.label}` })).toBeVisible();
});

test("above_cap shows '> cap'; otherwise the shown probability; estado is plain text", () => {
  panel({}, synthetic([lead(1, { above_cap: true, p: 0.6, p_shown: 0.3 }), lead(2, { p_shown: 0.1, estado: "Perspectiva de riesgo" })]));
  expect(screen.getByTestId("forecast-p-1")).toHaveTextContent("> 30 %");
  expect(screen.getByTestId("forecast-p-1")).not.toHaveTextContent("60");
  expect(screen.getByTestId("forecast-p-2")).toHaveTextContent("10 %");
  expect(screen.getByTestId("forecast-p-2").textContent).not.toContain(">");
  expect(screen.getByTestId("forecast-estado-1")).toHaveTextContent("Experimental");
  expect(screen.getByTestId("forecast-estado-2")).toHaveTextContent("Perspectiva de riesgo");
});

test("interval ends above the cap are not shown as numbers", () => {
  panel({}, synthetic([lead(1, { above_cap: true, p: 0.9, p_shown: 0.3, prob_cap: 0.3, p_low: 0.2, p_high: 0.95 })]));
  const cell = screen.getByTestId("forecast-interval-1");
  expect(cell).toHaveTextContent("20 %");
  expect(cell).toHaveTextContent("> 30 %");
  expect(cell).not.toHaveTextContent("95");
});

test("history shows n, events, skill [CI], POD and FAR, or the insufficient text", () => {
  panel(
    {},
    synthetic([
      lead(1),
      lead(2, { history: { n: 9, n_events: null, n_events_pooled: null, skill: null, ci: null, pod: null, far: null, insufficient: true } }),
    ]),
  );
  const h1 = screen.getByTestId("forecast-history-1");
  expect(h1).toHaveTextContent("n 40");
  expect(h1).toHaveTextContent("eventos 3");
  expect(h1).toHaveTextContent("skill 0,12 [-0,05 a 0,30]");
  expect(h1).toHaveTextContent("POD 50 %");
  expect(h1).toHaveTextContent("FAR 60 %");
  expect(screen.getByTestId("forecast-history-2")).toHaveTextContent("Historial insuficiente (n = 9)");
  expect(screen.getByTestId("forecast-history-2").textContent).not.toContain("POD");
});

test("explains each state and shows the history note and cap rule footnotes", () => {
  panel();
  for (const [k, v] of Object.entries(fixture.notices.states)) {
    const dt = screen.getByText(k, { selector: "dt" });
    expect(dt.parentElement).toHaveTextContent(v);
  }
  expect(screen.getByTestId("forecast-history-note")).toHaveTextContent(fixture.history_note);
  expect(screen.getByTestId("forecast-cap-rule")).toHaveTextContent(fixture.cap_rule);
});

test("the chart uses CSS tokens and the panel has no advice wording", () => {
  panel();
  const root = screen.getByTestId("forecast-panel");
  expect(root.querySelectorAll("[style]")).toHaveLength(0);
  expect(root.querySelectorAll("svg:not([aria-hidden])")).toHaveLength(1);
  expect(root.querySelectorAll("svg [fill], svg [stroke]")).toHaveLength(0);
  expect(root.textContent).not.toMatch(/evacu|precauci|recomend|alerta roja|peligro/i);
});

test("latency hours render as hours below two days, as days from two days", () => {
  panel({}, { ...fixture, inputs: [{ name: "A", latency_hours: 6 }, { name: "B", latency_hours: 168 }] });
  expect(screen.getByTestId("forecast-inputs")).toHaveTextContent("A ≈ 6 h");
  expect(screen.getByTestId("forecast-inputs")).toHaveTextContent("B ≈ 7 días");
});

test("threshold and the source line are formatted: es-AR decimals, no unrounded float, no doubled period", () => {
  const o = synthetic([lead(1)]);
  o.regions[0]!.threshold_mm = 15.069199999999979;
  render(<ForecastPanel state={{ status: "ready", outlook: o } as ForecastState} source="Fuente X" period="P" license="CC0. No es una alerta oficial." />);
  expect(screen.getByTestId("forecast-definition")).toHaveTextContent("15,1 mm o más en el día, promedio de la región");
  const src = screen.getByTestId("forecast-source");
  expect(src).toHaveTextContent("Licencia CC0. No es una alerta oficial.");
  expect(src.textContent).not.toMatch(/\.\./);
  expect(screen.getByTestId("forecast-panel").textContent).not.toMatch(/\d\.\d{4,}/);
});
