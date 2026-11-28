import { WebMercatorViewport, type MapViewState } from "@deck.gl/core";
import { clampView, coverZoom, COVER_BOX, fitZoom, fromCanvasViewState, MAX_ZOOM, minZoom, toCanvasViewState } from "./mapCamera";

const view: MapViewState = { longitude: -69.5, latitude: -38.5, zoom: 6, pitch: 0, bearing: 0 };

/** Box edges projected in a card of `size` must all lie outside (or on) the card. */
function boxCoversCard(v: MapViewState, size: { width: number; height: number }) {
  const vp = new WebMercatorViewport({ ...v, pitch: 0, bearing: 0, ...size });
  const [w, s, e, n] = COVER_BOX;
  const [x0, y1] = vp.project([w, s]);
  const [x1, y0] = vp.project([e, n]);
  const tol = 0.5;
  return x0! <= tol && y0! <= tol && x1! >= size.width - tol && y1! >= size.height - tol;
}

test("coverZoom: the box covers the card on both axes and grows with the card", () => {
  const small = coverZoom({ width: 400, height: 300 });
  const big = coverZoom({ width: 1200, height: 800 });
  expect(big).toBeGreaterThan(small);
  const v = { ...view, zoom: small, longitude: -70, latitude: -38.5 };
  expect(boxCoversCard(v, { width: 400, height: 300 })).toBe(true);
  // a bit lower no longer covers
  expect(boxCoversCard({ ...v, zoom: small - 0.05 }, { width: 400, height: 300 })).toBe(false);
});

test("minimum zoom lets the whole box fit in the free area with a small zoom margin", () => {
  const size = { width: 800, height: 600 };
  const free = { width: 800 - 240, height: 600 - 120 };
  expect(free.width).toBe(size.width - 240);
  expect(free.height).toBe(size.height - 120);
  expect(fitZoom(size, { right: 240, bottom: 120 }) - minZoom(size, { right: 240, bottom: 120 })).toBeCloseTo(0.4, 8);
});

test("at minimum zoom the whole covered box stays in the free area", () => {
  const size = { width: 800, height: 600 };
  const insets = { right: 240, bottom: 120 };
  const out = clampView({ ...view, zoom: -10, longitude: -80, latitude: -30 }, size, insets);
  const vp = new WebMercatorViewport({ ...toCanvasViewState(out, insets), width: size.width, height: size.height });
  const [w, s, e, n] = COVER_BOX;
  const [x0, y1] = vp.project([w, s]);
  const [x1, y0] = vp.project([e, n]);
  expect(x0).toBeGreaterThanOrEqual(-0.5);
  expect(y0).toBeGreaterThanOrEqual(-0.5);
  expect(x1).toBeLessThanOrEqual(size.width - insets.right + 0.5);
  expect(y1).toBeLessThanOrEqual(size.height - insets.bottom + 0.5);
});

test("zoomed in with insets, the east edge can reach the center of the free area", () => {
  const size = { width: 800, height: 600 };
  const insets = { right: 240, bottom: 120 };
  const edge = clampView({ ...view, zoom: 7, longitude: 80, latitude: -90 }, size, insets);
  expect(edge.longitude).toBeCloseTo(-66, 8);
  expect(edge.latitude).toBeCloseTo(-43, 8);
  const vp = new WebMercatorViewport({ ...toCanvasViewState(edge, insets), ...size });
  const [x, y] = vp.project([-66, -43]);
  expect(x).toBeCloseTo((size.width - insets.right) / 2, 6);
  expect(y).toBeCloseTo((size.height - insets.bottom) / 2, 6);
});

test("canvas view places the free-area camera center at the free-area screen center", () => {
  const size = { width: 800, height: 600 };
  const insets = { right: 240, top: 68, bottom: 120 };
  const camera = { ...view, longitude: -69.5, latitude: -38.5, zoom: 7, bearing: 0 };
  const canvasView = toCanvasViewState(camera, insets);
  const vp = new WebMercatorViewport({ ...canvasView, ...size });
  const [x, y] = vp.project([camera.longitude, camera.latitude]);
  expect(Math.abs(x - (size.width - insets.right) / 2)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(y - (insets.top + (size.height - insets.top - insets.bottom) / 2))).toBeLessThanOrEqual(0.5);
  expect((canvasView as MapViewState & { padding?: { top?: number; bottom?: number; left?: number; right?: number } }).padding)
    .toEqual({ top: insets.top, bottom: insets.bottom });
});

test("canvas view centers the free-area camera at bearing 30 and round-trips", () => {
  const size = { width: 800, height: 600 };
  const insets = { right: 240, top: 68, bottom: 120 };
  const camera = { ...view, longitude: -69.5, latitude: -38.5, zoom: 7, bearing: 30 };
  const canvasView = toCanvasViewState(camera, insets);
  const vp = new WebMercatorViewport({ ...canvasView, ...size });
  const [x, y] = vp.project([camera.longitude, camera.latitude]);
  expect(Math.abs(x - (size.width - insets.right) / 2)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(y - (insets.top + (size.height - insets.top - insets.bottom) / 2))).toBeLessThanOrEqual(0.5);
  const roundTrip = fromCanvasViewState(canvasView, insets);
  expect(roundTrip.longitude).toBeCloseTo(camera.longitude, 8);
  expect(roundTrip.latitude).toBeCloseTo(camera.latitude, 8);
  expect(roundTrip.zoom).toBe(camera.zoom);
  expect(roundTrip.pitch).toBe(camera.pitch);
  expect(roundTrip.bearing).toBe(camera.bearing);
  expect(roundTrip).not.toHaveProperty("padding");
});

