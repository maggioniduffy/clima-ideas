import { buildScenario, type BuiltScenario } from "@maggioniduffy/flowsim";
import proj4 from "proj4";
import { afterEach, expect, test, vi } from "vitest";
import { buildFloodScenario } from "./scenario";

vi.mock("@maggioniduffy/flowsim", async (importOriginal) => ({
  ...await importOriginal<typeof import("@maggioniduffy/flowsim")>(),
  buildScenario: vi.fn<typeof buildScenario>(),
}));

afterEach(() => vi.resetAllMocks());

const grid = { nx: 9, ny: 9, dx: 30, dy: 30 };
const origin = { easting: 580000, northing: 5680000 };
const crs = { epsg: 32719, zone: 19, south: true };
const projection = proj4("WGS84", "+proj=utm +zone=19 +south +datum=WGS84 +units=m");
const edges = [
  { edge: "left", col: 0, row: 4, dc: -1, dr: 0 },
  { edge: "right", col: 8, row: 4, dc: 1, dr: 0 },
  { edge: "bottom", col: 4, row: 0, dc: 0, dr: -1 },
  { edge: "top", col: 4, row: 8, dc: 0, dr: 1 },
] as const;
const beds = [[], [1234.075], [1234.075, 1233.775], [1234.075, 1233.775, 1233.475]];
const cases = edges.flatMap((edge) => beds.flatMap((expected, length) =>
  [false, true].map((moved) => ({ ...edge, expected, length, moved })),
));

test.each(cases)("changes only drain beds ($edge, length $length, moved=$moved)", async ({
  edge, col, row, dc, dr, expected, length, moved,
}) => {
  const outletCol = col - length * dc;
  const outletRow = row - length * dr;
  const stride = dr * grid.nx + dc;
  const index = outletRow * grid.nx + outletCol;
  const path = Array.from({ length }, (_, step) => index + (step + 1) * stride);
  const bed = 1234.375;
  const wall = 1334.375;
  const z = new Float64Array(grid.nx * grid.ny).fill(wall);
  const active = new Uint8Array(z.length);
  z[index - stride] = 1220;
  active[index - stride] = 1;
  active[index] = 1;
  z[index] = bed;
  for (const cell of path) z[cell] = bed;
  const factors = Float64Array.from(active);
  const built = {
    outlet: { index, path, edge, auto: false },
    state: { z: z.slice() },
    terrain: { grid, origin, crs, active: active.slice(), z: z.slice(), wallElevation: wall },
    options: { rain: { factors: factors.slice() } },
  } as BuiltScenario;
  const east = origin.easting + (outletCol + 0.5) * grid.dx;
  const north = origin.northing + (outletRow + 0.5) * grid.dy;
  const [lon, lat] = projection.inverse([east + dc * (moved ? 20 : 0), north + dr * (moved ? 20 : 0)]);
  const outlet = { lon, lat };
  const scenario = {
    terrain: { outlet }, output: { points: [{ id: "outlet", ...outlet }] },
  } as BuiltScenario["scenario"];
  const build = vi.mocked(buildScenario).mockResolvedValue(built);
  if (moved) build.mockRejectedValueOnce(new RangeError("Outlet must lie inside the catchment"));

  const result = await buildFloodScenario(scenario, async () => new ArrayBuffer(0));

  expect(build).toHaveBeenCalledTimes(moved ? 3 : 1);
  expect(result.outletAdjustment?.distance_m).toEqual(moved ? expect.closeTo(20) : undefined);
  expect(result.outletDrainSlope).toBe(length ? 0.01 : undefined);
  expect(result.built.outlet).toEqual({ index, path, edge, auto: false });
  expect(result.built.terrain.active).toEqual(active);
  expect(result.built.terrain.wallElevation).toBe(wall);
  expect(result.built.options.rain?.factors).toEqual(factors);
  const expectedGrid = z.slice();
  path.forEach((cell, step) => { expectedGrid[cell] = expected[step]; });
  for (const [cell, elevation] of expectedGrid.entries()) {
    expect(result.built.state.z[cell]).toBeCloseTo(elevation, 10);
    expect(result.built.terrain.z[cell]).toBeCloseTo(elevation, 10);
  }
  // The GPU subtracts the minimum elevation before packing the bed into Float32.
  for (const [step, cell] of path.entries()) {
    const upstream = step === 0 ? index : path[step - 1];
    expect(Math.fround(result.built.state.z[cell] - 1220))
      .toBeLessThan(Math.fround(result.built.state.z[upstream] - 1220));
  }
});
