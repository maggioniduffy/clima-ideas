import { WebMercatorViewport } from "@deck.gl/core";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { fetchLayerBinary, fetchLayerData } from "../api/client";
import { riverColor, type River } from "./rivers";
import { useReliefTiles, type ReliefTileOptions } from "./useReliefTiles";

vi.mock("../api/client", () => ({ fetchLayerBinary: vi.fn(), fetchLayerData: vi.fn() }));

const binary = vi.mocked(fetchLayerBinary);
const json = vi.mocked(fetchLayerData);
const coarse = (col: number) => "tiles/1/" + col + "_0.bin";
const fine = (col: number) => "tiles/2/" + col + "_0.bin";
const files = Array.from({ length: 8 }, (_, col) => coarse(col));
const detail = Array.from({ length: 32 }, (_, col) => fine(col));
const valid = {
  version: 1, origin: [-74, -38], core: 225, border: 1, nodata: -32768,
  levels: [
    { id: "1", step: 1 / 225, span: 1, cols: 8, rows: 9, files },
    { id: "2", step: 1 / 900, span: 0.25, cols: 32, rows: 36, files: detail },
  ],
};

const options: ReliefTileOptions = { layerId: "relief", enabled: true, rivers: null, theme: "light", opacity: 1 };
function view(col = 0, zoom = 12, latitude = -38.125) {
  const viewport = new WebMercatorViewport({
    longitude: -74 + (col + 0.5) * 0.25, latitude, zoom, width: 300, height: 200, pitch: 40,
  });
  return { viewport, right: viewport.width, top: 0, bottom: viewport.height };
}

const piece = () => new Int16Array(227 * 227).fill(1000).buffer;

function deferred() {
  let resolve!: (buffer: ArrayBuffer) => void;
  let reject!: (error: Error) => void;
  const pending = new Promise<ArrayBuffer>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { pending, resolve, reject };
}

beforeEach(() => {
  vi.resetAllMocks();
  json.mockResolvedValue(valid);
  binary.mockImplementation(async () => piece());
});

test("ignores aborted pan and level requests, publishes only the fully ready selection", async () => {
  const west = deferred();
  const east = deferred();
  const coarseLoad = deferred();
  binary.mockImplementation((_id, file) => (file === fine(0) ? west : file === fine(4) ? east : coarseLoad).pending);
  const { result, rerender } = renderHook(({ viewport }) => useReliefTiles(options, viewport), { initialProps: { viewport: view() } });
  await waitFor(() => expect(binary).toHaveBeenCalledTimes(1));
  const westSignal = binary.mock.calls[0]![2];
  rerender({ viewport: view(4) });
  expect(westSignal?.aborted).toBe(true);
  await waitFor(() => expect(binary).toHaveBeenCalledTimes(2));
  const eastSignal = binary.mock.calls[1]![2];
  rerender({ viewport: view(5, 9, -38.5) });
  expect(eastSignal?.aborted).toBe(true);
  await act(async () => {
    west.resolve(piece());
    east.resolve(piece());
  });
  expect(result.current).toBeNull();
  await act(async () => coarseLoad.resolve(piece()));
  expect(result.current?.layers.map((layer) => layer.id)).toEqual(["relief-tile-1-1-0"]);
});

test("keeps the base during failure and retries only after the piece leaves and reenters the selection", async () => {
  let wrongLength = true;
  binary.mockImplementation(async (_id, file) => file === fine(0) && wrongLength ? new ArrayBuffer(2) : piece());
  const { result, rerender } = renderHook(({ viewport }) => useReliefTiles(options, viewport), { initialProps: { viewport: view() } });
  await waitFor(() => expect(binary).toHaveBeenCalledTimes(1));
  expect(result.current).toBeNull();
  rerender({ viewport: view() });
  expect(binary).toHaveBeenCalledTimes(1);
  rerender({ viewport: view(4) });
  await waitFor(() => expect(result.current?.layers[0]?.id).toBe("relief-tile-2-4-0"));
  const layers = result.current;
  rerender({ viewport: view(4) });
  expect(result.current).toBe(layers);
  wrongLength = false;
  rerender({ viewport: view() });
  await waitFor(() => expect(result.current?.layers[0]?.id).toBe("relief-tile-2-0-0"));
  expect(binary.mock.calls.map(([, file]) => file)).toEqual([fine(0), fine(4), fine(0)]);
});

test("treats unlisted coverage as ready and empty", async () => {
  const { result } = renderHook(() => useReliefTiles(options, view(0, 12, -39.125)));
  await waitFor(() => expect(result.current).toEqual({ layers: [], data: [] }));
  expect(binary).not.toHaveBeenCalled();
});

test.each(["missing", "invalid"])("falls back quietly for a %s index", async (kind) => {
  if (kind === "missing") json.mockRejectedValue(new Error("404"));
  else json.mockResolvedValue({ ...valid, border: 0 });
  const viewport = view();
  const { result, rerender } = renderHook(() => useReliefTiles(options, viewport));
  await act(async () => undefined);
  rerender();
  expect(result.current).toBeNull();
  expect(json).toHaveBeenCalledTimes(1);
  expect(binary).not.toHaveBeenCalled();
});

