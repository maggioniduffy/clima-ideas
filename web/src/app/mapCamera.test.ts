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

test("an inset makes the east edge reachable at the free-area edge and centers there", () => {
  const size = { width: 800, height: 600 };
  const insets = { right: 240, bottom: 120 };
  const edge = clampView({ ...view, zoom: 7, longitude: 80, latitude: -90 }, size, insets);
  const vp = new WebMercatorViewport({ ...toCanvasViewState(edge, insets), width: size.width, height: size.height });
  expect(vp.project([-66, -38.5])[0]).toBeCloseTo(size.width - insets.right, 0);
  expect(vp.project([edge.longitude, edge.latitude])[0]).toBeCloseTo((size.width - insets.right) / 2, 0);
  expect(vp.project([edge.longitude, edge.latitude])[1]).toBeCloseTo((size.height - insets.bottom) / 2, 0);
  expect(vp.project([-70, -43])[1]).toBeCloseTo(size.height - insets.bottom, 0);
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

test("clampView keeps the box outside the free area at zooms where the view is smaller", () => {
  const sizes = [
    { width: 800, height: 600 },
    { width: 390, height: 400 },
    { width: 1400, height: 500 },
  ];
  for (const size of sizes)
    for (const zoom of [7, 9, 12])
      for (const [longitude, latitude] of [[-80, -30], [-60, -50], [-74, -43], [-66, -34], [-70, -38.5]] as const) {
        const out = clampView({ ...view, zoom, longitude, latitude }, size);
        expect(boxCoversCard(out, size)).toBe(true);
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

/** Every corner of the card, unprojected on the ground, must lie inside the covered box. */
function cardInsideBox(v: MapViewState, size: { width: number; height: number }) {
  const vp = new WebMercatorViewport({ ...v, ...size });
  const [w, s, e, n] = COVER_BOX;
  const tol = 1e-6;
  return ([[0, 0], [size.width, 0], [0, size.height], [size.width, size.height]] as const).every(([x, y]) => {
    const [lon, lat] = vp.unproject([x, y]);
    return lon >= w - tol && lon <= e + tol && lat >= s - tol && lat <= n + tol;
  });
}

test("tilted clamps contain the full free-area footprint on the full canvas", () => {
  const size = { width: 800, height: 600 };
  const insets = { right: 240, top: 68, bottom: 120 };
  const out = clampView({ ...view, pitch: 40, bearing: 30, zoom: 7, longitude: -70, latitude: -38.5 }, size, insets);
  const vp = new WebMercatorViewport({ ...toCanvasViewState(out, insets), ...size });
  const corners: [number, number][] = [
    [0, insets.top],
    [size.width - insets.right, insets.top],
    [0, size.height - insets.bottom],
    [size.width - insets.right, size.height - insets.bottom],
  ];
  for (const corner of corners) {
    const [lon, lat] = vp.unproject(corner);
    expect(lon).toBeGreaterThanOrEqual(COVER_BOX[0] - 1e-6);
    expect(lon).toBeLessThanOrEqual(COVER_BOX[2] + 1e-6);
    expect(lat).toBeGreaterThanOrEqual(COVER_BOX[1] - 1e-6);
    expect(lat).toBeLessThanOrEqual(COVER_BOX[3] + 1e-6);
  }
});

test("clampView at pitch 40 keeps the whole card (far edge included) inside the box", () => {
  const sizes = [
    { width: 800, height: 600 },
    { width: 1000, height: 560 },
    { width: 390, height: 360 },
  ];
  for (const size of sizes)
    for (const zoom of [0, 6, 7, 9, 12])
      for (const [longitude, latitude] of [[-80, -30], [-70, -34], [-70, -43], [-74, -38], [-66, -38], [-70, -38.5]] as const) {
        const out = clampView({ ...view, pitch: 40, zoom, longitude, latitude }, size);
        expect(cardInsideBox(out, size), JSON.stringify({ size, zoom, longitude, latitude, out })).toBe(true);
        expect(out.pitch).toBe(40);
        expect(out.zoom).toBeLessThanOrEqual(MAX_ZOOM);
      }
});

test("clampView at pitch 40 moves a view whose far edge leaves the box at the north", () => {
  const size = { width: 800, height: 600 };
  const v = { ...view, pitch: 40, zoom: 7, latitude: -34.5 };
  expect(cardInsideBox(v, size)).toBe(false);
  const out = clampView(v, size);
  expect(out.latitude).toBeLessThan(v.latitude);
  expect(cardInsideBox(out, size)).toBe(true);
});
