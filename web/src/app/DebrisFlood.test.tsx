import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { DebrisFlood } from "./DebrisFlood";
import type { FloodResult } from "../flowsim/result";
import type { DebrisFloodState } from "../layers/useDebrisFlood";

const result = {
  verificationStatus: "verificación desde archivo",
  metadata: { backend: "gpu" },
  provenance: [
    { label: "Terreno", source: "Fuente a", period: "Período a" },
    { label: "Salida", source: "Fuente b", period: "Período b" },
    { label: "Manning", source: "sin verificar", period: "sin verificar" },
  ],
  sources: { source: "fuente original", period: "período original" },
  points: [{ id: "outlet", series: [] }],
} as unknown as FloodResult;

test("results preserve verification and provenance, and an empty outlet has no numeric depth", () => {
  const { rerender } = render(<DebrisFlood state={{ status: "result", mode: "precomputed", result }} />);
  expect(screen.getByText("Modelo verificado con casos de referencia; sin verificar para sitios reales")).toBeVisible();
  expect(screen.getByText("verificación desde archivo")).toBeVisible();
  expect(screen.getByText("Precalculada · GPU")).toBeVisible();
  expect(screen.getByText("sin datos")).toBeVisible();
  expect(screen.getByText("No se simula aguas abajo de la salida de la cuenca.")).toBeVisible();
  expect(screen.getByText("sin verificar · sin verificar")).toBeVisible();
  const sources = screen.getByText("Fuentes y períodos");
  const values = ["Fuente a", "Período a", "Fuente b", "Período b", "fuente original", "período original"];
  for (const value of values) {
    expect(screen.getByText(value, { exact: false })).not.toBeVisible();
  }
  fireEvent.click(sources);
  for (const label of ["Fuente: Terreno", "Fuente: Salida"]) {
    fireEvent.click(screen.getByText(label));
  }
  for (const value of values) {
    expect(screen.getByText(value, { exact: false })).toBeVisible();
  }
  expect(screen.getByText(/Bajo 0,05 m: transparente/)).toBeVisible();
  rerender(<DebrisFlood state={{ status: "result", mode: "live", result: { ...result, metadata: { ...result.metadata, backend: "cpu" } } }} />);
  expect(screen.getByText("En vivo · CPU")).toBeVisible();
});

test("the published layer has an unavailable message and no simulate button", () => {
  render(<DebrisFlood state={{ status: "unavailable" }} />);
  expect(screen.getByText("La simulación no está disponible.")).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
});

test("index notes are collapsed and kept verbatim even when a simulation is unavailable", () => {
  render(<DebrisFlood state={{ status: "unavailable", notes: ["Nota de un caso sintético."] }} />);
  const summary = screen.getByText("Notas del modelo");
  expect(summary.closest("details")).not.toHaveAttribute("open");
  expect(summary.closest("details")).toHaveClass("disclosure");
  expect(screen.getByText("Nota de un caso sintético.")).not.toBeVisible();
  fireEvent.click(summary);
  expect(screen.getByText("Nota de un caso sintético.")).toBeVisible();
});

test("outlet depth uses the raster maximum or labels the sampled maximum with its interval", () => {
  const sampled = {
    ...result,
    metadata: { ...result.metadata, snapshotIntervalS: 1800 },
    points: [{ id: "outlet", lon: -69, lat: -39, series: [{ time_s: 0, depth_m: 0.1 }] }],
  };
  const { rerender } = render(<DebrisFlood state={{ status: "result", mode: "precomputed", result: sampled, outletMaxH: 0.7 }} />);
  expect(screen.getByText("0,7 m")).toBeVisible();
  rerender(<DebrisFlood state={{ status: "result", mode: "precomputed", result: sampled }} />);
  expect(screen.getByText("0,1 m")).toBeVisible();
  expect(screen.getByText(/muestras cada 30 min/)).toBeVisible();
});

test("only an adjusted outlet displays the adjustment and its distance", () => {
  const { rerender } = render(<DebrisFlood state={{ status: "result", mode: "precomputed", result }} />);
  expect(screen.queryByText(/Salida corrida/)).toBeNull();
  const adjusted = {
    ...result,
    outletAdjustment: { published: { lat: -37, lon: -69 }, used: { lat: -37, lon: -69.0002 }, distance_m: 17.43 },
  };
  rerender(<DebrisFlood state={{ status: "result", mode: "live", result: adjusted }} />);
  expect(screen.getByText("Salida corrida 17,4 m al centro de la celda más cercana (criterio propio, sin verificar)")).toBeVisible();
});

test("live controls expose progress, cancel, retry, and failure", () => {
  const run = vi.fn();
  const cancel = vi.fn();
  const { rerender } = render(<DebrisFlood state={{ status: "ready", run }} />);
  fireEvent.click(screen.getByRole("button", { name: "Simular" }));
  expect(run).toHaveBeenCalledOnce();
  rerender(<DebrisFlood state={{ status: "running", progress: 0.25, backend: "gpu", cancel }} />);
  expect(screen.getByRole("progressbar")).toHaveAttribute("value", "0.25");
  expect(screen.getByText("Simulando en GPU…")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(cancel).toHaveBeenCalledOnce();
  rerender(<DebrisFlood state={{ status: "cancelled", run }} />);
  expect(screen.getByText("Simulación cancelada.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Simular" })).toBeVisible();
  rerender(<DebrisFlood state={{ status: "failed", run }} />);
  expect(screen.getByText("No se pudo cargar o ejecutar la simulación.")).toBeVisible();
});

test("a failed live run shows the precomputed details, failure message and retry together", () => {
  const run = vi.fn();
  const state = { status: "result", mode: "precomputed", result, run, liveFailed: true } as const;
  render(<DebrisFlood state={state satisfies DebrisFloodState} />);
  expect(screen.getByText("Precalculada · GPU")).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("No se pudo cargar o ejecutar la simulación.");
  fireEvent.click(screen.getByRole("button", { name: "Simular" }));
  expect(run).toHaveBeenCalledOnce();
});

test("the drain slope assumption is visible on new results and absent on legacy results", () => {
  const note = "El modelo agrega una pendiente del 1 % al canal de salida fuera de la cuenca (supuesto, sin verificar).";
  const { rerender } = render(<DebrisFlood state={{ status: "result", mode: "precomputed", result }} />);
  expect(screen.queryByText(note)).toBeNull();
  const withSlope = { ...result, outletDrainSlope: 0.01 };
  for (const mode of ["precomputed", "live"] as const) {
    rerender(<DebrisFlood state={{ status: "result", mode, result: withSlope }} />);
    expect(screen.getByText(note)).toBeVisible();
  }
});
