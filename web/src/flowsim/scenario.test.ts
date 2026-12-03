import { buildScenario, readSideFile, simulate, validateScenario } from "@maggioniduffy/flowsim";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import proj4 from "proj4";
import { expect, test } from "vitest";
import { buildFloodScenario, createFloodScenario, exportFloodResult, type FloodCatchment, type FloodIndex, type FloodStorms } from "./scenario";

const ring = [[-68.103, -39.003], [-68.097, -39.003], [-68.097, -38.997], [-68.103, -38.997], [-68.103, -39.003]];
const hole = [[-68.101, -39.001], [-68.101, -38.999], [-68.099, -38.999], [-68.099, -39.001], [-68.101, -39.001]];
const geometries = [
  { type: "Polygon", coordinates: [ring] },
  { type: "Polygon", coordinates: [ring, hole] },
  { type: "MultiPolygon", coordinates: [[ring]] },
] as const;
const index: FloodIndex = {
  version: 1, ids: ["007"], cell_size_m: 30, tail_s: 2,
  dem: {
    path: "flood/dem/{id}.tif",
    source: { name: "DEM", attribution: "Terrain source", period: "2021", verified: false, url: "https://example.test" },
  },
  catchment: { source: "Catchment source", period: "2018" },
  manning: { n: 0.03, source: "sin verificar", period: "sin verificar" },
  storms: "flood/storms.json", files: [], notes: [],
};
const series = [{ t_s: 0, intensity_mm_h: 0 }, { t_s: 1, intensity_mm_h: 0 }, { t_s: 2, intensity_mm_h: 360 }];
const storms: FloodStorms = {
  version: 1, source: "Storm source", period: "2000–2024", method: "Synthetic", duration_s: 4, step_s: 1,
  storms: { "10": { "0085": { series, total_mm: 0.2, excess_mm: 0.2 } } },
};
const scenario = (geometry: (typeof geometries)[number]) => createFloodScenario(
  index, storms, { geometry, properties: { id: "007", outlet_lat: -39, outlet_lon: -68.10285 } }, "10", "0085",
);

test("builds a scenario from the Python-written debris layer inputs", async () => {
  const read = (path: string) => readFileSync(resolve("e2e/fixtures/processed/debris-catchments", path));
  const index: FloodIndex = JSON.parse(read("flood/index.json").toString());
  const storms: FloodStorms = JSON.parse(read(index.storms).toString());
  const catchments: { features: FloodCatchment[] } = JSON.parse(read("catchments.geojson").toString());
  const catchment = catchments.features.find(({ properties }) => String(properties.id) === index.ids[0])!;
  const scenario = createFloodScenario(index, storms, catchment, 10, "hsg-c");
  expect(Object.keys(storms.storms)).toEqual(["2", "5", "10", "25", "50", "100"]);
  expect(Object.keys(storms.storms["10"])).toEqual(["hsg-b", "hsg-c", "hsg-d"]);
  expect(scenario.storm.series).toHaveLength(48);
  expect(scenario.storm.series.at(-1)?.t_s).toBe(84600);
  expect(scenario.output.times_s).toEqual([0, 108000]);
  const built = await buildScenario(scenario, async (path) => Uint8Array.from(read(path)).buffer);
  expect(built.terrain.activeCount).toBeGreaterThan(0);
  expect(built.terrain.active[built.outlet.index]).toBe(1);
  expect(built.provenance.find(({ input }) => input === "catchment")?.source).toContain("caso sintético");
});

test("retains an active outlet and moves an inactive outlet at most one grid diagonal", async () => {
  const read = (path: string) => readFileSync(resolve("e2e/fixtures/processed/debris-catchments", path));
  const index: FloodIndex = JSON.parse(read("flood/index.json").toString());
  const storms: FloodStorms = JSON.parse(read(index.storms).toString());
  const catchments: { features: FloodCatchment[] } = JSON.parse(read("catchments.geojson").toString());
  const catchment = catchments.features.find(({ properties }) => properties.id === 1)!;
  const scenario = createFloodScenario(index, storms, catchment, 10, "hsg-c");
  const load = async (path: string) => Uint8Array.from(read(path)).buffer;
  const unchanged = await buildFloodScenario(scenario, load);
  expect(unchanged.outletAdjustment).toBeUndefined();
  expect(unchanged.built.scenario).toEqual((await buildScenario(scenario, load)).scenario);

  const projection = proj4("WGS84", "+proj=utm +zone=19 +south +datum=WGS84 +units=m");
  const publishedAt = (northing: number) => {
    const [lon, lat] = projection.inverse([496545, northing]);
    return { lat, lon };
  };
  const withOutlet = (outlet: { lat: number; lon: number }) => ({
    ...scenario,
    terrain: { ...scenario.terrain, outlet },
    output: { ...scenario.output, points: [{ id: "outlet", ...outlet }] },
  });
  const published = publishedAt(5844115);
  const moved = await buildFloodScenario(withOutlet(published), load);
  expect(moved.outletAdjustment).toEqual({
    published, used: { lat: expect.any(Number), lon: expect.any(Number) }, distance_m: expect.closeTo(20),
  });
  expect(moved.built.scenario.terrain.outlet).toEqual(moved.outletAdjustment?.used);
  expect(moved.built.scenario.output.points).toEqual([{ id: "outlet", ...moved.outletAdjustment?.used }]);
  expect(moved.built.terrain.active[moved.built.outlet.index]).toBe(1);
  await expect(buildFloodScenario(withOutlet(publishedAt(5844005)), load)).rejects.toThrow("Outlet must lie inside the catchment");
  const midpoint = projection.inverse([496530, 5844115]);
  const tied = await buildFloodScenario(withOutlet({ lon: midpoint[0], lat: midpoint[1] }), load);
  const tiedPoint = tied.outletAdjustment?.used;
  expect(tiedPoint && projection.forward([tiedPoint.lon, tiedPoint.lat])[0]).toBeCloseTo(496515);
});