test("skips disabled relief and aborts both index and piece work when it is no longer needed", async () => {
  json.mockImplementation(() => new Promise(() => undefined));
  const viewport = view();
  const { result, rerender, unmount } = renderHook(({ enabled }) =>
    useReliefTiles({ ...options, enabled }, viewport), { initialProps: { enabled: false } });
  expect(json).not.toHaveBeenCalled();
  rerender({ enabled: true });
  expect(json).toHaveBeenCalledTimes(1);
  const indexSignal = json.mock.calls[0]![2];
  rerender({ enabled: false });
  expect(indexSignal?.aborted).toBe(true);

  json.mockResolvedValue(valid);
  binary.mockImplementation(() => deferred().pending);
  rerender({ enabled: true });
  await waitFor(() => expect(binary).toHaveBeenCalledTimes(1));
  expect(result.current).toBeNull();
  unmount();
  expect(binary.mock.calls[0]![2]?.aborted).toBe(true);
});

test("keeps the base when one of several pieces fails", async () => {
  const ready = deferred();
  const failed = deferred();
  binary.mockImplementation((_id, file) => (file === fine(0) ? ready : failed).pending);
  const viewport = new WebMercatorViewport({ longitude: -73.75, latitude: -38.125, zoom: 12, width: 300, height: 200 });
  const { result } = renderHook(() => useReliefTiles(options, { viewport, right: 300, top: 0, bottom: 200 }));
  await waitFor(() => expect(binary).toHaveBeenCalledTimes(2));
  await act(async () => ready.resolve(piece()));
  expect(result.current).toBeNull();
  await act(async () => failed.reject(new Error("piece unavailable")));
  expect(result.current).toBeNull();
});

test("prepares one draped tile per frame and publishes only the complete set", async () => {
  const callbacks: FrameRequestCallback[] = [];
  const schedule = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => callbacks.push(callback));
  try {
    const viewport = new WebMercatorViewport({ longitude: -73.75, latitude: -38.125, zoom: 12, width: 300, height: 200 });
    const { result } = renderHook(() => useReliefTiles(options, { viewport, right: 300, top: 0, bottom: 200 }, true, true));
    await waitFor(() => expect(binary).toHaveBeenCalledTimes(2));
    expect(result.current).toBeNull();
    expect(callbacks).toHaveLength(1);
    act(() => callbacks.shift()!(0));
    expect(result.current).toBeNull();
    expect(callbacks).toHaveLength(1);
    act(() => callbacks.shift()!(16));
    expect(result.current?.layers.map(({ id }) => id)).toEqual(["relief-tile-2-0-0", "relief-tile-2-1-0"]);
    expect(result.current?.data.map(({ positions }) => positions))
      .toEqual(result.current?.layers.map(({ props }) => props.data.attributes.getPosition.value));
  } finally {
    schedule.mockRestore();
  }
});

test("retains at most 64 decoded pieces and reuses the most recently viewed ones", async () => {
  const all = Array.from({ length: 65 }, (_, i) => `tiles/2/${i % 32}_${Math.floor(i / 32)}.bin`);
  json.mockResolvedValue({ ...valid, levels: [valid.levels[0], { ...valid.levels[1], files: all }] });
  const sparse = new Int16Array(227 * 227).fill(-32768);
  sparse[227 + 1] = 900;
  binary.mockResolvedValue(sparse.buffer);
  const locate = (i: number) => view(i % 32, 12, -38.125 - Math.floor(i / 32) * 0.25);
  const { result, rerender } = renderHook(({ i }) => useReliefTiles(options, locate(i)), { initialProps: { i: 0 } });
  await waitFor(() => expect(result.current?.layers[0]?.id).toBe("relief-tile-2-0-0"));
  for (let i = 1; i < all.length; i++) {
    await act(async () => rerender({ i }));
    expect(result.current?.layers[0]?.id).toBe(`relief-tile-2-${i % 32}-${Math.floor(i / 32)}`);
  }
  expect(binary).toHaveBeenCalledTimes(65);
  await act(async () => rerender({ i: 1 }));
  expect(binary).toHaveBeenCalledTimes(65);
  await act(async () => rerender({ i: 0 }));
  expect(binary).toHaveBeenCalledTimes(66);
  expect(binary.mock.lastCall?.[1]).toBe(fine(0));
});

test("colors river dots at fine spacing without coloring the adjoining row", async () => {
  const step = 1 / 900;
  const river: River = {
    width: 1,
    path: [[-74, -38 - step / 2], [-74 + 0.25, -38 - step / 2]],
  };
  const viewport = view();
  const { result } = renderHook(() => useReliefTiles({ ...options, rivers: [river] }, viewport));
  await waitFor(() => expect(result.current?.layers[0]?.id).toBe("relief-tile-2-0-0"));
  const colors = result.current!.layers[0]!.props.data.attributes.getColor.value;
  expect(Array.from(colors.slice(0, 4))).toEqual([...riverColor("light"), 255]);
  expect(Array.from(colors.slice(225 * 4, 226 * 4))).not.toEqual([...riverColor("light"), 255]);
});

