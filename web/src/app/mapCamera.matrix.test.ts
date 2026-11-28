import { readFileSync } from "node:fs";
import { WebMercatorViewport, type MapViewState } from "@deck.gl/core";
import {
  FIT_PADDING_PX, fitView, isComfortablyInView, resolveFocus, TOO_SMALL_ZOOM_DELTA, type Bounds, type Size,
} from "./MapCanvasFit";
import {
  clampView, COVER_BOX, fromCanvasViewState, MAX_ZOOM, toCanvasViewState, type Insets,
} from "./mapCamera";

type Point = [number, number];
type Rect = [number, number, number, number];
type Plane = [number, number, number];

const layouts = [
  ["1440 open", 1440, 900, 472, 68, 88],
  ["1440 collapsed", 1440, 900, 16, 68, 16],
  ["1024 open", 1024, 768, 472, 68, 88],
  // Shell uses a 64px city-label inset and a 68px top inset. The narrow map is 60vh (shell.css).
  ["390 narrow", 390, Math.floor(844 * 0.6), 64, 68, 0],
] as const;

interface Configuration {
  name: string;
  size: Size;
  insets: Required<Insets>;
  screen: Rect;
  view: MapViewState;
  floor: number;
  fit: number;
}

const SEED = 0x51c0ffee;
let randomState = SEED;
const random = () => {
  randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
  return randomState / 2 ** 32;
};
const pitches = [0, 40, 60, ...Array.from({ length: 12 }, () => random() * 60)];
// 20° is a sentinel for the independently reported angle-specific regression.
const bearings = [0, 45, -30, 20, ...Array.from({ length: 24 }, () => random() * 360 - 180)];
const radians = (degrees: number) => degrees * Math.PI / 180;
const mercator = (latitude: number) => Math.log(Math.tan(Math.PI / 4 + radians(latitude) / 2));
const [west, south, east, north] = COVER_BOX;
const coverageWidth = 512 * (east - west) / 360;
const coverageHeight = 512 * (mercator(north) - mercator(south)) / (2 * Math.PI);
// Province bbox (web/public/geo/neuquen-province.geojson); the floor fits it with a 0.5-level margin (S11).
const [pWest, pSouth, pEast, pNorth] = [-71.956, -41.095, -68.01, -36.129];
const provinceWidth = 512 * (pEast - pWest) / 360;
const provinceHeight = 512 * (mercator(pNorth) - mercator(pSouth)) / (2 * Math.PI);
const matrixName = (name: string) => `${name} [seed 0x${SEED.toString(16)}]`;

const configurations: Configuration[] = layouts.flatMap(([name, width, height, right, top, bottom]) =>
  pitches.flatMap((pitch) => bearings.map((bearing) => {
    const size = { width, height };
    const insets = { right, top, bottom };
    const fit = Math.min(Math.log2((width - right) / coverageWidth), Math.log2((height - top - bottom) / coverageHeight));
    return {
      name: `${name} pitch ${pitch} bearing ${bearing}`,
      size,
      insets,
      screen: [0, top, width - right, height - bottom],
      view: { longitude: -69.5, latitude: -38.5, zoom: 6, pitch, bearing },
      floor: Math.max(
        Math.min(Math.log2((width - right) / provinceWidth), Math.log2((height - top - bottom) / provinceHeight)) - 0.5,
        fit,
      ),
      fit,
    };
  })),
);

const corners = ([left, top, right, bottom]: Rect): Point[] =>
  [[left, top], [left, bottom], [right, top], [right, bottom]];
const inside = ([x, y]: number[], [left, top, right, bottom]: Rect, tolerance: number) =>
  x >= left - tolerance && x <= right + tolerance && y >= top - tolerance && y <= bottom + tolerance;
const canvas = (view: MapViewState, { size, insets }: Configuration) =>
  new WebMercatorViewport({ ...toCanvasViewState(view, insets), ...size });
const clamp = (view: MapViewState, { size, insets }: Configuration) => clampView(view, size, insets);
const coverage = corners(COVER_BOX);
const screenCenter = ([left, top, right, bottom]: Rect): Point => [(left + right) / 2, (top + bottom) / 2];

interface Sample {
  name: string;
  configuration: Configuration;
  view: MapViewState;
}

