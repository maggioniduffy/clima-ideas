import { render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { buildBasemapLayer } from "../layers/basemapLayer";
import { MapCanvas } from "./MapCanvas";

vi.mock("@deck.gl/react", () => ({ default: () => null }));

test("river attribution preserves its exact text with and without a basemap", () => {
  const { rerender } = render(<MapCanvas hasRivers />);
  expect(screen.getByTestId("river-attribution").textContent).toBe("Ríos: IGN / Natural Earth");

  rerender(<MapCanvas hasRivers basemap={buildBasemapLayer("light", false, "")} />);
  expect(screen.getByTestId("river-attribution").textContent).toBe(" · Ríos: IGN / Natural Earth");
});