test("keeps the same layers during a cached pan and draws the base for an uncached area until rest and load", async () => {
  const withRivers: ReliefTileOptions = {
    ...options, rivers: [{ width: 1, path: [[-74, -38.05], [-73.75, -38.05]] }],
  };
  const { result, rerender } = renderHook(({ viewport, resting }) => useReliefTiles(withRivers, viewport, resting),
    { initialProps: { viewport: view(), resting: true } });
  await waitFor(() => expect(result.current?.layers[0]?.id).toBe("relief-tile-2-0-0"));
  const original = result.current;
  const positions = original?.layers[0]?.props.data.attributes.getPosition.value;
  const colors = original?.layers[0]?.props.data.attributes.getColor.value;

  rerender({ viewport: view(0, 12, -38.135), resting: false });
  expect(result.current).toBe(original);
  expect(binary).toHaveBeenCalledTimes(1);
  rerender({ viewport: view(4), resting: false });
  expect(result.current).toBeNull();
  expect(binary).toHaveBeenCalledTimes(1);
  const east = deferred();
  binary.mockReturnValueOnce(east.pending);
  rerender({ viewport: view(4), resting: true });
  expect(result.current).toBeNull();
  expect(binary).toHaveBeenCalledTimes(2);
  await act(async () => east.resolve(piece()));
  expect(result.current?.layers[0]?.id).toBe("relief-tile-2-4-0");

  rerender({ viewport: view(), resting: false });
  expect(result.current?.layers[0]?.id).toBe("relief-tile-2-0-0");
  expect(result.current?.layers[0]).not.toBe(original?.layers[0]);
  expect(result.current?.layers[0]?.props.data.attributes.getPosition.value).toBe(positions);
  expect(result.current?.layers[0]?.props.data.attributes.getColor.value).toBe(colors);
  expect(binary).toHaveBeenCalledTimes(2);
});

test.each([[10.49, 10.5], [10.5, 10.49]])(
  "switches across the threshold from %s to %s using only ready, affordable levels",
  async (from, to) => {
    const initialId = from < 10.5 ? "relief-tile-1-0-0" : "relief-tile-2-0-0";
    const targetId = to < 10.5 ? "relief-tile-1-0-0" : "relief-tile-2-0-0";
    const { result, rerender } = renderHook(({ zoom, resting }) => useReliefTiles(options, view(0, zoom), resting),
      { initialProps: { zoom: from, resting: true } });
    await waitFor(() => expect(result.current?.layers[0]?.id).toBe(initialId));
    const first = result.current;
    const target = deferred();
    binary.mockReturnValueOnce(target.pending);

    rerender({ zoom: to, resting: false });
    expect(result.current).toBe(first);
    expect(binary).toHaveBeenCalledTimes(1);
    rerender({ zoom: to, resting: true });
    expect(result.current).toBe(first);
    expect(binary).toHaveBeenCalledTimes(2);
    await act(async () => target.resolve(piece()));
    expect(result.current?.layers.map(({ id }) => id)).toEqual([targetId]);

    rerender({ zoom: from, resting: false });
    expect(result.current?.layers.map(({ id }) => id)).toEqual([initialId]);
    rerender({ zoom: to, resting: false });
    expect(result.current?.layers.map(({ id }) => id)).toEqual([targetId]);
    expect(binary).toHaveBeenCalledTimes(2);
    rerender({ zoom: 8.49, resting: false });
    expect(result.current).toBeNull();
  },
);

test("uses the base immediately when the drape turns on mid-pan", async () => {
  const { result, rerender } = renderHook(({ enabled, viewport, resting }) =>
    useReliefTiles({ ...options, enabled }, viewport, resting),
  { initialProps: { enabled: true, viewport: view(), resting: true } });
  await waitFor(() => expect(result.current?.layers[0]?.id).toBe("relief-tile-2-0-0"));
  rerender({ enabled: true, viewport: view(0, 12, -38.135), resting: false });
  expect(result.current?.layers[0]?.id).toBe("relief-tile-2-0-0");
  rerender({ enabled: false, viewport: view(0, 12, -38.14), resting: false });
  expect(result.current).toBeNull();
  expect(binary).toHaveBeenCalledTimes(1);
});

test("keeps the cached fallback after a target piece fails, then falls back to base outside coverage", async () => {
  const { result, rerender } = renderHook(({ viewport, resting }) => useReliefTiles(options, viewport, resting),
    { initialProps: { viewport: view(0, 10.49), resting: true } });
  await waitFor(() => expect(result.current?.layers[0]?.id).toBe("relief-tile-1-0-0"));
  const fromCache = result.current;
  const failed = deferred();
  binary.mockReturnValueOnce(failed.pending);
  rerender({ viewport: view(0, 10.5), resting: true });
  await act(async () => failed.reject(new Error("tile unavailable")));
  expect(result.current).toBe(fromCache);
  rerender({ viewport: view(5), resting: false });
  expect(result.current).toBeNull();
  expect(binary).toHaveBeenCalledTimes(2);
});