function cameraSamples(configuration: Configuration): Sample[] {
  const { view, floor, fit, screen, insets } = configuration;
  const inputs: Array<[string, MapViewState]> = [];
  const [left, top, right, bottom] = screen;
  for (const anchor of [0.5, 0.1, 0.25, 0.9]) {
    let current = clamp(view, configuration);
    const pixel = [left + anchor * (right - left), top + anchor * (bottom - top)];
    const levels = Array.from({ length: 8 }, (_, i) => current.zoom - (i + 1) * 0.25).filter((zoom) => zoom > floor);
    for (const zoom of [...levels, floor, floor - 1]) {
      const ground = canvas(current, configuration).unproject(pixel);
      const target = { ...current, zoom };
      const panned = canvas(target, configuration).panByPosition(ground, pixel);
      const requested = fromCanvasViewState({ ...toCanvasViewState(target, insets), ...panned }, insets);
      inputs.push([`wheel ${anchor} at ${zoom.toFixed(4)}`, requested]);
      current = clamp(requested, configuration);
    }
  }
  const drags = [
    ["west", -90, -38.5], ["east", -50, -38.5], ["north", -70, -20], ["south", -70, -59],
  ] as const;
  for (const [edge, longitude, latitude] of drags) {
    for (const zoom of [floor, fit, fit + 0.05, MAX_ZOOM]) {
      inputs.push([`drag ${edge} at ${zoom.toFixed(4)}`, { ...view, longitude, latitude, zoom }]);
    }
  }
  for (const [longitude, latitude] of coverage) {
    inputs.push([`zoom in at ${longitude}, ${latitude}`, { ...view, longitude, latitude, zoom: MAX_ZOOM + 1 }]);
  }
  return inputs.map(([name, requested]) => ({
    name: `${configuration.name}, ${name}`,
    configuration,
    view: clamp(requested, configuration),
  }));
}

/** Enumerate intersections of the boundary lines of a bounded set of allowed camera translations. */
function hasIntersection(planes: Plane[]): boolean {
  for (let i = 0; i < planes.length; i++) {
    const [a, b, c] = planes[i];
    for (let j = i + 1; j < planes.length; j++) {
      const [u, v, w] = planes[j];
      const determinant = a * v - b * u;
      if (Math.abs(determinant) < 1e-14) continue;
      const x = (b * w - c * v) / determinant;
      const y = (c * u - a * w) / determinant;
      if (planes.every(([p, q, r]) => p * x + q * y + r >= -1e-8)) return true;
    }
  }
  return false;
}

/** In homogeneous screen coordinates, each box-corner constraint is linear in the Mercator camera translation. */
function coverageCanFit(view: MapViewState, configuration: Configuration): boolean {
  const vp = canvas(view, configuration);
  const m = vp.pixelProjectionMatrix;
  const [west, south, east, north] = COVER_BOX;
  const [x0, y0] = vp.projectFlat([view.longitude, view.latitude]);
  const [xmin, ymin] = vp.projectFlat([west, south]);
  const [xmax, ymax] = vp.projectFlat([east, north]);
  // I3' also applies to the admissible center, including when the coverage fits.
  const planes: Plane[] = [[1, 0, x0 - xmin], [-1, 0, xmax - x0], [0, 1, y0 - ymin], [0, -1, ymax - y0]];
  const [left, top, right, bottom] = configuration.screen;
  const edges = [
    [0, left, 1], [0, right, -1], [1, top, 1], [1, bottom, -1], [3, 0, 1],
  ];
  for (const corner of coverage) {
    const [x, y] = vp.projectFlat(corner);
    for (const [axis, boundary, sign] of edges) {
      const a = sign * (m[axis] - boundary * m[3]);
      const b = sign * (m[4 + axis] - boundary * m[7]);
      const c = sign * (m[12 + axis] - boundary * m[15]);
      const length = Math.hypot(a, b) || 1;
      planes.push([-a / length, -b / length, (a * x + b * y + c) / length]);
    }
  }
  return hasIntersection(planes);
}

const samples = configurations.flatMap(cameraSamples);

test(matrixName("I1 camera zoom stays between the floor and maximum throughout the matrix"), () => {
  expect(samples.filter(({ configuration, view }) =>
    view.zoom < configuration.floor - 1e-9 || view.zoom > MAX_ZOOM + 1e-9).map(({ name }) => name)).toEqual([]);
});

