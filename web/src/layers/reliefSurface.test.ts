import { parseRelief } from "./reliefLayer";
import { createReliefSurface, FLAT_RELIEF } from "./reliefSurface";

const relief = (values: number[]) => parseRelief(new Float32Array(values).buffer, 0.125);

test("samples the drawn z exactly and bilinearly, independently of dot order", () => {
  const base = relief([-69, -38, 30, -69.125, -38.125, 11, -69, -38.125, 14, -69.125, -38, 22]);
  const surface = createReliefSurface(base);
  const dots = Array.from({ length: base.length }, (_, i) => Array.from(base.positions.slice(i * 3, i * 3 + 3)));
  for (const [lon, lat, z] of dots) expect(surface.heightAt(lon!, lat!)).toBe(z);
  expect(surface.heightAt(-69.0625, -38.0625)).toBe(dots.reduce((sum, dot) => sum + dot[2]!, 0) / 4);
});

test("prefers actual tile dots, falls through a missing sample or outside coverage, and uses zero without data", () => {
  const base = relief([-69, -38, 30, -69.125, -38.125, 11, -69, -38.125, 14, -69.125, -38, 22]);
  const tile = relief([-69, -38, 201, -69.125, -38.125, 140, -69, -38.125, 120]);
  const empty = relief([]);
  const surface = createReliefSurface(base, [empty, tile]);
  expect(surface.heightAt(-69, -38)).toBe(tile.positions[2]);
  expect(surface.heightAt(-69.125, -38)).toBe(base.positions[11]);
  expect(surface.heightAt(-69, -38.125)).toBe(tile.positions[8]);
  expect(surface.heightAt(-71, -38)).toBe(0);
  expect(surface.heightAt(NaN, -38)).toBe(0);
  expect(createReliefSurface(empty)).toBe(FLAT_RELIEF);
  expect(FLAT_RELIEF.heightAt(-69, -38)).toBe(0);
});

test("interpolates across adjacent displayed pieces and reuses the same local surface when distant pieces change", () => {
  const west = relief([-69.125, -38, 100, -69.125, -38.125, 200]);
  const east = relief([-69, -38, 200, -69, -38.125, 400]);
  const distant = relief([-68, -38, 1000]);
  const sample = createReliefSurface(null, [west, east]);
  const changed = createReliefSurface(null, [west, east, distant]);
  expect(sample.heightAt(-69.0625, -38.0625)).toBe(
    (west.positions[2]! + west.positions[5]! + east.positions[2]! + east.positions[5]!) / 4,
  );
  const bounds: [number, number, number, number] = [-69.14, -38.11, -69.02, -38.05];
  expect(changed.forBounds?.(bounds)).toBe(sample.forBounds?.(bounds));
  expect(changed.forBounds?.(bounds)?.heightAt(-69.0625, -38.0625)).toBe(sample.heightAt(-69.0625, -38.0625));
});
