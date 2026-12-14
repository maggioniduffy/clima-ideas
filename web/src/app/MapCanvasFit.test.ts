import { WebMercatorViewport, type MapViewState } from "@deck.gl/core";
import { clampView, toCanvasViewState } from "./mapCamera";
import { fitView, FIT_MAX_ZOOM, FIT_PADDING_PX, isComfortablyInView, resolveFocus } from "./MapCanvasFit";

const size = { width: 800, height: 600 };
const view: MapViewState = { longitude: -69.5, latitude: -38.5, zoom: 6, pitch: 40, bearing: 0 };

test("raised focus centers the target and fits the four raised corners inside padded insets", () => {
  const insets = { right: 240, bottom: 100, top: 60 };
  const bounds: [number, number, number, number] = [-69.51, -38.51, -69.49, -38.49];
  const height = 4200;
  const pitched = { ...view, bearing: 35 };
  const fitted = resolveFocus(pitched, { bounds }, size, insets, height)!;
  const vp = new WebMercatorViewport({ ...toCanvasViewState(fitted, insets), ...size });
  const [x, y] = vp.project([-69.5, -38.5, height]);
  expect(x).toBeCloseTo((size.width - insets.right) / 2, 0);
  expect(y).toBeCloseTo((size.height - insets.bottom + insets.top) / 2, 0);
  for (const lon of [bounds[0], bounds[2]]) for (const lat of [bounds[1], bounds[3]]) {
    const [px, py] = vp.project([lon!, lat!, height]);
    expect(px).toBeGreaterThanOrEqual(FIT_PADDING_PX);
    expect(px).toBeLessThanOrEqual(size.width - insets.right - FIT_PADDING_PX);
    expect(py).toBeGreaterThanOrEqual(insets.top + FIT_PADDING_PX);
    expect(py).toBeLessThanOrEqual(size.height - insets.bottom - FIT_PADDING_PX);
  }
  expect(isComfortablyInView(fitted, bounds, size, fitted.zoom, insets, height)).toBe(true);
  expect(resolveFocus(fitted, { bounds, ifNeeded: true }, size, insets, height)).toBeNull();
  expect(fitView(pitched, bounds, size, { insets, height: 0 })).toEqual(fitView(pitched, bounds, size, { insets }));
});

test("fitView centres the box, keeps pitch and bearing", () => {
  const v = fitView(view, [-70, -39, -69, -38], size)!;
  expect(v.longitude).toBeCloseTo(-69.5, 3);
  expect(v.latitude).toBeCloseTo(-38.5, 1);
  expect(v.pitch).toBe(40);
  expect(v.zoom).toBeGreaterThan(5);
});

test("fitView with insets frames bounds inside the free area", () => {
  const insets = { right: 240, bottom: 120, top: 68 };
  const bounds: [number, number, number, number] = [-70, -39, -69, -38];
  const fitted = fitView(view, bounds, size, { insets })!;
  const vp = new WebMercatorViewport({ ...toCanvasViewState(fitted, insets), width: size.width, height: size.height });
  const [x0, y0] = vp.project([bounds[0], bounds[3]]);
  const [x1, y1] = vp.project([bounds[2], bounds[1]]);
  expect(x0).toBeGreaterThanOrEqual(48);
  expect(y0).toBeGreaterThanOrEqual(insets.top + 48);
  expect(x1).toBeLessThanOrEqual(size.width - insets.right - 48);
  expect(y1).toBeLessThanOrEqual(size.height - insets.bottom - 48);
});

test("fitView caps the zoom for tiny boxes and rejects empty sizes or bad bounds", () => {
  expect(fitView(view, [-69.5, -38.5, -69.4999, -38.4999], size)!.zoom).toBe(FIT_MAX_ZOOM);
  expect(fitView(view, [-70, -39, -69, -38], { width: 0, height: 0 })).toBeNull();
  expect(fitView(view, [NaN, 0, 1, 1], size)).toBeNull();
});