test.each(geometries)("scenario v1 preserves geometry, leading zeros and input provenance ($type)", (geometry) => {
  const raw = scenario(geometry);
  expect(validateScenario(raw)).toMatchObject({ ok: true });
  expect(raw).toMatchObject({
    version: 1,
    terrain: {
      catchment: geometry, catchmentSource: "Catchment source", catchmentPeriod: "2018",
      dem: { uri: "flood/dem/007.tif", source: { attribution: "Terrain source", period: "2021" } },
    },
    manning: { source: "sin verificar", period: "sin verificar" },
    storm: { series, durationS: 4, returnPeriodYears: 10, source: "Storm source", period: "2000–2024" },
    output: { times_s: [0, 6], points: [{ lon: -68.10285, lat: -39 }] },
  });
  expect(raw.output.points[0]).toMatchObject(raw.terrain.outlet!);
});

// GDAL Float32, 8×8 cells at 100 m elevation, EPSG:4326 and bounds [-68.104,-39.004,-68.096,-38.996].
const base64 = "SUkqAAgAAAAQAAABAwABAAAACAAAAAEBAwABAAAACAAAAAIBAwABAAAAIAAAAAMBAwABAAAAAQAAAAYBAwABAAAAAQAAABEBBAABAAAAbgEAABUBAwABAAAAAQAAABYBAwABAAAACAAAABcBBAABAAAAAAEAABwBAwABAAAAAQAAAFMBAwABAAAAAwAAAA6DDAADAAAAzgAAAIKEDAAGAAAA5gAAAK+HAwAgAAAAFgEAALCHDAACAAAAVgEAALGHAgAIAAAAZgEAAAAAAAAAoPHSTWJQPwCg8dJNYlA/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAtsp3vpwZRwHNoke18f0PAAAAAAAAAAAABAAEAAAAHAAAEAAABAAIAAQQAAAEAAQAACAAAAQDmEAEIsYcHAAAABggAAAEAjiMJCLCHAQABAAsIsIcBAAAAiG10lh2kckAAAABAplRYQVdHUyA4NHwAAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQg==";
const fixture = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer;
test("builds and runs a CPU solution over a synthetic EPSG:4326 GeoTIFF", async () => {
  const built = await buildScenario(scenario(geometries[0]), async () => fixture);
  const run = await simulate(built, { backend: "cpu", snapshotIntervalS: 1 });
  const { json, files } = await exportFloodResult(built, run);
  expect(run.times.at(-1)).toBe(6);
  expect(run.envelope.maxH.some((depth) => depth > 0)).toBe(true);
  const maxH = readSideFile(json.envelopes.maxH, files.get(json.envelopes.maxH.path)!);
  expect(maxH.every((depth, i) => built.terrain.active[i] || depth === 0)).toBe(true);
  expect(json.metadata).toMatchObject({
    backend: "cpu", solverVersion: "0.1.0", commit: "sin verificar",
    verificationReport: { schemaVersion: 1, commitSha: "sin verificar" },
  });
  expect(json.points[0].series).not.toHaveLength(0);
  expect(files.get(json.envelopes.maxH.path)?.byteLength).toBe(4 * built.grid.nx * built.grid.ny);
});

test("a sloped channel drains more stored water after rain stops", async () => {
  const projection = proj4("WGS84", "+proj=utm +zone=19 +south +datum=WGS84 +units=m");
  const [siteEast, siteNorth] = projection.forward([-68.1, -39]);
  const east = Math.floor(siteEast / 30) * 30;
  const north = Math.floor(siteNorth / 30) * 30;
  const channelRing = [[2, 2], [148, 2], [148, 28], [2, 28], [2, 2]].map(([x, y]) =>
    projection.inverse([east + x, north + y]));
  const [lon, lat] = projection.inverse([east + 15, north + 15]);
  const raw = createFloodScenario(index, storms, {
    geometry: { type: "Polygon", coordinates: [channelRing] },
    properties: { id: "007", outlet_lon: lon, outlet_lat: lat },
  }, 10, "0085");
  const channel = {
    ...raw,
    storm: { ...raw.storm, durationS: 600, series: [{ t_s: 0, intensity_mm_h: 3600 }] },
    output: { ...raw.output, times_s: [0, 3600] },
  };
  const load = async () => fixture;
  const flat = await buildScenario(channel, load);
  const { built } = await buildFloodScenario(channel, load);
  expect(built.terrain.activeCount).toBe(5);
  expect(built.outlet.edge).toBe("left");
  const options = { backend: "cpu", snapshotIntervalS: 600 } as const;
  const flatRun = await simulate(flat, options);
  const slopedRun = await simulate(built, options);
  const storage = (frame: typeof slopedRun.frames[number]) =>
    frame.h.reduce((sum, depth) => sum + depth, 0) * built.grid.dx * built.grid.dy;
  expect(storage(slopedRun.frames.at(-1)!)).toBeLessThan(storage(flatRun.frames.at(-1)!));
  expect(storage(slopedRun.frames.at(-1)!)).toBeLessThan(storage(slopedRun.frames[1]) / 2);
  expect(built.outlet.path).toEqual(flat.outlet.path);
  expect(built.outlet.path.length).toBeGreaterThan(0);
  for (const [offset, cell] of built.outlet.path.entries()) {
    expect(flat.state.z[cell]).toBeCloseTo(100, 8);
    expect(built.state.z[cell]).toBeCloseTo(100 - 0.3 * (offset + 1), 8);
  }
});
