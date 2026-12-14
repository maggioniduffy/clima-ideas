import { readFileSync } from "node:fs";
import { WebMercatorViewport, type UpdateParameters } from "@deck.gl/core";
import { PathLayer, SolidPolygonLayer } from "@deck.gl/layers";
import { vi } from "vitest";
import {
  catchmentBounds,
  buildDebrisLayers,
  colorDomain,
  criticalDuration,
  debrisColor,
  fmtQ,
  logFraction,
  peakAt,
  peakRange,
  rankCatchments,
  visibleFeatures,
  isRanked,
  type CatchmentCollection,
  type DebrisPeaks,
} from "./debrisCatchments";
import { tokens } from "../theme/tokens";
import { DrapedCatchmentLayer, DrapedOutletLayer } from "./drapedLayers";

const dir = "e2e/fixtures/processed/debris-catchments/";
const geo = JSON.parse(readFileSync(dir + "catchments.geojson", "utf8")) as CatchmentCollection;
const peaks = JSON.parse(readFileSync(dir + "peaks.json", "utf8")) as DebrisPeaks;

test("drawing on relief keeps catchment colors, selected outline, depth and pick handlers", () => {
  const onPick = vi.fn();
  const [originalPolygons, originalOutlets] = buildDebrisLayers({
    data: geo, peaks, cnId: "hsg-c", t: 10, domain: [1, 10], selectedId: 2, theme: "dark", onPick,
  }) as [DrapedCatchmentLayer, DrapedOutletLayer];
  const surface = { heightAt: () => 300 };
  const polygons = originalPolygons.clone({ surface }) as DrapedCatchmentLayer;
  const outlets = originalOutlets.clone({ surface }) as DrapedOutletLayer;
  const data = polygons.props.data as unknown as CatchmentCollection;
  expect(originalPolygons.props.data).toBe(geo);
  expect(originalPolygons.props.stroked).toBe(true);
  expect(polygons.props.stroked).toBe(false);
  expect(polygons.props.extruded).toBe(false);
  expect([polygons.id, outlets.id]).toEqual(["polygons-debris-catchments", "outlets-debris-catchments"]);
  const selected = data.features[2]!;
  expect(selected.geometry.type).toBe("GeometryCollection");
  expect(polygons.props.getFillColor).toBe(originalPolygons.props.getFillColor);
  expect(polygons.props.getLineColor).toBe(originalPolygons.props.getLineColor);
  const width = polygons.props.getLineWidth;
  if (typeof width !== "function") throw new Error("Expected the selected polygon width accessor");
  expect(width(selected as never, {} as never)).toBe(3);
  const position = outlets.props.getPosition;
  if (typeof position !== "function") throw new Error("Expected the outlet position accessor");
  expect(position(geo.features[2]!, {} as never)).toEqual([-68.94, -37.7, 300]);
  expect(polygons.props.parameters?.depthCompare).toBe("always");
  expect(outlets.props.parameters?.depthCompare).toBe("always");
  polygons.props.onClick?.({ object: selected } as never, {} as never);
  outlets.props.onClick?.({ object: geo.features[0] } as never, {} as never);
  expect(onPick.mock.calls).toEqual([[2], [0]]);
});

test("a new relief surface keeps GeoJSON data, sublayer topology and styling accessors", () => {
  const [polygons] = buildDebrisLayers({
    data: geo, peaks, cnId: "hsg-c", t: 10, domain: [1, 10], selectedId: 2, theme: "dark", onPick: vi.fn(),
  }) as [DrapedCatchmentLayer, DrapedOutletLayer];
  const raised = polygons.clone({ surface: { heightAt: () => 100 } }) as DrapedCatchmentLayer;
  const next = raised.clone({ surface: { heightAt: () => 300 } }) as DrapedCatchmentLayer;
  const terrainChange: UpdateParameters<DrapedCatchmentLayer>["changeFlags"] = {
    dataChanged: false, propsChanged: "surface changed", updateTriggersChanged: false, extensionsChanged: false,
    viewportChanged: false, stateChanged: false, propsOrDataChanged: true, somethingChanged: true,
  };
  const initial = { ...terrainChange, dataChanged: "initial data" };
  raised.initializeState();
  raised.updateState({ props: raised.props, oldProps: polygons.props, context: raised.context, changeFlags: initial });
  next.state = raised.state;
  next.updateState({ props: next.props, oldProps: raised.props, context: next.context, changeFlags: terrainChange });

  expect(next.props.data).toBe(raised.props.data);
  expect(next.state.features).toBe(raised.state.features);
  expect(next.props.getFillColor).toBe(raised.props.getFillColor);
  expect(next.props.getLineColor).toBe(raised.props.getLineColor);

  const context = { viewport: new WebMercatorViewport({ longitude: -69, latitude: -38 }), device: { type: "webgl" } };
  for (const LayerType of [SolidPolygonLayer, PathLayer] as const) {
    const find = (layer: DrapedCatchmentLayer) => layer.renderLayers().flat().find(
      (child): child is SolidPolygonLayer | PathLayer => child instanceof LayerType,
    )!;
    const before = find(raised);
    const after = find(next);
    const attributes = { add: vi.fn(), addInstanced: vi.fn(), getAttributes: () => ({}), invalidate: vi.fn(), invalidateAll: vi.fn() };
    for (const child of [before, after]) {
      child.context = context as unknown as typeof child.context;
      Object.assign(child, { internalState: { hasPickingBuffer: true, changeFlags: { ...terrainChange } } });
      vi.spyOn(child, "getAttributeManager").mockReturnValue(attributes as never);
    }
    Object.assign(before, { state: {} });
    before.initializeState();
    before.updateState({ props: before.props, oldProps: before.props, context: before.context, changeFlags: initial } as never);
    const mesh = before instanceof SolidPolygonLayer ? before.state.polygonTesselator : before.state.pathTesselator;
    const positions = mesh.get("positions")!;
    const triangles = before instanceof SolidPolygonLayer ? before.state.polygonTesselator.get("indices")?.slice() : null;
    const [lon, lat, z] = positions;
    expect(z).toBe(100);
    const tessellate = vi.spyOn(mesh, "updateGeometry");
    attributes.invalidate.mockClear();
    attributes.invalidateAll.mockClear();
    Object.assign(after, { state: before.state });
    after.updateState({ props: after.props, oldProps: before.props, context: after.context, changeFlags: terrainChange } as never);
    expect(after.props.data).toBe(before.props.data);
    expect(tessellate).not.toHaveBeenCalled();
    expect(attributes.invalidateAll).not.toHaveBeenCalled();
    expect(attributes.invalidate.mock.calls.map(([name]) => name)).toEqual(["vertexPositions"]);
    expect(mesh.get("positions")).toBe(positions);
    expect(Array.from(positions.slice(0, 3))).toEqual([lon, lat, 300]);
    if (after instanceof SolidPolygonLayer) {
      expect(Array.from(after.state.polygonTesselator.get("indices")!)).toEqual(Array.from(triangles!));
    }
  }
});

