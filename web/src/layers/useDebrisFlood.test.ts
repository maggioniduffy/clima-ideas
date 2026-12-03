import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fetchLayerBinary, fetchLayerData, type LayerManifest } from "../api/client";
import { runFlood, type FloodProgress } from "../flowsim/client";
import type { FloodData } from "../flowsim/result";
import type { CatchmentFeature } from "./debrisCatchments";
import { useDebrisFlood } from "./useDebrisFlood";

vi.mock("../api/client", () => ({ fetchLayerBinary: vi.fn(), fetchLayerData: vi.fn() }));
vi.mock("../flowsim/client", () => ({ runFlood: vi.fn() }));

const layer = (files: string[]) => ({ id: "debris-catchments", files }) as LayerManifest;
const feature = (id: number) => ({ properties: { id } }) as CatchmentFeature;
const first = feature(7);
const second = feature(8);
const catalog = layer(["flood/index.json", "flood/results.json"]);
const live = layer(["flood/index.json"]);
const index = {
  version: 1, ids: ["7", "8"], storms: "flood/storms.json", dem: { path: "flood/dem/{id}.tif" },
  notes: ["Elección propia, sin verificar."],
};
const grid = {
  nx: 1, ny: 1, dx: 30, dy: 30, origin: { easting: 500000, northing: 5680000 },
  crs: { epsg: 32719, zone: 19, south: true },
};
const maxh = "flood/results/7_T10_hsg-c.maxH.bin";
const json = "flood/results/7_T10_hsg-c.json";
const result: FloodData["result"] = {
  schemaVersion: 1, grid, verificationStatus: "raw", provenance: [],
  points: [{ id: "outlet", lon: -68.999827, lat: -39.028912, series: [{ time_s: 0, depth_m: 0.02 }] }],
  metadata: {
    backend: "cpu", solverVersion: "0.1.0", commit: "sin verificar", createdAt: "2026-01-01T00:00:00Z",
    verificationReport: { schemaVersion: 1, commitSha: "sin verificar" },
    snapshotIntervalS: 1, steps: 1, intervalGrown: false,
  },
  sources: { source: "caso sintético", period: "caso sintético" },
  maxH: { path: maxh, shape: [1, 1], dtype: "float32", byteOrder: "little", units: "m" },
};
const data: FloodData = { result, maxH: new Float32Array([0.2]) };
const gpuData: FloodData = {
  result: { ...result, metadata: { ...result.metadata, backend: "gpu" } },
  maxH: new Float32Array([0.4]),
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("ImageData", class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
  vi.mocked(fetchLayerData).mockImplementation(async (_id, path) => {
    if (path === "flood/index.json") return index;
    if (path === "flood/results.json") return { version: 1, runs: [{ id: "7", t: "10", cn: "hsg-c", json, maxh }] };
    if (path === json) return result;
    if (path === index.storms) return {};
    throw new Error(String(path));
  });
  vi.mocked(fetchLayerBinary).mockImplementation(async () => data.maxH.buffer as ArrayBuffer);
});
afterEach(() => vi.unstubAllGlobals());

test("no index keeps the simulation unavailable and makes no flood requests", () => {
  const { result } = renderHook(() => useDebrisFlood(layer([]), true, first, 10, "hsg-c"));
  expect(result.current.state.status).toBe("unavailable");
  expect(fetchLayerData).not.toHaveBeenCalled();
  expect(runFlood).not.toHaveBeenCalled();
});

test("a precomputed match loads the nested side file and renders an overlay, while a different CN can run live", async () => {
  const { result, rerender } = renderHook(({ cn }) => useDebrisFlood(catalog, true, first, 10, cn), {
    initialProps: { cn: "hsg-c" },
  });
  await waitFor(() => expect(result.current.state).toMatchObject({ status: "result", mode: "precomputed" }));
  expect(result.current.layer?.id).toBe("debris-flood");
  expect(result.current.state).toMatchObject({ outletMaxH: expect.closeTo(0.2), notes: index.notes });
  expect(fetchLayerBinary).toHaveBeenCalledWith("debris-catchments", maxh, expect.any(AbortSignal));
  expect(runFlood).not.toHaveBeenCalled();
  rerender({ cn: "0085" });
  expect(result.current.state.status).toBe("ready");
  expect(result.current.state).toMatchObject({ notes: index.notes });
  expect(result.current.layer).toBeNull();
});

test("notes from a loaded input index stay visible if the result catalog fails", async () => {
  vi.mocked(fetchLayerData).mockImplementation(async (_id, path) => {
    if (path === "flood/index.json") return index;
    throw new Error("result catalog unavailable");
  });
  const { result } = renderHook(() => useDebrisFlood(catalog, true, first, 10, "hsg-c"));
  await waitFor(() => expect(result.current.state).toMatchObject({ status: "failed", notes: index.notes }));
});

