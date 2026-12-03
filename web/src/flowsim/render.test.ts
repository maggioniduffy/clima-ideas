import { expect, test } from "vitest";
import { floodBounds, floodPixels, type FloodGrid } from "./render";

const grid = (nx: number, ny: number, epsg: number, easting: number, northing: number): FloodGrid => ({
  nx, ny, dx: 30, dy: 30, crs: { epsg, zone: epsg - 32700, south: true }, origin: { easting, northing },
});

test("maxH uses north-up pixels and includes a depth of exactly 0.05 m", () => {
  const { data } = floodPixels(new Float32Array([0.05, 0.0499, NaN, 0, 0, 2]), grid(3, 2, 32719, 500000, 5670000), "light");
  const alpha = (col: number, row: number) => data[(row * 3 + col) * 4 + 3];
  expect(alpha(2, 0)).toBeGreaterThan(0);
  expect(alpha(0, 1)).toBeGreaterThan(0);
  expect([alpha(0, 0), alpha(1, 0), alpha(1, 1), alpha(2, 1)]).toEqual([0, 0, 0, 0]);
});

// Independent WGS84 coordinates from PROJ cs2cs at E = E0 + (col + 0.5) × 30 and N = N0 + (row + 0.5) × 30.
const oracles = [
  [grid(70, 100, 32719, 500000, 5671000), 35, 47, -68.987684020289, -39.097306926953],
  [grid(120, 80, 32719, 483500, 5679000), 49, 39, -69.173466388513, -39.027251220268],
  [grid(110, 100, 32720, 453400, 5689000), 33, 54, -63.526046767901, -38.932025899546],
  [grid(65, 70, 32720, 449500, 5700000), 16, 16, -63.576206106874, -38.842936341847],
] as const;

test("the centre of each oracle's wet cell lies inside its pixel on deck.gl's bilinear quad", async () => {
  let largestError = 0;
  for (const [g, col, row, lon, lat] of oracles) {
    const quad = await floodBounds(g);
    const interpolate = (x: number, y: number, axis: 0 | 1) =>
      (quad[0][axis] * (1 - y) + quad[1][axis] * y) * (1 - x) +
      (quad[3][axis] * (1 - y) + quad[2][axis] * y) * x;
    const u = (col + 0.5) / g.nx;
    const v = (row + 0.5) / g.ny;
    const lonMetres = 111320 * Math.cos(lat * Math.PI / 180);
    const eastError = (interpolate(u, v, 0) - lon) * lonMetres;
    const northError = (interpolate(u, v, 1) - lat) * 111320;
    const error = Math.hypot(eastError, northError);
    const depths = new Float32Array(g.nx * g.ny);
    depths[row * g.nx + col] = 1;
    const { data } = floodPixels(depths, g, "dark");
    expect(data[((g.ny - row - 1) * g.nx + col) * 4 + 3]).toBeGreaterThan(0);
    const pixel = [[col, row], [col, row + 1], [col + 1, row + 1], [col + 1, row]]
      .map(([x, y]) => [interpolate(x / g.nx, y / g.ny, 0), interpolate(x / g.nx, y / g.ny, 1)]);
    const signs = pixel.map(([a, b], i) => {
      const [c, d] = pixel[(i + 1) % pixel.length];
      return (c - a) * (lat - b) - (d - b) * (lon - a);
    });
    expect(signs.every((s) => s < 0)).toBe(true);
    expect(error).toBeLessThan(Math.min(g.dx, g.dy) / 2);
    largestError = Math.max(largestError, error);
  }
  console.info(`Largest quad placement error: ${largestError.toFixed(3)} m`);
});