test(matrixName("I2' clamped coverage fits whenever a center can fit it, or covers the free-area center"), () => {
  const failures: string[] = [];
  const feasible = new Map<string, boolean>();
  for (const { configuration, name, view } of samples) {
    const vp = canvas(view, configuration);
    if (coverage.every((corner) => inside(vp.project(corner), configuration.screen, 1))) continue;
    const key = `${configuration.name}/${view.zoom}`;
    if (!feasible.has(key)) feasible.set(key, coverageCanFit(view, configuration));
    if (feasible.get(key)) {
      failures.push(`${name}: coverage fits at another admissible center`);
      continue;
    }
    const center = screenCenter(configuration.screen);
    const ground = vp.unproject(center);
    const projected = vp.project(ground);
    // Exhibit a point of the coverage that projects to the center. This remains valid when the
    // coverage extends behind the near plane and its four screen corners cannot form a polygon.
    if (!inside(ground, COVER_BOX, 1e-7) || Math.hypot(projected[0] - center[0], projected[1] - center[1]) > 1e-6) {
      failures.push(`${name}: the coverage misses the viewport center`);
    }
  }
  expect(failures).toEqual([]);
});

test(matrixName("I3' the free-area center unprojects inside coverage throughout the matrix"), () => {
  expect(samples.filter(({ configuration, view }) =>
    !inside(canvas(view, configuration).unproject(screenCenter(configuration.screen)), COVER_BOX, 1e-7))
    .map(({ name }) => name)).toEqual([]);
});

function movement(from: MapViewState, to: MapViewState, vp: WebMercatorViewport): number {
  const [x, y] = vp.project([from.longitude, from.latitude]);
  const [u, v] = vp.project([to.longitude, to.latitude]);
  return Math.hypot(x - u, y - v);
}

// Split each interval into 16 sub-steps. A jump keeps one sub-step near the full movement (ratio ~1); continuous motion,
// even around a bend, spreads it so the largest sub-step stays a small fraction. 0.25 separates the two with margin.
const SUB_STEPS = 16;
const CONTINUITY_RATIO = 0.25;

test(matrixName("I4' sub-steps shrink maximum center movement (no jumps) on the worst 20 zoom intervals"), () => {
  const step = 0.05;
  const candidates = configurations.flatMap((configuration) => {
    const { floor, view } = configuration;
    const count = Math.ceil((MAX_ZOOM - floor) / step);
    let start = clamp({ ...view, zoom: floor }, configuration);
    const moving = [];
    for (let i = 0; i < count; i++) {
      const zoom = floor + i * step;
      const endZoom = Math.min(MAX_ZOOM, zoom + step);
      const end = clamp({ ...view, zoom: endZoom }, configuration);
      if (start.longitude !== end.longitude || start.latitude !== end.latitude) {
        const distance = movement(start, end, canvas(start, configuration));
        moving.push({ configuration, zoom, endZoom, start, end, distance });
      }
      start = end;
    }
    return moving;
  }).sort((a, b) => b.distance - a.distance);
  const intervals = candidates.slice(0, 20);
  // Also test an interval at the known failing bearing independently of the global ranking.
  const sentinel = candidates.find(({ configuration, zoom, endZoom }) =>
    configuration.view.bearing === 20 && zoom < 7 && endZoom >= 7);
  if (sentinel && !intervals.includes(sentinel)) intervals.push(sentinel);

  const failures = intervals.flatMap(({ configuration, zoom, endZoom, start, end, distance }) => {
    const vp = canvas(start, configuration);
    const points = Array.from({ length: SUB_STEPS + 1 }, (_, k) =>
      k === 0 ? start : k === SUB_STEPS ? end : clamp({ ...configuration.view, zoom: zoom + ((endZoom - zoom) * k) / SUB_STEPS }, configuration));
    const largest = Math.max(...points.slice(1).map((p, k) => movement(points[k]!, p, vp)));
    return largest <= distance * CONTINUITY_RATIO + 1e-5 ? [] : [{
      name: configuration.name, zoom, full: distance, largest,
    }];
  });
  const worst = intervals[0].distance.toFixed(2);
  console.info(`I4' checked ${intervals.length} intervals; worst movement over 0.05 zoom: ${worst} px`);
  expect(failures.slice(0, 20), `${failures.length} failures; worst movement over 0.05 zoom: ${worst} px`).toEqual([]);
});