const start = (state: ReturnType<typeof useDebrisFlood>["state"]) => {
  const run = "run" in state ? state.run : undefined;
  expect(run).toBeTypeOf("function");
  act(() => { run?.(); });
};

test("a precomputed case can run live, replacing both the result and its overlay", async () => {
  vi.mocked(runFlood).mockImplementation(async (_input, _signal, progress) => {
    progress({ backend: "gpu", progress: 0.25 });
    return gpuData;
  });
  const { result } = renderHook(() => useDebrisFlood(catalog, true, first, 10, "hsg-c"));
  await waitFor(() => expect(result.current.state).toMatchObject({ status: "result", mode: "precomputed" }));
  start(result.current.state);
  expect(result.current.state.status).toBe("running");
  expect(result.current.layer).toBeNull();
  await waitFor(() => expect(result.current.state).toMatchObject({
    status: "result", mode: "live", result: gpuData.result, outletMaxH: expect.closeTo(0.4),
  }));
  expect(result.current.layer?.id).toBe("debris-flood");
});

test.each(["cancel", "failure"])("a precomputed result returns after live %s and can be retried", async (action) => {
  let complete!: (data: FloodData) => void;
  let fail!: (error: Error) => void;
  let progress!: (event: FloodProgress) => void;
  vi.mocked(runFlood).mockImplementationOnce((_input, _signal, onProgress) => new Promise((resolve, reject) => {
    complete = resolve;
    fail = reject;
    progress = onProgress;
  })).mockResolvedValueOnce(gpuData);
  const { result } = renderHook(() => useDebrisFlood(catalog, true, first, 10, "hsg-c"));
  await waitFor(() => expect(result.current.state).toMatchObject({ status: "result", mode: "precomputed" }));
  const precomputedLayer = result.current.layer;
  start(result.current.state);
  await waitFor(() => expect(runFlood).toHaveBeenCalledOnce());
  act(() => progress({ backend: "gpu", progress: 0.25 }));
  expect(result.current.state).toMatchObject({ status: "running", backend: "gpu", progress: 0.25 });
  const state = result.current.state;
  if (state.status !== "running") throw new Error(state.status);
  if (action === "cancel") {
    act(() => state.cancel());
    expect(vi.mocked(runFlood).mock.calls[0][1].aborted).toBe(true);
    await act(async () => complete(gpuData));
    expect(result.current.state).not.toMatchObject({ liveFailed: true });
  } else {
    await act(async () => fail(new Error("simulation failed")));
    expect(result.current.state).toMatchObject({ liveFailed: true });
  }
  expect(result.current.state).toMatchObject({
    status: "result", mode: "precomputed", outletMaxH: expect.closeTo(0.2),
  });
  expect(result.current.layer?.props.bounds).toEqual(precomputedLayer?.props.bounds);
  start(result.current.state);
  await waitFor(() => expect(result.current.state).toMatchObject({ status: "result", mode: "live", result: gpuData.result }));
});

test.each(["id", "t", "cn"])("changing %s aborts the precomputed case's live run and reloads the saved result on return", async (change) => {
  let complete!: (data: FloodData) => void;
  vi.mocked(runFlood).mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }))
    .mockResolvedValueOnce(data);
  const initialProps = { f: first, t: 10, cn: "hsg-c" };
  const { result, rerender } = renderHook(({ f, t, cn }) => useDebrisFlood(catalog, true, f, t, cn), { initialProps });
  await waitFor(() => expect(result.current.state).toMatchObject({ status: "result", mode: "precomputed" }));
  start(result.current.state);
  await waitFor(() => expect(runFlood).toHaveBeenCalledOnce());
  rerender({
    f: change === "id" ? second : first,
    t: change === "t" ? 20 : 10,
    cn: change === "cn" ? "0085" : "hsg-c",
  });
  expect(vi.mocked(runFlood).mock.calls[0][1].aborted).toBe(true);
  expect(result.current.state.status).toBe("ready");
  start(result.current.state);
  await waitFor(() => expect(result.current.state).toMatchObject({ status: "result", mode: "live", result: data.result }));
  await act(async () => complete(gpuData));
  expect(result.current.state).toMatchObject({ status: "result", mode: "live", result: data.result });
  rerender(initialProps);
  await waitFor(() => expect(result.current.state).toMatchObject({ status: "result", mode: "precomputed", result: data.result }));
});