test("rotated focus keeps all four corners inside the padded canvas viewport", () => {
  const size = { width: 1440, height: 900 };
  const insets = { right: 472, top: 68, bottom: 88 };
  const bounds: [number, number, number, number] = [-70.4, -39, -69, -38];
  const fitted = fitView({ ...view, bearing: 45 }, bounds, size, { insets })!;
  expect(fitted.pitch).toBe(40);
  expect(fitted.bearing).toBe(45);
  const vp = new WebMercatorViewport({ ...toCanvasViewState(fitted, insets), ...size });
  const [west, south, east, north] = bounds;
  for (const corner of [[west, south], [west, north], [east, south], [east, north]]) {
    const [x, y] = vp.project(corner);
    expect(x).toBeGreaterThanOrEqual(FIT_PADDING_PX);
    expect(x).toBeLessThanOrEqual(size.width - insets.right - FIT_PADDING_PX);
    expect(y).toBeGreaterThanOrEqual(insets.top + FIT_PADDING_PX);
    expect(y).toBeLessThanOrEqual(size.height - insets.bottom - FIT_PADDING_PX);
  }
  expect(isComfortablyInView(fitted, bounds, size, fitted.zoom, insets)).toBe(true);
});

test("final clamped focus stays framed at the southwest coverage corner", () => {
  const size = { width: 1440, height: 900 };
  const insets = { right: 472, top: 68, bottom: 88 };
  const bounds: [number, number, number, number] = [-74, -43, -73, -42];
  const target = resolveFocus(view, { bounds }, size, insets)!;
  const final = clampView(target, size, insets);
  const vp = new WebMercatorViewport({ ...toCanvasViewState(final, insets), ...size });
  for (const corner of [[-74, -43], [-74, -42], [-73, -43], [-73, -42]]) {
    const [x, y] = vp.project(corner);
    expect(x).toBeGreaterThanOrEqual(FIT_PADDING_PX - 1);
    expect(x).toBeLessThanOrEqual(size.width - insets.right - FIT_PADDING_PX + 1);
    expect(y).toBeGreaterThanOrEqual(insets.top + FIT_PADDING_PX - 1);
    expect(y).toBeLessThanOrEqual(size.height - insets.bottom - FIT_PADDING_PX + 1);
  }
});

test("ifNeeded reframes a rotated box when a corner on the other diagonal clips", () => {
  const size = { width: 1440, height: 900 };
  const insets = { right: 472, top: 68, bottom: 88 };
  const bounds: [number, number, number, number] = [-70.4, -39, -69, -38];
  const diagonalVisible = { ...view, longitude: -69, latitude: -39, zoom: 7.35, bearing: 45 };
  expect(isComfortablyInView(diagonalVisible, bounds, size, 7.35, insets)).toBe(false);
  expect(resolveFocus(diagonalVisible, { bounds, ifNeeded: true }, size, insets)).not.toBeNull();
});

test("a tiny viewport does not break padding", () => {
  expect(fitView(view, [-70, -39, -69, -38], { width: 60, height: 60 })).not.toBeNull();
});

test("ifNeeded: moves when the box is far outside or much smaller than the view, stays when comfortably in view", () => {
  const box: [number, number, number, number] = [-69.52, -38.52, -69.48, -38.48];
  expect(resolveFocus(view, { bounds: box }, size)).not.toBeNull(); // list selection always moves
  expect(resolveFocus(view, { bounds: box, ifNeeded: true }, size)).not.toBeNull(); // regional zoom: too small
  const fitted = fitView(view, box, size)!;
  expect(resolveFocus(fitted, { bounds: box, ifNeeded: true }, size)).toBeNull(); // already framed
  expect(resolveFocus({ ...fitted, zoom: fitted.zoom - 1 }, { bounds: box, ifNeeded: true }, size)).toBeNull(); // nearby
  expect(resolveFocus({ ...fitted, longitude: fitted.longitude + 5 }, { bounds: box, ifNeeded: true }, size)).not.toBeNull();
});