test(matrixName("I5 the clamped camera is idempotent throughout the matrix"), () => {
  const failures = samples.flatMap(({ configuration, name, view }) => {
    const next = clamp(view, configuration);
    return next.longitude === view.longitude && next.latitude === view.latitude && next.zoom === view.zoom &&
      next.pitch === view.pitch && next.bearing === view.bearing ? [] : [{ name, view, next }];
  });
  expect(failures.slice(0, 20), `${failures.length} clamped views changed on the second clamp`).toEqual([]);
});

const fixture: { features: { geometry: { coordinates: Point[][] } }[] } = JSON.parse(
  readFileSync("e2e/fixtures/processed/debris-catchments/catchments.geojson", "utf8"),
);
const catchments: Bounds[] = fixture.features.map(({ geometry }) => {
  const points = geometry.coordinates.flat();
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
});

test(matrixName("I6 fitted catchments and the comfort check agree with four projected corners"), () => {
  const failures: string[] = [];
  for (const configuration of configurations) {
    const { view, size, insets, screen } = configuration;
    const pad = FIT_PADDING_PX;
    const padded: Rect = [screen[0] + pad, screen[1] + pad, screen[2] - pad, screen[3] - pad];
    for (const [index, bounds] of catchments.entries()) {
      const fitted = fitView(view, bounds, size, { insets });
      const target = resolveFocus(view, { bounds }, size, insets);
      const visible = (candidate: MapViewState) => {
        const vp = canvas(candidate, configuration);
        return corners(bounds).every((corner) => inside(vp.project(corner), padded, 1e-5));
      };
      if (!fitted || !target || !visible(fitted) || !visible(target) ||
        [view, fitted, target].some((candidate) => isComfortablyInView(candidate, bounds, size, fitted.zoom, insets) !==
          (visible(candidate) && fitted.zoom - candidate.zoom <= TOO_SMALL_ZOOM_DELTA))) {
        failures.push(`${configuration.name}, catchment ${index + 1}`);
      }
    }
  }
  expect(failures).toEqual([]);
});


test(matrixName("I7 final camera after focus and clamp keeps all four padded corners visible"), () => {
  const middleLongitude = (west + east) / 2;
  const middleLatitude = (south + north) / 2;
  const edgeBoxes: Bounds[] = [
    [west, south, west + 1, south + 1],
    [east - 1, south, east, south + 1],
    [west, north - 1, west + 1, north],
    [east - 1, north - 1, east, north],
    [west, middleLatitude - 0.5, west + 1, middleLatitude + 0.5],
    [east - 1, middleLatitude - 0.5, east, middleLatitude + 0.5],
    [middleLongitude - 0.5, south, middleLongitude + 0.5, south + 1],
    [middleLongitude - 0.5, north - 1, middleLongitude + 0.5, north],
  ];
  const seededBoxes = Array.from({ length: 20 }, (): Bounds => {
    const width = 0.05 + random() * 1.45;
    const height = 0.05 + random() * 1.45;
    const left = west + random() * (east - west - width);
    const bottom = south + random() * (north - south - height);
    return [left, bottom, left + width, bottom + height];
  });
  const failures: string[] = [];
  for (const configuration of configurations) {
    const { view, size, insets, screen } = configuration;
    const pad = FIT_PADDING_PX;
    const padded: Rect = [screen[0] + pad, screen[1] + pad, screen[2] - pad, screen[3] - pad];
    for (const bounds of [...catchments, ...edgeBoxes, ...seededBoxes]) {
      const target = resolveFocus(view, { bounds }, size, insets);
      const vp = target && canvas(clamp(target, configuration), configuration);
      if (!vp || !corners(bounds).every((corner) => inside(vp.project(corner), padded, 1))) {
        failures.push(`${configuration.name}, bounds ${bounds.join(",")}`);
      }
    }
  }
  expect(failures.slice(0, 20), `${failures.length} final camera frames clip their bounds`).toEqual([]);
}, 15_000);
