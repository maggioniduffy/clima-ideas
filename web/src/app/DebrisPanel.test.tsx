import { fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { readFileSync } from "node:fs";
import { rankCatchments, type CatchmentCollection, type DebrisPeaks } from "../layers/debrisCatchments";
import type { DebrisState } from "../layers/useDebrisCatchments";
import { DebrisLegend } from "./DebrisLegend";
import { DebrisPanel } from "./DebrisPanel";

const dir = "e2e/fixtures/processed/debris-catchments/";
const geo = JSON.parse(readFileSync(dir + "catchments.geojson", "utf8")) as CatchmentCollection;
const peaks = JSON.parse(readFileSync(dir + "peaks.json", "utf8")) as DebrisPeaks;

const state = (over: Partial<DebrisState> = {}): DebrisState => {
  const ranking = rankCatchments(geo.features, peaks, "hsg-c", 10);
  return {
    status: "ready", peaks, geo, t: 10, cnId: "hsg-c", selectedId: null, selected: null, ranking, top: ranking,
    domain: [0.7, 9], showPlanar: false, setShowPlanar: vi.fn(), planarCount: 1, shownCount: 4, setT: vi.fn(), setCnId: vi.fn(), select: vi.fn(), deckLayers: [], selectedPeak: null, ...over,
  } as unknown as DebrisState;
};

test("ranked list, selectors and fixed caveats are shown without a selection", () => {
  render(<DebrisPanel state={state()} source="Fuente X" period="2000-07-01/2025-06-30" />);
  expect(screen.getAllByTestId(/^debris-rank-\d+$/)).toHaveLength(4);
  expect(screen.getByTestId("debris-rank-0")).toHaveTextContent("1. RP5");
  expect(screen.getByTestId("debris-empty")).toBeInTheDocument();
  expect(screen.getByTestId("debris-t-100")).toHaveTextContent("T 100†");
  expect(screen.getByTestId("debris-cn-hsg-c")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByTestId("debris-scenario-label")).toHaveTextContent("Escenarios de CN (TR-55), no medidos");
  const caveats = screen.getByTestId("debris-caveats");
  for (const txt of ["sin verificar", "TR-55", "bardas patagónicas", "No es un sistema de alerta oficial"]) {
    expect(within(caveats).getAllByText(txt, { exact: false })[0]).toBeVisible();
  }
  expect(screen.getByTestId("debris-source")).not.toBeVisible();
  expect(screen.getByTestId("debris-rain-note")).not.toBeVisible();
  fireEvent.click(screen.getByText("Fuentes y notas"));
  expect(screen.getByTestId("debris-source")).toBeVisible();
  expect(screen.getByTestId("debris-source")).toHaveTextContent("Fuente X");
  expect(screen.getByTestId("debris-source")).toHaveTextContent("2000/01");
  fireEvent.click(screen.getByText("Ver notas"));
  expect(screen.getByTestId("debris-rain-note")).toBeVisible();
  expect(screen.getByTestId("debris-cn-note")).toBeVisible();
});

test("planar-flow catchments are not ranked; the toggle announces their count and calls back", () => {
  const s = state();
  render(<DebrisPanel state={s} source="s" period="p" />);
  expect(screen.getByRole("heading", { name: "Mayores caudales pico: 4 de 4 cuencas con cauce" })).toBeInTheDocument();
  expect(screen.queryByTestId("debris-rank-4")).toBeNull();
  expect(screen.getByTestId("debris-panel")).toHaveAttribute("data-map-shown", "4");
  const toggle = screen.getByTestId("debris-planar-toggle");
  expect(toggle).not.toBeChecked();
  expect(screen.getByText("Mostrar frentes de escurrimiento laminar (1 cuenca)")).toBeInTheDocument();
  fireEvent.click(toggle);
  expect(s.setShowPlanar).toHaveBeenCalledWith(true);
});

test("no toggle when the layer has no planar-flow catchments", () => {
  render(<DebrisPanel state={state({ planarCount: 0 })} source="s" period="p" />);
  expect(screen.queryByTestId("debris-planar-toggle")).toBeNull();
});

test("a planar-flow catchment's panel carries a clear note; an overlapping one names the other target", () => {
  const planar = geo.features.find((f) => f.properties.id === 4)!.properties;
  const { unmount } = render(
    <DebrisPanel state={state({ selectedId: 4, selected: planar, showPlanar: true })} source="s" period="p" />,
  );
  expect(screen.getByTestId("debris-planar-note")).toHaveTextContent("artefacto del D8");
  expect(screen.getByTestId("debris-planar-note")).toHaveTextContent("sin verificar");
  expect(screen.getByTestId("debris-shape")).toHaveTextContent("1 / 18,99");
  expect(screen.queryByTestId("debris-overlap-note")).toBeNull();
  unmount();
  const overlapping = { ...geo.features[1]!.properties, overlaps_id: 0 };
  render(<DebrisPanel state={state({ selectedId: 1, selected: overlapping })} source="s" period="p" />);
  expect(screen.getByTestId("debris-overlap-note")).toHaveTextContent("También desagua sobre RP5 (cuenca 0)");
  expect(screen.queryByTestId("debris-planar-note")).toBeNull();
});

test("the T cells do not wrap", () => {
  render(<DebrisPanel state={state({ selectedId: 0, selected: geo.features[0]!.properties })} source="s" period="p" />);
  expect(screen.getByTestId("debris-peak-row-100").querySelector("th")).toHaveTextContent("T 100†");
});

test("clicking a ranked row, T and CN buttons call back", () => {
  const s = state();
  render(<DebrisPanel state={s} source="s" period="p" />);
  fireEvent.click(screen.getByTestId("debris-rank-2"));
  expect(s.select).toHaveBeenCalledWith(2);
  fireEvent.click(screen.getByTestId("debris-t-50"));
  expect(s.setT).toHaveBeenCalledWith(50);
  fireEvent.click(screen.getByTestId("debris-cn-hsg-d"));
  expect(s.setCnId).toHaveBeenCalledWith("hsg-d");
});

test("selected catchment: properties, one peak row per T with the CN range and critical duration", () => {
  const selected = geo.features[0]!.properties;
  render(<DebrisPanel state={state({ selectedId: 0, selected })} source="s" period="p" />);
  expect(screen.getByTestId("debris-target")).toHaveTextContent("RP5");
  expect(screen.getByTestId("debris-area")).toHaveTextContent("12 km²");
  expect(screen.getByTestId("debris-slope")).toHaveTextContent("3,5°");
  expect(screen.getByTestId("debris-flowpath")).toHaveTextContent("9.000 m");
  expect(screen.getAllByTestId(/^debris-peak-row-/)).toHaveLength(6);
  expect(screen.getByTestId("debris-peak-10")).toHaveTextContent("9,14");
  expect(screen.getByTestId("debris-range-10").textContent).toMatch(/^[\d,]+–[\d,]+$/);
  expect(screen.getByTestId("debris-crit-10").textContent).toMatch(/h$|min$/);
  expect(screen.getByTestId("debris-peak-row-10")).toHaveAttribute("data-current", "true");
  expect(screen.getByTestId("debris-peak-row-100")).toHaveTextContent("T 100†");
});

test("legend shows the log-scale limits and source", () => {
  render(<DebrisLegend domain={[0.7, 9]} source="Fuente Y" />);
  expect(screen.getByTestId("debris-legend-ticks")).toHaveTextContent("0,7");
  expect(screen.getByTestId("debris-legend")).toHaveTextContent("Fuente: Fuente Y");
});

test("the detail rows show the D-infinity area and the prominence with the channel criterion note", () => {
  render(<DebrisPanel state={state({ selectedId: 2, selected: geo.features[2]!.properties })} source="s" period="p" />);
  expect(screen.getByTestId("debris-dinf-area")).toHaveTextContent("3,9 km²");
  expect(screen.getByTestId("debris-prominence")).toHaveTextContent("12,5 veces la mediana vecina");
  expect(screen.getByTestId("debris-channel-note")).toHaveTextContent("sin verificar");
  expect(screen.getByTestId("debris-channel-note")).toHaveTextContent("±500 m");
});