test.each([catalog, live])("reruns a live result with the current inputs and clears it on selection change ($files)", async (manifest) => {
  vi.mocked(runFlood).mockResolvedValueOnce(data).mockResolvedValueOnce(gpuData);
  const { result, rerender } = renderHook(({ t }) => useDebrisFlood(manifest, true, first, t, "hsg-c"), {
    initialProps: { t: 10 },
  });
  if (manifest === catalog) {
    await waitFor(() => expect(result.current.state).toMatchObject({ status: "result", mode: "precomputed" }));
  } else {
    await waitFor(() => expect(result.current.state.status).toBe("ready"));
  }
  start(result.current.state);
  await waitFor(() => expect(result.current.state).toMatchObject({ status: "result", mode: "live", result: data.result }));
  start(result.current.state);
  await waitFor(() => expect(result.current.state).toMatchObject({ status: "result", mode: "live", result: gpuData.result }));
  expect(vi.mocked(runFlood).mock.calls.map(([input]) => [input.catchment, input.t, input.cn])).toEqual([
    [first, 10, "hsg-c"], [first, 10, "hsg-c"],
  ]);
  rerender({ t: 20 });
  expect(result.current.state.status).toBe("ready");
  rerender({ t: 10 });
  if (manifest === catalog) {
    await waitFor(() => expect(result.current.state).toMatchObject({ status: "result", mode: "precomputed", result: data.result }));
  } else {
    expect(result.current.state.status).toBe("ready");
    expect(result.current.layer).toBeNull();
  }
});

test("a precomputed result still shows when there are no live inputs for its catchment", async () => {
  vi.mocked(fetchLayerData).mockImplementation(async (_id, path) => {
    if (path === "flood/index.json") return { ...index, ids: ["8"] };
    if (path === "flood/results.json") return { version: 1, runs: [{ id: "7", t: "10", cn: "hsg-c", json, maxh }] };
    if (path === json) return result;
    throw new Error(String(path));
  });
  const { result: state } = renderHook(() => useDebrisFlood(catalog, true, first, 10, "hsg-c"));
  await waitFor(() => expect(state.current.state).toMatchObject({ status: "result", mode: "precomputed" }));
  expect(state.current.state).not.toMatchObject({ run: expect.any(Function) });
  expect(runFlood).not.toHaveBeenCalled();
});

test.each(["id", "t", "cn", "layer", "cancel"])("%s aborts an active live run and drops its late result", async (change) => {
  let complete: (data: FloodData) => void = () => {};
  let signal: AbortSignal | undefined;
  let progress: ((event: FloodProgress) => void) | undefined;
  vi.mocked(runFlood).mockImplementation((_input, abortSignal, onProgress) => {
    signal = abortSignal;
    progress = onProgress;
    return new Promise((resolve) => { complete = resolve; });
  });
  const initialProps = { active: true, f: first, t: 10, cn: "hsg-c" };
  const { result, rerender } = renderHook(({ active, f, t, cn }) => useDebrisFlood(live, active, f, t, cn), { initialProps });
  await waitFor(() => expect(result.current.state.status).toBe("ready"));
  start(result.current.state);
  await waitFor(() => expect(runFlood).toHaveBeenCalledOnce());
  act(() => progress?.({ backend: "gpu", progress: 0.25 }));
  expect(result.current.state).toMatchObject({ status: "running", backend: "gpu", progress: 0.25 });
  if (change === "cancel") {
    const state = result.current.state;
    if (state.status !== "running") throw new Error(state.status);
    act(() => state.cancel());
    expect(result.current.state.status).toBe("cancelled");
  } else {
    rerender({
      active: change !== "layer",
      f: change === "id" ? second : first,
      t: change === "t" ? 20 : 10,
      cn: change === "cn" ? "0085" : "hsg-c",
    });
  }
  expect(signal?.aborted).toBe(true);
  await act(async () => complete(data));
  expect(result.current.state.status).not.toBe("result");
  expect(result.current.layer).toBeNull();
});

test("a live worker failure is retryable and the eventual result identifies the backend used", async () => {
  vi.mocked(runFlood).mockRejectedValueOnce(new Error("simulation failed")).mockResolvedValueOnce(data);
  const { result } = renderHook(() => useDebrisFlood(live, true, first, 10, "hsg-c"));
  await waitFor(() => expect(result.current.state.status).toBe("ready"));
  start(result.current.state);
  await waitFor(() => expect(result.current.state.status).toBe("failed"));
  const status = result.current.state;
  if (status.status !== "failed") throw new Error(status.status);
  act(() => { status.run?.(); });
  await waitFor(() => expect(result.current.state).toMatchObject({
    status: "result", mode: "live", result: { metadata: { backend: "cpu" } },
  }));
  expect(result.current.layer?.id).toBe("debris-flood");
});
