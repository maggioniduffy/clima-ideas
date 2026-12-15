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
  expect(panel.getAllByRole("heading", { level: 3 }).map((node) => node.textContent))
    .toEqual(["Aire", "Lluvia", "Río", "Pronóstico"]);
  expect(step("air").getByText("36 h")).toBeInTheDocument();
  expect(step("air").getByText("500 kg m-1 s-1")).toBeInTheDocument();
  expect(step("air").getByText(/38.00 °S, 70.00 °O/)).toBeInTheDocument();
  expect(step("air").getByText(/ERA5 catálogo.*1980–2024/)).toBeInTheDocument();
  expect(step("rain").getByText("42.5 mm")).toBeInTheDocument();
  expect(step("rain").getByText("Acumulado medio en el área de detección durante todo el evento (ERA5)")).toBeInTheDocument();
  expect(step("rain").getByText(/ERA5 catálogo.*1980–2024/)).toBeInTheDocument();
  expect(step("river").getByText(/coincide con/i)).toBeInTheDocument();
  expect(step("river").getByText(/AR-2.*AR-3/)).toBeInTheDocument();
  expect(step("river").getByText(/Caudal AIC.*1990–2023/)).toBeInTheDocument();
  expect(step("river").getByText("Regulada: refleja la operación de represas")).toBeInTheDocument();
  expect(step("river").getByText("sin dato")).toBeInTheDocument();
  expect(step("river").getByText("42 m³/s")).toBeInTheDocument();
  expect(step("river").getByText(/3 días después del inicio/)).toBeInTheDocument();
  expect(screen.getByTestId("ar-response-chart-s1")).toBeInTheDocument();
  expect(panel.getByTestId("story-ar-response-chart-s1")).toBeInTheDocument();
  expect(step("forecast").getByText("Lluvia observada en el día válido (ERA5, media de la caja de verificación)")).toBeInTheDocument();
  expect(step("forecast").getByText("27,0 mm")).toBeInTheDocument();
  expect(step("forecast").getByText("12,0 mm")).toBeInTheDocument();
  expect(step("forecast").getByText("9,0 a 15,0 mm")).toBeInTheDocument();
  expect(step("forecast").getByText(/Fuente ensamble.*2022–2023.*ERA5 caja del modelo/)).toBeInTheDocument();
  expect(step("forecast").getByText("Retrospectivo")).toBeInTheDocument();
  expect(step("forecast").getByText(/No es un sistema de alerta oficial/)).toBeInTheDocument();
  expect(step("forecast").getAllByRole("link").map((link) => link.textContent)).toEqual(["SMN", "AIC", "Defensa Civil Neuquén"]);
  fireEvent.click(panel.getByRole("button", { name: "Cerrar historia" }));
  expect(props.onClose).toHaveBeenCalledOnce();
});

test.each([
  ["none", "Sin datos"],
  ["loading", "Cargando caudales…"],
  ["error", "No se pudieron cargar los caudales"],
] as const)("keeps the other steps visible when river data is %s", (status, riverMessage) => {
  render(<EventStoryPanel {...props} river={{ status, data: null }} />);
  expect(step("river").getByText(riverMessage)).toBeInTheDocument();
  expect(step("river").queryByText(/AR-2/)).not.toBeInTheDocument();
  expect(step("air").getByText("36 h")).toBeInTheDocument();
  expect(step("rain").getByText("42.5 mm")).toBeInTheDocument();
  expect(step("forecast").getByText("27,0 mm")).toBeInTheDocument();
});

test.each([
  ["none", "Sin datos"],
  ["loading", "Cargando pronósticos…"],
  ["error", "No se pudieron cargar los pronósticos"],
] as const)("keeps the other steps visible when forecast data is %s", (status, message) => {
  render(<EventStoryPanel {...props} forecast={{ status, data: null }} />);
  expect(step("forecast").getByText(message)).toBeInTheDocument();
  expect(step("air").getByText("36 h")).toBeInTheDocument();
  expect(step("rain").getByText("42.5 mm")).toBeInTheDocument();
  expect(step("river").getByText("42 m³/s")).toBeInTheDocument();
});

test("selects a single-member model and an unpublished lead, then falls back for the next event", () => {
  const { rerender } = render(<EventStoryPanel {...props} />);
  const model = () => step("forecast").getByRole("combobox", { name: "Modelo" });
  const lead = step("forecast").getByRole("combobox", { name: "Anticipación (días)" });
  expect(within(model()).getAllByRole("option")).toHaveLength(2);
  expect(within(lead).getAllByRole("option").map((option) => option.textContent))
    .toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
  fireEvent.change(model(), { target: { value: "single" } });
  expect(step("forecast").getByText("17,0 mm")).toBeInTheDocument();
  expect(step("forecast").getByText("Un solo miembro: sin rango")).toBeInTheDocument();
  expect(step("forecast").queryByTestId("hindcast-forecast-band")).not.toBeInTheDocument();
  fireEvent.change(lead, { target: { value: "10" } });
  expect(step("forecast").getByText("sin pronóstico publicado")).toBeInTheDocument();
  expect(step("forecast").queryByTestId("hindcast-forecast-marker")).not.toBeInTheDocument();
  rerender(<EventStoryPanel {...props} event={other} />);
  expect(model()).toHaveValue("ensemble");
  expect(within(model()).getAllByRole("option")).toHaveLength(1);
  expect(step("forecast").getByText("19,0 mm")).toBeInTheDocument();
  expect(step("river").getByText("Sin datos")).toBeInTheDocument();
  expect(step("river").queryByText(/AR-1|AR-3/)).not.toBeInTheDocument();
  rerender(<EventStoryPanel {...props} event={neighbour} />);
  expect(step("forecast").getByText("Sin datos")).toBeInTheDocument();
  expect(step("forecast").queryByRole("combobox")).not.toBeInTheDocument();
});

test("keeps the air timing and other steps when IVT and rain are unpublished", () => {
  render(<EventStoryPanel {...props} event={{ ...event, tp_sum_mm: null, ivt_max: null, ivt_max_time: null }} />);
  expect(step("air").getByText("36 h")).toBeInTheDocument();
  expect(step("air").getAllByText("sin dato")).toHaveLength(2);
  expect(step("rain").getByText("Sin datos")).toBeInTheDocument();
  expect(step("river").getByText("42 m³/s")).toBeInTheDocument();
  expect(step("forecast").getByText("27,0 mm")).toBeInTheDocument();
});
