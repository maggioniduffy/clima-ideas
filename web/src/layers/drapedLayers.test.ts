import { WebMercatorViewport } from "@deck.gl/core";
import { vi } from "vitest";
import { cutCatchment, drapeCatchment, DrapedFloodLayer } from "./drapedLayers";
import type { CatchmentFeature } from "./debrisCatchments";
import { parseRelief } from "./reliefLayer";
import { createReliefSurface, FLAT_RELIEF } from "./reliefSurface";

const square = (x: number, y: number, d: number) => [[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]];
const area = (ring: number[][]) => Math.abs(ring.slice(1).reduce((sum, [x, y], i) => {
  const [x0, y0] = ring[0]!;
  const [px, py] = ring[i]!;
  return sum + (px! - x0!) * (y! - y0!) - (x! - x0!) * (py! - y0!);
}, 0)) / 2;

test("cuts holes and separate polygons while conserving area and caches both cut and sampled geometry", () => {
  const outer = square(-69.01, -38.02, 0.006);
  const hole = square(-69.009, -38.018, 0.003).reverse();
  const island = square(-69.017, -38.02, 0.002);
  const geometry: CatchmentFeature["geometry"] = { type: "MultiPolygon", coordinates: [[outer, hole], [island]] };
  const cut = cutCatchment(geometry);
  expect(cut.faces.length).toBeGreaterThan(2);
  expect(cut).toBe(cutCatchment(geometry));
  const expected = area(outer) - area(hole) + area(island);
  const ringArea = (indices: number[]) => area(indices.map((i) => cut.points[i]!));
  expect(cut.faces.reduce((sum, [shell, ...holes]) => sum + ringArea(shell!) - holes.reduce((a, ring) => a + ringArea(ring), 0), 0))
    .toBeCloseTo(expected, 13);
  const surface = { heightAt: vi.fn(() => 350) };
  const raised = drapeCatchment(geometry, surface);
  const calls = surface.heightAt.mock.calls.length;
  expect(raised.geometries[0].coordinates.flat(2).every((point) => point[2] === 350)).toBe(true);
  const outlines = raised.geometries[1].coordinates;
  for (const [i, original] of [outer, hole, island].entries()) {
    expect(outlines[i]!.length).toBeGreaterThan(original.length);
    for (const [lon, lat] of original) {
      expect(outlines[i]!.some(([x, y]) => Math.abs(x - lon!) < 1e-9 && Math.abs(y - lat!) < 1e-9)).toBe(true);
    }
  }
  expect(drapeCatchment(geometry, surface)).toBe(raised);
  expect(surface.heightAt).toHaveBeenCalledTimes(calls);
});

test("cutting a concave fill preserves gaps and leaves each interior point covered once", () => {
  const outline = [
    [0, 0], [1, 0], [1, 4], [3, 4], [3, 0], [4, 0], [4, 5], [0, 5], [0, 0],
  ].map(([x, y]) => [-69.01 + x! * 0.00042, -38.02 + y! * 0.0008]);
  const { faces, points } = cutCatchment({ type: "Polygon", coordinates: [outline] });
  const contains = (ring: number[][], x: number, y: number) => {
    let inside = false;
    for (let i = 1; i < ring.length; i++) {
      const [ax, ay] = ring[i - 1]!, [bx, by] = ring[i]!;
      if ((ay! > y) !== (by! > y) && x < ax! + (bx! - ax!) * (y - ay!) / (by! - ay!)) inside = !inside;
    }
    return inside;
  };
  const pieces = faces.map((face) => face[0]!.map((i) => points[i]!));
  for (let i = 0; i < 31; i++) for (let j = 0; j < 29; j++) {
    const x = -69.01 + (i + 0.3) * 0.000057, y = -38.02 + (j + 0.7) * 0.000137;
    expect(pieces.filter((ring) => contains(ring, x, y)).length).toBe(Number(contains(outline, x, y)));
  }
});

class TestFloodLayer extends DrapedFloodLayer {
  static layerName = "TestFloodLayer";
  mesh() { return this._createMesh(); }
}

test("raises a gridded flood quad without moving its UVs, and retains the flat bitmap mesh", () => {
  const bounds: [[number, number], [number, number], [number, number], [number, number]] = [
    [-69.01, -38.02], [-69.008, -38.012], [-69, -38.011], [-69.001, -38.019],
  ];
  const viewport = new WebMercatorViewport({ longitude: -69, latitude: -38, zoom: 12, pitch: 45 });
  const layer = new TestFloodLayer({ bounds });
  layer.context = { viewport } as unknown as typeof layer.context;
  const flat = layer.mesh();
  expect(flat.vertexCount).toBe(6);
  expect(Array.from(flat.texCoords)).toEqual([0, 1, 0, 0, 1, 0, 1, 1]);
  const surface = { heightAt: (lon: number, lat: number) => lon * 10 - lat * 80 };
  const raised = layer.clone({ surface }) as TestFloodLayer;
  raised.context = layer.context;
  const mesh = raised.mesh();
  expect(mesh.vertexCount).toBeGreaterThan(6);
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const [lon, lat, z] = mesh.positions.slice(i, i + 3);
    expect(z).toBeCloseTo(surface.heightAt(lon!, lat!));
  }
  expect(Array.from(mesh.positions.slice(0, 2))).toEqual(bounds[0]);
  expect(Array.from(mesh.positions.slice(-3, -1))).toEqual(bounds[2]);
  expect(Array.from(mesh.texCoords.slice(0, 2))).toEqual([0, 1]);
  expect(Array.from(mesh.texCoords.slice(-2))).toEqual([1, 0]);
  expect(raised.props.parameters).toEqual({ depthCompare: "always", depthWriteEnabled: false });
  const restored = raised.clone({ surface: FLAT_RELIEF }) as TestFloodLayer;
  expect(restored.props.bounds).toBe(bounds);
  expect(restored.props.parameters).toEqual(layer.props.parameters);
});

test("a raised outlet projects to its nearest displayed relief dot at multiple camera positions", () => {
  const relief = parseRelief(new Float32Array([-69, -38, 1000, -68.875, -38, 800]).buffer, 0.125);
  const outlet = [-69, -38];
  const dots = Array.from({ length: relief.length }, (_, i) => Array.from(relief.positions.slice(i * 3, i * 3 + 3)));
  const nearest = dots.sort(([x, y], [a, b]) =>
    Math.hypot(x! - outlet[0]!, y! - outlet[1]!) - Math.hypot(a! - outlet[0]!, b! - outlet[1]!))[0]!;
  const height = createReliefSurface(relief).heightAt(outlet[0]!, outlet[1]!);
  for (const bearing of [0, 42, 95]) {
    const vp = new WebMercatorViewport({ longitude: -69.03, latitude: -38.01, width: 900, height: 600, zoom: 12, pitch: 45, bearing });
    expect(vp.project([...outlet, height])).toEqual(vp.project(nearest));
    expect(vp.project([...outlet, 0]).slice(0, 2)).not.toEqual(vp.project(nearest).slice(0, 2));
  }
});