test("clampView lowers to the box-fit zoom with margin and caps zoom at 12", () => {
  const size = { width: 800, height: 600 };
  expect(clampView({ ...view, zoom: 1 }, size).zoom).toBeCloseTo(minZoom(size), 6);
  expect(clampView({ ...view, zoom: 16 }, size).zoom).toBe(MAX_ZOOM);
  expect(MAX_ZOOM).toBe(12);
});

test.each([0, 30])("the floor is reachable at pitch 40 and bearing %i", (bearing) => {
  const size = { width: 1280, height: 720 };
  const insets = { right: 472, top: 68, bottom: 88 };
  const floor = minZoom(size, insets);
  const out = clampView({ ...view, zoom: floor, pitch: 40, bearing }, size, insets);
  expect(out.zoom).toBeCloseTo(floor, 8);
  expect(out.pitch).toBe(40);
  expect(out.bearing).toBe(bearing);
});

test("tilted panning stays continuous as the zoom crosses the fit level", () => {
  const size = { width: 1280, height: 720 };
  const insets = { right: 472, top: 68, bottom: 88 };
  const fit = fitZoom(size, insets);
  const edge = { ...view, longitude: -66, latitude: -34, pitch: 40, bearing: 30 };
  const step = 0.0001;
  const before = clampView({ ...edge, zoom: fit - step }, size, insets);
  const after = clampView({ ...edge, zoom: fit + step }, size, insets);
  expect(before.zoom).toBeCloseTo(fit - step, 8);
  expect(after.zoom).toBeCloseTo(fit + step, 8);
  expect(Math.abs(before.longitude - after.longitude)).toBeLessThan(0.01);
  expect(Math.abs(before.latitude - after.latitude)).toBeLessThan(0.01);
});

test("an off-center wheel anchor on a phone cannot clip the coverage at the tilted floor", () => {
  const size = { width: 390, height: 506 };
  const insets = { right: 64, top: 68 };
  const requested = { ...view, zoom: 4.34, longitude: -66.1765, latitude: -39.2728, pitch: 40 };
  const out = clampView(requested, size, insets);
  expect(out.zoom).toBeCloseTo(requested.zoom, 6);
  const vp = new WebMercatorViewport({ ...toCanvasViewState(out, insets), ...size });
  const [west, south, east, north] = COVER_BOX;
  for (const corner of [[west, south], [west, north], [east, south], [east, north]]) {
    const [x, y] = vp.project(corner);
    expect(x).toBeGreaterThanOrEqual(-0.001);
    expect(x).toBeLessThanOrEqual(size.width - insets.right + 0.001);
    expect(y).toBeGreaterThanOrEqual(insets.top - 0.001);
    expect(y).toBeLessThanOrEqual(size.height + 0.001);
  }
});

test("a tilted phone constrains panning when the whole region fits at only one center", () => {
  const size = { width: 390, height: 844 };
  const insets = { top: 64 };
  const zoom = fitZoom(size, insets);
  const out = clampView({ ...view, zoom, pitch: 40, longitude: -90 }, size, insets);
  const vp = new WebMercatorViewport({ ...toCanvasViewState(out, insets), ...size });
  const [west, south, east, north] = COVER_BOX;
  for (const corner of [[west, south], [west, north], [east, south], [east, north]]) {
    const [x, y] = vp.project(corner);
    expect(x).toBeGreaterThanOrEqual(-0.001);
    expect(x).toBeLessThanOrEqual(size.width + 0.001);
    expect(y).toBeGreaterThanOrEqual(insets.top - 0.001);
    expect(y).toBeLessThanOrEqual(size.height + 0.001);
  }
});

test("clampView leaves a valid view alone and keeps pitch and bearing", () => {
  const size = { width: 800, height: 600 };
  const v = { ...view, zoom: 8, pitch: 40, bearing: 15 };
  const out = clampView(v, size);
  expect(out).toEqual(v);
});

test("clampView passes the view through while the card has no size or the view is not finite", () => {
  expect(clampView(view, { width: 0, height: 0 })).toBe(view);
  const bad = { ...view, zoom: NaN };
  expect(clampView(bad, { width: 800, height: 600 })).toBe(bad);
});

test("clampView preserves transition props", () => {
  const out = clampView({ ...view, zoom: 1, transitionDuration: 800 } as MapViewState, { width: 800, height: 600 });
  expect((out as { transitionDuration?: number }).transitionDuration).toBe(800);
});

test.each([0, 40, 60])("at close zoom the camera can center on the coverage edge at pitch %i", (pitch) => {
  const size = { width: 800, height: 600 };
  const insets = { right: 240, top: 68, bottom: 120 };
  const out = clampView({ ...view, pitch, bearing: 30, zoom: 12, longitude: -74, latitude: -43 }, size, insets);
  expect(out.longitude).toBeCloseTo(-74, 8);
  expect(out.latitude).toBeCloseTo(-43, 8);
  expect(out.pitch).toBe(pitch);
  expect(out.zoom).toBe(12);
});
