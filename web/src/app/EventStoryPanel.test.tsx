import { fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import type { ArEvent, ArResponses } from "../api/client";
import type { HindcastCases } from "../layers/hindcast";
import { ArResponseChart } from "./ArResponseChart";
import { EventStoryPanel, type EventStoryPanelProps } from "./EventStoryPanel";

const event: ArEvent = {
  event_id: "AR-1", start: "2023-07-02T12:00:00Z", end: "2023-07-04T00:00:00Z",
  duration_h: 36, n_steps: 36, prob_max: 1, area_frac_max: 0.4, ivt_max: 500,
  ivt_max_time: "2023-07-03T12:00:00Z", ivt_max_lat: -38, ivt_max_lon: -70,
  deg0l_max: 2500, deg0l_mean: 1900, tp_sum_mm: 42.5, enso_phase: null,
};
const other = { ...event, event_id: "AR-2" };
const neighbour = { ...event, event_id: "AR-3", start: "2023-07-05T12:00:00Z", end: "2023-07-06T00:00:00Z" };
const responses: ArResponses = {
  source: "Caudal AIC", period: "1990–2023", window_days_after: 2, context_days_before: 1,
  note: "La ventana es un supuesto.",
  stations: [{ id: "s1", name: "Paso", river: "Limay", regulated: true }],
  events: { "AR-1": [{
    station_id: "s1", q_before: null, q_peak: 42, peak_date: "2023-07-05", lag_days: 3, ratio: null,
    daily: { start: "2023-07-01", q: [null, 8, 9, 23, 42] },
  }] },
};
const forecast = { event_id: "AR-1", date: "2023-07-03", obs_mm: 27, mean: [12, null], min: [9, null], max: [15, null] };
const cases: HindcastCases = {
  id: "hindcast", title: "Hindcast", source: "Modelos", license: "CC0", period: "2022–2023",
  obs_source: "ERA5 caja del modelo", units: "mm/day", leads: [1, 10],
  models: {
    ensemble: {
      label: "Ensamble", source: "Fuente ensamble", license: "CC0", period: "2022–2023", n_members: 4,
      events: [forecast, { ...forecast, event_id: "AR-2", obs_mm: 19 }],
    },
    single: {
      label: "Determinístico", source: "Fuente determinística", license: "CC0", period: "2023", n_members: 1,
      events: [{ ...forecast, mean: [17, null], min: [17, null], max: [17, null] }],
    },
  },
};
const props: EventStoryPanelProps = {
  event, catalog: [event, other, neighbour], source: "ERA5 catálogo", period: "1980–2024",
  river: { status: "ready", data: responses }, forecast: { status: "ready", data: cases }, onClose: vi.fn(),
};

const step = (id: string) => within(screen.getByTestId(`event-story-${id}`));
const figure = (id: string) => step(id).getByTestId("event-story-figure");
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const heading = () => within(screen.getByTestId("event-story")).getByRole("heading", { level: 3 });

test("shows one step and lets the reader advance, go back or jump directly", () => {
  render(<EventStoryPanel {...props} />);
  expect(heading()).toHaveTextContent("Aire");
  expect(screen.getByText("Paso 1 de 4")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Aire" })).toHaveAttribute("aria-current", "step");
  expect(screen.queryByRole("button", { name: "Anterior" })).not.toBeInTheDocument();

  press("Siguiente");
  expect(heading()).toHaveTextContent("Lluvia");
  expect(heading()).toHaveFocus();
  expect(screen.getByRole("button", { name: "Lluvia" })).toHaveAttribute("aria-current", "step");
  expect(screen.getByRole("button", { name: "Aire" })).not.toHaveAttribute("aria-current");
  press("Anterior");
  expect(heading()).toHaveTextContent("Aire");
  expect(heading()).toHaveFocus();

  press("Pronóstico");
  expect(heading()).toHaveTextContent("Pronóstico");
  expect(heading()).toHaveFocus();
  expect(screen.getByText("Paso 4 de 4")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Siguiente" })).not.toBeInTheDocument();
  press("Anterior");
  expect(heading()).toHaveTextContent("Río");
});

test("resets to the first step when the selected event changes", () => {
  const { rerender } = render(<EventStoryPanel {...props} />);
  press("Río");
  rerender(<EventStoryPanel {...props} event={other} />);
  expect(heading()).toHaveTextContent("Aire");
  expect(heading()).toHaveFocus();
  expect(screen.getByRole("button", { name: "Aire" })).toHaveAttribute("aria-current", "step");
});

test("opens each step with its key figure and station lag", () => {
  render(<EventStoryPanel {...props} />);
  expect(figure("air")).toHaveTextContent("IVT máx.");
  expect(figure("air")).toHaveTextContent("500 kg m-1 s-1");
  expect(figure("air")).toHaveTextContent("Duración 36 h");
  press("Lluvia");
  expect(figure("rain")).toHaveTextContent("Acumulado medio");
  expect(figure("rain")).toHaveTextContent("42,5 mm");
  press("Río");
  expect(figure("river")).toHaveTextContent("42 m³/s");
  expect(figure("river")).toHaveTextContent("Paso");
  expect(figure("river")).toHaveTextContent("3 días después del inicio");
  expect(figure("river")).not.toHaveTextContent("→");
  press("Pronóstico");
  expect(figure("forecast")).toHaveTextContent("12,0 mm / 27,0 mm");
});

test("shows the before-to-peak figure when the station has a prior value", () => {
  const river = { ...responses, events: { "AR-1": [{ ...responses.events["AR-1"]![0]!, q_before: 8 }] } };
  render(<EventStoryPanel {...props} river={{ status: "ready", data: river }} />);
  press("Río");
  expect(figure("river")).toHaveTextContent("8 → 42 m³/s");
});

test("names an earlier catalog storm whose window contains a station peak", () => {
  const earlier = { ...event, event_id: "AR-0", start: "2023-07-01T11:00:00Z", end: "2023-07-02T00:00:00Z" };
  const river = {
    ...responses,
    events: { "AR-1": [
      ...responses.events["AR-1"]!,
      { ...responses.events["AR-1"]![0]!, station_id: "s2", peak_date: "2023-07-03", lag_days: 1 },
    ] },
  };
  render(<EventStoryPanel {...props} catalog={[earlier, event, neighbour]} river={{ status: "ready", data: river }} />);
  expect(step("river").getByText("Otras tormentas comparten esta ventana o su caudal máximo: AR-0, AR-3."))
    .toBeInTheDocument();
});

test("shows the four steps in order with their own sources, periods and rain labels", () => {
  render(<><ArResponseChart responses={responses} event={event} /><EventStoryPanel {...props} /></>);
  const panel = within(screen.getByTestId("event-story"));
  expect(figure("air")).toHaveTextContent("36 h");
  expect(step("air").getByText("500 kg m-1 s-1")).toBeInTheDocument();
  expect(step("air").getByText(/38.00 °S, 70.00 °O/)).toBeInTheDocument();
  expect(step("air").getByText(/ERA5 catálogo.*1980–2024/)).toBeInTheDocument();
  expect(step("rain").getByText("42,5 mm")).toBeInTheDocument();
  expect(step("rain").getByText("Acumulado medio en el área de detección durante todo el evento (ERA5)")).toBeInTheDocument();
  expect(step("rain").getByText(/ERA5 catálogo.*1980–2024/)).toBeInTheDocument();
  expect(step("river").getByText(/coincide con/i)).toBeInTheDocument();
  expect(step("river").getByText(/AR-2.*AR-3/)).toBeInTheDocument();
  expect(step("river").getByText(/Caudal AIC.*1990–2023/)).toBeInTheDocument();
  expect(step("river").getByText("Regulada: refleja la operación de represas")).toBeInTheDocument();
  expect(step("river").getByText("sin dato")).toBeInTheDocument();
  expect(step("river").getByTestId("story-ar-response-values-s1")).toHaveTextContent("42 m³/s");
  expect(step("river").getByTestId("story-ar-response-values-s1")).toHaveTextContent("3 días después del inicio");
  expect(screen.getByTestId("ar-response-chart-s1")).toBeInTheDocument();
  expect(panel.getByTestId("story-ar-response-chart-s1")).toBeInTheDocument();
  expect(step("forecast").getByText("Lluvia observada en el día válido (ERA5, media de la caja de verificación)")).toBeInTheDocument();
  expect(step("forecast").getByText("27,0 mm", { selector: "dd" })).toBeInTheDocument();
  expect(step("forecast").getByText("12,0 mm", { selector: "dd" })).toBeInTheDocument();
  expect(step("forecast").getByText("9,0 a 15,0 mm")).toBeInTheDocument();
  expect(step("forecast").getByText(/Fuente ensamble.*2022–2023.*ERA5 caja del modelo/)).toBeInTheDocument();
  expect(step("forecast").getByText("Retrospectivo")).toBeInTheDocument();
  expect(step("forecast").getByText(/No es un sistema de alerta oficial/)).toBeInTheDocument();
  press("Pronóstico");
  expect(step("forecast").getAllByRole("link").map((link) => link.textContent)).toEqual(["SMN", "AIC", "Defensa Civil Neuquén"]);
  fireEvent.click(panel.getByRole("button", { name: "Cerrar historia" }));
  expect(props.onClose).toHaveBeenCalledOnce();
});

test.each([
  ["none", "Sin datos"],
  ["loading", "Cargando caudales…"],
  ["error", "No se pudieron cargar los caudales"],
] as const)("keeps navigation available when river data is %s", (status, riverMessage) => {
  render(<EventStoryPanel {...props} river={{ status, data: null }} />);
  press("Río");
  expect(step("river").getByText(riverMessage)).toBeVisible();
  expect(step("river").queryByTestId("event-story-figure")).not.toBeInTheDocument();
  expect(step("river").queryByText(/AR-2/)).not.toBeInTheDocument();
  press("Siguiente");
  expect(heading()).toHaveTextContent("Pronóstico");
  press("Aire");
  expect(heading()).toHaveTextContent("Aire");
});

test.each([
  ["none", "Sin datos"],
  ["loading", "Cargando pronósticos…"],
  ["error", "No se pudieron cargar los pronósticos"],
] as const)("keeps navigation and official links available when forecast data is %s", (status, message) => {
  render(<EventStoryPanel {...props} forecast={{ status, data: null }} />);
  press("Pronóstico");
  expect(step("forecast").getByText(message)).toBeVisible();
  expect(step("forecast").getByText("Retrospectivo")).toBeVisible();
  expect(step("forecast").getByRole("link", { name: "SMN" })).toBeVisible();
  expect(step("forecast").queryByTestId("event-story-figure")).not.toBeInTheDocument();
  press("Anterior");
  expect(heading()).toHaveTextContent("Río");
  press("Lluvia");
  expect(heading()).toHaveTextContent("Lluvia");
});

test("selects a single-member model and an unpublished lead, then falls back for the next event", () => {
  const { rerender } = render(<EventStoryPanel {...props} />);
  press("Pronóstico");
  const model = () => step("forecast").getByRole("combobox", { name: "Modelo" });
  const lead = step("forecast").getByRole("combobox", { name: "Anticipación (días)" });
  expect(within(model()).getAllByRole("option")).toHaveLength(2);
  expect(within(lead).getAllByRole("option").map((option) => option.textContent))
    .toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
  fireEvent.change(model(), { target: { value: "single" } });
  expect(figure("forecast")).toHaveTextContent("17,0 mm / 27,0 mm");
  expect(step("forecast").getByText("Un solo miembro: sin rango")).toBeInTheDocument();
  expect(step("forecast").queryByTestId("hindcast-forecast-band")).not.toBeInTheDocument();
  fireEvent.change(lead, { target: { value: "10" } });
  expect(figure("forecast")).toHaveTextContent("sin pronóstico publicado");
  expect(step("forecast").queryByTestId("hindcast-forecast-marker")).not.toBeInTheDocument();
  rerender(<EventStoryPanel {...props} event={other} />);
  press("Pronóstico");
  expect(model()).toHaveValue("ensemble");
  expect(within(model()).getAllByRole("option")).toHaveLength(1);
  expect(step("forecast").getByText("19,0 mm", { selector: "dd" })).toBeInTheDocument();
  expect(step("river").getByText("Sin datos")).toBeInTheDocument();
  expect(step("river").queryByText(/AR-1|AR-3/)).not.toBeInTheDocument();
  rerender(<EventStoryPanel {...props} event={neighbour} />);
  press("Pronóstico");
  expect(step("forecast").getByText("Sin datos")).toBeVisible();
  expect(step("forecast").queryByRole("combobox")).not.toBeInTheDocument();
});

test("keeps the air timing and other steps when IVT and rain are unpublished", () => {
  render(<EventStoryPanel {...props} event={{ ...event, tp_sum_mm: null, ivt_max: null, ivt_max_time: null }} />);
  expect(figure("air")).toHaveTextContent("36 h");
  expect(step("air").getAllByText("sin dato")).toHaveLength(2);
  expect(figure("air")).toHaveTextContent("sin dato");
  press("Lluvia");
  expect(figure("rain")).toHaveTextContent("Sin datos");
  expect(step("river").getByTestId("story-ar-response-values-s1")).toHaveTextContent("42 m³/s");
  expect(step("forecast").getByText("27,0 mm", { selector: "dd" })).toBeInTheDocument();
});
