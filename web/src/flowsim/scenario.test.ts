import { buildScenario, readSideFile, simulate, validateScenario } from "@maggioniduffy/flowsim";
import { expect, test } from "vitest";
import { createFloodScenario, exportFloodResult, type FloodIndex, type FloodStorms } from "./scenario";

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

test("builds and runs a CPU solution over a synthetic EPSG:4326 GeoTIFF", async () => {
  // GDAL Float32, 8×8 cells at 100 m elevation, EPSG:4326 and bounds [-68.104,-39.004,-68.096,-38.996].
  const base64 = "SUkqAAgAAAAQAAABAwABAAAACAAAAAEBAwABAAAACAAAAAIBAwABAAAAIAAAAAMBAwABAAAAAQAAAAYBAwABAAAAAQAAABEBBAABAAAAbgEAABUBAwABAAAAAQAAABYBAwABAAAACAAAABcBBAABAAAAAAEAABwBAwABAAAAAQAAAFMBAwABAAAAAwAAAA6DDAADAAAAzgAAAIKEDAAGAAAA5gAAAK+HAwAgAAAAFgEAALCHDAACAAAAVgEAALGHAgAIAAAAZgEAAAAAAAAAoPHSTWJQPwCg8dJNYlA/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAtsp3vpwZRwHNoke18f0PAAAAAAAAAAAABAAEAAAAHAAAEAAABAAIAAQQAAAEAAQAACAAAAQDmEAEIsYcHAAAABggAAAEAjiMJCLCHAQABAAsIsIcBAAAAiG10lh2kckAAAABAplRYQVdHUyA4NHwAAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQgAAyEIAAMhCAADIQg==";
  const fixture = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer;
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
