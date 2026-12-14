import { act, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import type { DeckProps, MapViewState } from "@deck.gl/core";
import { buildReliefLayer, parseRelief, reliefColor } from "../layers/reliefLayer";
import { RELIEF_OPACITY_BOTH } from "./MapBackground";
import { buildBasemapLayer } from "../layers/basemapLayer";
import { MapCanvas } from "./MapCanvas";
import { DrapedFloodLayer } from "../layers/drapedLayers";
import { FLAT_RELIEF } from "../layers/reliefSurface";

const deck = vi.hoisted(() => vi.fn<(props: DeckProps) => null>(() => null));
vi.mock("@deck.gl/react", () => ({ default: deck }));

test("river attribution preserves its exact text with and without a basemap", () => {
  const { rerender } = render(<MapCanvas hasRivers />);
  expect(screen.getByTestId("river-attribution").textContent).toBe("Ríos: IGN / Natural Earth");

  rerender(<MapCanvas hasRivers basemap={buildBasemapLayer("light", false, "")} />);
  expect(screen.getByTestId("river-attribution").textContent).toBe(" · Ríos: IGN / Natural Earth");
});

test("draws cached tiles immediately and delays downloads for every zoom, background, theme and drape combination", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
  const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
  const coarse = new Int16Array(227 * 227).fill(-32768);
  const fine = coarse.slice();
  coarse[227 + 1] = 1100;
  fine[227 + 1] = 1500;
  const request = vi.fn<(url: string) => Promise<unknown>>(async (url) => ({
    ok: true,
    json: async () => ({
      version: 1, origin: [-74, -34], core: 225, border: 1, nodata: -32768,
      levels: [
        { id: "1", span: 1, step: 1 / 225, cols: 8, rows: 9, files: ["tiles/1/4_4.bin"] },
        { id: "2", span: 0.25, step: 1 / 900, cols: 32, rows: 36, files: ["tiles/2/17_16.bin"] },
      ],
    }),
    arrayBuffer: async () => (url.includes("tiles%2F2") ? fine : coarse).buffer,
  }));
  vi.stubGlobal("fetch", request);
  const base = parseRelief(new Float32Array([-69.625, -38.125, 900]).buffer);
  const flood = new DrapedFloodLayer({ id: "debris-flood" });
  const fakeDrape = Uint8Array.of(200, 10, 90, 255);
  const lastDeck = () => deck.mock.lastCall![0];
  const move = (zoom: number) => {
    const viewState: MapViewState = { longitude: -69.625, latitude: -38.125, pitch: 40, zoom };
    lastDeck().onViewStateChange?.({ viewState, viewId: "default-view", interactionState: {} });
  };

  try {
    const { rerender } = render(<MapCanvas />);
    const canvas = screen.getByTestId("map-canvas");
    const cached = new Set<string>();
    for (const zoom of [8.49, 8.5, 10.49, 10.5, 12]) {
      for (const mode of ["relief", "both", "basemap"]) {
        for (const theme of ["light", "dark"] as const) {
          for (const drape of [false, true]) {
            const opacity = mode === "both" ? RELIEF_OPACITY_BOTH : 1;
            const enabled = mode !== "basemap" && !drape;
            const layer = buildReliefLayer("relief", base, theme, drape ? fakeDrape : undefined, opacity);
            const layers = [mode === "basemap" ? layer.clone({ visible: false }) : layer, flood];
            const reliefData = mode === "basemap" ? null : base;
            const options = { layerId: "relief", enabled, rivers: null, theme, opacity };
            rerender(<MapCanvas layers={layers} reliefTiles={options} reliefData={reliefData} />);
            const requestsBefore = request.mock.calls.length;
            act(() => move(zoom));
            await act(async () => vi.advanceTimersByTimeAsync(149));
            const usesTiles = enabled && zoom >= 8.5;
            const target = zoom < 10.5 ? "1-4-4" : "2-17-16";
            const alternate = zoom < 10.5 ? "2-17-16" : "1-4-4";
            const available = [target, alternate].find((id) => cached.has(id));
            expect(canvas.getAttribute("data-deck-layers")).toBe(usesTiles && available
              ? `relief-relief,relief-tile-${available},debris-flood`
              : "relief-relief,debris-flood");
            expect(request).toHaveBeenCalledTimes(requestsBefore);
            if (usesTiles && available) {
              const displayed = (lastDeck().layers as (typeof layer)[])[1]!;
              const [lon, lat, z] = displayed.props.data.attributes.getPosition.value;
              const overlay = (lastDeck().layers as typeof flood[]).at(-1)!;
              expect(overlay.props.surface.heightAt(lon!, lat!)).toBe(z);
            }
            await act(async () => vi.advanceTimersByTimeAsync(1));
            if (usesTiles && !cached.has(target)) await act(async () => vi.advanceTimersByTimeAsync(16));

            if (usesTiles) cached.add(target);
            const label = `zoom ${zoom}, ${mode}, ${theme}, drape ${drape}`;
            expect(canvas.getAttribute("data-deck-layers"), label).toBe(usesTiles
              ? `relief-relief,relief-tile-${target},debris-flood`
              : "relief-relief,debris-flood");
            expect(canvas.getAttribute("data-hidden-layers"), label).toBe(mode === "basemap" || usesTiles ? "relief-relief" : "");
            const raised = (lastDeck().layers as typeof flood[]).at(-1)!;
            if (mode === "basemap") {
              expect(raised).toBe(flood);
              expect(raised.props.surface).toBe(FLAT_RELIEF);
            } else {
              expect(raised.props.surface.heightAt(-69.625, -38.125)).toBe(base.positions[2]);
            }
            if (usesTiles) {
              const tile = (lastDeck().layers as (typeof layer)[])[1]!;
              const [lon, lat, z] = tile.props.data.attributes.getPosition.value;
              expect(raised.props.surface.heightAt(lon!, lat!)).toBe(z);
              expect(tile.props.opacity).toBe(opacity);
              expect(tile.props.pointSize).toBe(2);
              expect(Array.from(tile.props.data.attributes.getColor.value)).toEqual([
                ...reliefColor(zoom < 10.5 ? 1100 : 1500, theme), 255,
              ]);
              if (zoom === 12 && mode === "relief" && theme === "light") {
                act(() => lastDeck().onInteractionStateChange?.({ isDragging: true }));
                expect(canvas.getAttribute("data-hidden-layers")).toBe("relief-relief");
                expect((lastDeck().layers as (typeof layer)[])[1]).toBe(tile);
                act(() => move(8.49));
                expect(canvas.getAttribute("data-deck-layers")).toBe("relief-relief,debris-flood");
                act(() => move(12));
                expect((lastDeck().layers as (typeof layer)[])[1]).not.toBe(tile);
                act(() => lastDeck().onInteractionStateChange?.({ isDragging: false }));
              }
            }
          }
        }
      }
    }
    expect(request.mock.calls.map(([url]) => new URL(url, "http://localhost").searchParams.get("file"))).toEqual([
      "tiles/index.json", "tiles/1/4_4.bin", "tiles/2/17_16.bin",
    ]);
  } finally {
    width.mockRestore();
    height.mockRestore();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
