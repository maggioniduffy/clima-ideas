import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { COVER_BOX } from "../app/mapCamera";
import { buildRiverMask, parseRivers, riverMaskDistance } from "./rivers";
import { parseRelief, RELIEF_STEP } from "./reliefLayer";

const river = {
  type: "Feature",
  properties: { name: "Limay", width: 3 },
  geometry: { type: "LineString", coordinates: [[-70, -39], [-69.96, -38.984]] },
};
const collection = (features: unknown[]) => ({ type: "FeatureCollection", features });

test("parses the river paths and rejects malformed input", () => {
  expect(parseRivers(collection([river]))).toEqual([{ name: "Limay", width: 3, path: river.geometry.coordinates }]);
  for (const malformed of [
    null,
    { features: [river] },
    collection([null]),
    collection([{ ...river, properties: { width: 4 } }]),
    collection([{ ...river, geometry: { ...river.geometry, coordinates: [[-70, -39]] } }]),
    collection([{ ...river, geometry: { ...river.geometry, coordinates: [[-70, -39], [NaN, -38]] } }]),
    collection([{ ...river, geometry: { ...river.geometry, coordinates: [[-70, -39], [-75, -38]] } }]),
  ]) expect(parseRivers(malformed)).toBeNull();
});

const names = ["Limay", "Neuquén", "Agrio", "Collón Curá", "Aluminé", "Colorado", "Barrancas", "Grande", "Negro"];

function shippedRivers() {
  const bytes = readFileSync("public/geo/rivers.geojson");
  expect(bytes.length).toBeLessThan(400_000);
  return parseRivers(JSON.parse(bytes.toString()))!;
}

test("ships finite clipped paths and all named main rivers", () => {
  const rivers = shippedRivers();
  expect(rivers.map((r) => r.name)).toEqual(expect.arrayContaining(names));
  const [west, south, east, north] = COVER_BOX;
  for (const { path } of rivers) {
    expect(path.length).toBeGreaterThanOrEqual(2);
    expect(path.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y) &&
      x >= west && x <= east && y >= south && y <= north)).toBe(true);
  }
});

test("matches a brute-force point-to-segment distance oracle on relief points", () => {
  const steps = [-3, -2, -1, 0, 1, 2, 3, 4, 5, 6];
  const relief = parseRelief(new Float32Array(steps.flatMap((x) => steps.flatMap((y) =>
    [-70 + x * RELIEF_STEP, -39 + y * RELIEF_STEP, 100],
  ))).buffer);
  const [path] = parseRivers(collection([river]))!;
  const mask = buildRiverMask(relief, [path!]);
  const [[ax, ay], [bx, by]] = river.geometry.coordinates as [[number, number], [number, number]];
  const dx = bx - ax;
  const dy = by - ay;
  const distances = Array.from({ length: relief.length }, (_, i) => {
    const x = relief.positions[i * 3]!;
    const y = relief.positions[i * 3 + 1]!;
    const fraction = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - (ax + fraction * dx), y - (ay + fraction * dy));
  });
  expect(Array.from(mask)).toEqual(distances.map((distance) => Number(distance <= riverMaskDistance(RELIEF_STEP, 3))));
  expect(mask).toContain(1);
  expect(distances.some((distance, i) => distance >= 2 * RELIEF_STEP && !mask[i])).toBe(true);
});

test("builds a full-grid mask in under 300 ms", () => {
  const rivers = shippedRivers();
  const [west, south, east, north] = COVER_BOX;
  const nx = Math.floor((east - west) / RELIEF_STEP) + 1;
  const ny = Math.floor((north - south) / RELIEF_STEP) + 1;
  const positions = new Float32Array(nx * ny * 3);
  for (let i = 0; i < nx * ny; i++) {
    positions[i * 3] = west + (i % nx) * RELIEF_STEP;
    positions[i * 3 + 1] = south + Math.floor(i / nx) * RELIEF_STEP;
  }
  const start = performance.now();
  const mask = buildRiverMask({ positions, length: nx * ny, step: RELIEF_STEP }, rivers);
  const elapsed = performance.now() - start;
  console.info(`River mask for ${mask.length} relief points: ${elapsed.toFixed(1)} ms`);
  expect(mask).toContain(1);
  expect(elapsed).toBeLessThan(300);
});