test("ranking orders by peak for the chosen T and CN, ties by id", () => {
  const r = rankCatchments(geo.features, peaks, "hsg-c", 10);
  expect(r.map((x) => x.id)).toEqual([0, 2, 3, 1]);
  expect(r.map((x) => x.rank)).toEqual([1, 2, 3, 4]);
  expect(rankCatchments(geo.features, peaks, "hsg-c", 10, 2)).toHaveLength(2);
  expect(rankCatchments(geo.features, peaks, "nope", 10)).toEqual([]);
});

test("range across CN scenarios brackets the central value; critical duration is read per T", () => {
  const range = peakRange(peaks, 0, 25)!;
  expect(range.central).toBe(peakAt(peaks, 0, "hsg-c", 25));
  expect(range.lo).toBe(peakAt(peaks, 0, "hsg-b", 25));
  expect(range.hi).toBe(peakAt(peaks, 0, "hsg-d", 25));
  expect(range.lo).toBeLessThan(range.central);
  expect(criticalDuration(peaks, 0, "hsg-c", 25)).toBeGreaterThan(0);
  expect(peakAt(peaks, 0, "hsg-c", 7)).toBeNull();
});

test("color scale is logarithmic, neutral (token ramp) and handles degenerate input", () => {
  expect(colorDomain([0, -1, 2, 8])).toEqual([2, 8]);
  expect(colorDomain([0])).toBeNull();
  expect(logFraction(4, [1, 16])).toBeCloseTo(0.5);
  expect(logFraction(0, [1, 16])).toBe(0);
  expect(logFraction(5, [3, 3])).toBe(0.5);
  const lo = debrisColor(0, "light");
  const hi = debrisColor(1, "light");
  expect(lo.slice(0, 3)).toEqual([0xec, 0xe8, 0xee]);
  expect(hi.slice(0, 3)).toEqual([0x4b, 0x3b, 0x78]);
  // no red/amber/green anywhere on the ramp: blue channel never below red and green
  for (const theme of ["light", "dark"] as const)
    for (const c of tokens.debrisRamp[theme]) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
      expect(b!).toBeGreaterThanOrEqual(Math.max(r!, g!));
    }
});

test("discharge uses three significant digits with a decimal comma", () => {
  expect(fmtQ(0.0173)).toBe("0,0173");
  expect(fmtQ(12.352)).toBe("12,4");
});

test("planar-flow and overlapping catchments are left out of the ranking but planar ones can be shown on the map", () => {
  expect(geo.features.map((f) => f.properties.id)).toContain(4);
  expect(geo.features.find((f) => f.properties.id === 4)!.properties.planar_flow).toBe(true);
  const ids = rankCatchments(geo.features, peaks, "hsg-c", 10).map((x) => x.id);
  expect(ids).toEqual([0, 2, 3, 1]); // the planar strip 4 has a large peak but is not ranked
  expect(peakAt(peaks, 4, "hsg-c", 10)).toBeGreaterThan(0);
  expect(visibleFeatures(geo.features, false).map((f) => f.properties.id)).toEqual([0, 1, 2, 3]);
  expect(visibleFeatures(geo.features, true)).toHaveLength(5);
  const overlapping = { ...geo.features[1]!, properties: { ...geo.features[1]!.properties, overlaps_id: 0 } };
  expect(isRanked(overlapping.properties)).toBe(false);
  expect(rankCatchments([geo.features[0]!, overlapping], peaks, "hsg-c", 10).map((x) => x.id)).toEqual([0]);
  expect(isRanked({ ...geo.features[0]!.properties, planar_flow: undefined, overlaps_id: undefined })).toBe(true);
});

test("catchmentBounds covers Polygon and MultiPolygon and rejects empty geometry", () => {
  for (const f of geo.features) {
    const b = catchmentBounds(f)!;
    expect(b[0]).toBeLessThanOrEqual(b[2]);
    expect(b[1]).toBeLessThanOrEqual(b[3]);
    expect(b[0]).toBeLessThanOrEqual(f.properties.outlet_lon + 1e-3);
  }
  const multi = { geometry: { type: "MultiPolygon" as const, coordinates: [[[[0, 0], [1, 0], [1, 2], [0, 0]]], [[[5, -3], [6, -3], [6, -2], [5, -3]]]] } };
  expect(catchmentBounds(multi)).toEqual([0, -3, 6, 2]);
  expect(catchmentBounds({ geometry: { type: "Polygon", coordinates: [] } })).toBeNull();
});
