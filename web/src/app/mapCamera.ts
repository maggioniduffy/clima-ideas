import { WebMercatorViewport, type MapViewState } from "@deck.gl/core";
import type { Bounds, Size } from "./MapCanvasFit";

/** Covered area: the ERA5 box (`era5.NEUQUEN_BOX`, 34–43 °S, 74–66 °O; docs/architecture.md, "Área del visor"). */
export const COVER_BOX: Bounds = [-74, -43, -66, -34];
export const MAX_ZOOM = 12;
/** Context margin around the province at the minimum zoom, in zoom levels. */
export const MIN_ZOOM_MARGIN = 0.5;
const TILE = 512;

export interface Insets {
  right?: number;
  bottom?: number;
  top?: number;
}

/** World-pixel coordinates at zoom 0 (Web Mercator, y down), same convention as deck.gl's WebMercatorViewport. */
const worldX = (lon: number) => ((lon + 180) / 360) * TILE;
const worldY = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return (TILE / 2) * (1 - Math.log(Math.tan(Math.PI / 4 + r / 2)) / Math.PI);
};
const lonOf = (x: number) => (x / TILE) * 360 - 180;
const latOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / TILE))) * 180) / Math.PI;

const BOX_W = worldX(COVER_BOX[2]) - worldX(COVER_BOX[0]);
const BOX_H = worldY(COVER_BOX[1]) - worldY(COVER_BOX[3]);
const inset = (v: number | undefined) => (Number.isFinite(v) ? Math.max(0, v!) : 0);

/** Dimensions of the unobscured area. */
export function freeSize(size: Size, insets: Insets = {}): Size {
  return {
    width: Math.max(1, size.width - inset(insets.right)),
    height: Math.max(1, size.height - inset(insets.top) - inset(insets.bottom)),
  };
}

/** Smallest zoom at which the box covers (not just fits) a card of this size. */
export function coverZoom(size: Size): number {
  return Math.max(Math.log2(size.width / BOX_W), Math.log2(size.height / BOX_H));
}

/** Zoom at which the whole box fits in the unobscured area. */
export function fitZoom(size: Size, insets: Insets = {}): number {
  const free = freeSize(size, insets);
  return Math.min(Math.log2(free.width / BOX_W), Math.log2(free.height / BOX_H));
}

/** Bounding box of `web/public/geo/neuquen-province.geojson` (Natural Earth). */
export const PROVINCE_BOX: Bounds = [-71.956, -41.095, -68.01, -36.129];
const PROV_W = worldX(PROVINCE_BOX[2]) - worldX(PROVINCE_BOX[0]);
const PROV_H = worldY(PROVINCE_BOX[1]) - worldY(PROVINCE_BOX[3]);

/** Zoom at which the province fits in the unobscured area. */
export function provinceFitZoom(size: Size, insets: Insets = {}): number {
  const free = freeSize(size, insets);
  return Math.min(Math.log2(free.width / PROV_W), Math.log2(free.height / PROV_H));
}

/**
 * Minimum user zoom: the province fits the free area with a `MIN_ZOOM_MARGIN` of context around it (the Andes and the
 * Pacific side where atmospheric rivers arrive), never wider than the whole covered box.
 */
export function minZoom(size: Size, insets: Insets = {}): number {
  return Math.max(provinceFitZoom(size, insets) - MIN_ZOOM_MARGIN, fitZoom(size, insets));
}

/** Convert a free-area-centered camera into deck.gl's full-card view. deck.gl supports vertical padding natively; the
 * horizontal center shift is expressed in world-pixel coordinates and rotated for the map bearing. */
export function toCanvasViewState<T extends MapViewState>(view: T, insets: Insets = {}): T {
  const right = inset(insets.right);
  const bottom = inset(insets.bottom);
  const top = inset(insets.top);
  const offset = right / (2 * 2 ** view.zoom);
  const bearing = ((view.bearing ?? 0) * Math.PI) / 180;
  const longitude = lonOf(worldX(view.longitude) + offset * Math.cos(bearing));
  const latitude = latOf(worldY(view.latitude) + offset * Math.sin(bearing));
  return { ...view, longitude, latitude, padding: { top, bottom } };
}

/** Convert deck.gl's full-card camera back to the geographic center of the free area. */
export function fromCanvasViewState<T extends MapViewState>(view: T, insets: Insets = {}): T {
  const right = inset(insets.right);
  const offset = right / (2 * 2 ** view.zoom);
  const bearing = ((view.bearing ?? 0) * Math.PI) / 180;
  const longitude = lonOf(worldX(view.longitude) - offset * Math.cos(bearing));
  const latitude = latOf(worldY(view.latitude) - offset * Math.sin(bearing));
  const base = { ...view } as T & { padding?: unknown };
  delete base.padding;
  return { ...base, longitude, latitude } as T;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Point = [number, number];
type HalfPlane = { normal: Point; offset: number };

const dot = ([x, y]: Point, [u, v]: Point) => x * u + y * v;
const mix = ([x, y]: Point, [u, v]: Point, t: number): Point => [x + (u - x) * t, y + (v - y) * t];
const next = (i: number, length: number) => (i + 1) % length;

/** The free rectangle on the actual canvas, unprojected to an ordered ground polygon. */
function groundCorners(view: MapViewState, size: Size, insets: Insets): Point[] | null {
  const free = freeSize(size, insets);
  const top = inset(insets.top);
  const bottom = top + free.height;
  const vp = new WebMercatorViewport({ ...toCanvasViewState(view, insets), ...size });
  const ground = [[0, top], [free.width, top], [free.width, bottom], [0, bottom]].map((pixel): Point => {
    const [lon, lat] = vp.unproject(pixel);
    return [worldX(lon), worldY(lat)];
  });
  return ground.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)) ? ground : null;
}

/** Restrict the allowed translations to one half-plane by intersecting its boundary with the polygon edges. */
function clip(points: Point[], { normal, offset }: HalfPlane, slack: number): Point[] {
  const clipped: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[next(i, points.length)];
    const da = dot(normal, a) - offset + slack;
    const db = dot(normal, b) - offset + slack;
    if (da >= 0) clipped.push(a);
    if ((da >= 0) !== (db >= 0)) clipped.push(mix(a, b, da / (da - db)));
  }
  return clipped;
}

function turn(a: Point, b: Point, c: Point): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function closestPoint(target: Point, points: Point[]): Point {
  const local = points.map(([x, y]): Point => [x - target[0], y - target[1]]);
  // A single feasible point or line has no interior. Floating-point noise can leave it with repeated vertices.
  if (local.length >= 3 && local.some((a, i) => turn(a, local[next(i, local.length)], local[next(i + 1, local.length)]) > 1e-10)
    && local.every((a, i) => turn(a, local[next(i, local.length)], [0, 0]) >= -1e-12)) return target;
  let nearest = local[0];
  for (let i = 0; i < local.length; i++) {
    const a = local[i];
    const b = local[next(i, local.length)];
    const edge: Point = [b[0] - a[0], b[1] - a[1]];
    const t = clamp(-dot(a, edge) / (dot(edge, edge) || 1), 0, 1);
    const candidate = mix(a, b, t);
    if (dot(candidate, candidate) < dot(nearest, nearest)) nearest = candidate;
  }
  return [target[0] + nearest[0], target[1] + nearest[1]];
}

function hull(points: Point[]): Point[] {
  const half = (ordered: Point[]) => {
    const edges: Point[] = [];
    for (const point of ordered) {
      while (edges.length > 1 && turn(edges[edges.length - 2], edges[edges.length - 1], point) <= 0) edges.pop();
      edges.push(point);
    }
    return edges.slice(0, -1);
  };
  points.sort(([x, y], [u, v]) => x - u || y - v);
  return [...half(points), ...half(points.reverse())];
}

/** Find the centers that keep the entire coverage visible, then release the constraint as the box outgrows the view. */
function coverageCenters(ground: Point[], origin: Point, west: number, north: number, east: number, south: number): Point[] {
  const constraints = ground.map((a, i): HalfPlane => {
    const b = ground[next(i, ground.length)];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const normal: Point = [(b[1] - a[1]) / length, (a[0] - b[0]) / length];
    const corner: Point = [normal[0] >= 0 ? east : west, normal[1] >= 0 ? south : north];
    return { normal, offset: dot(normal, [corner[0] - a[0], corner[1] - a[1]]) };
  });
  const [cx, cy] = origin;
  const limits: Point[] = [[west - cx, north - cy], [east - cx, north - cy], [east - cx, south - cy], [west - cx, south - cy]];
  const allowed = (slack: number) => constraints.reduce((points, boundary) => clip(points, boundary, slack), limits);
  const exact = allowed(0);
  if (exact.length) return exact;

  // Release panning over the first tenth of the coverage's short side past the true fit.
  // Interpolating the allowed region instead of its nearest point preserves clamp idempotence.
  const release = Math.min(BOX_W, BOX_H) / 10;
  if (!allowed(release).length) return limits;
  let low = 0;
  let high = release;
  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2;
    if (allowed(mid).length) high = mid;
    else low = mid;
  }
  const t = high / release;
  const weight = t * t * (3 - 2 * t);
  return hull(allowed(high).flatMap((point) => limits.map((corner) => mix(point, corner, weight))));
}

/** Clamp zoom and pan against the free viewport. Pitch, bearing and transition props pass through. */
export function clampView<T extends MapViewState>(view: T, size: Size, insets: Insets = {}): T {
  if (size.width < 1 || size.height < 1) return view;
  if (![view.longitude, view.latitude, view.zoom].every(Number.isFinite)) return view;
  const zoom = Math.min(MAX_ZOOM, Math.max(minZoom(size, insets), view.zoom));
  const west = worldX(COVER_BOX[0]);
  const east = worldX(COVER_BOX[2]);
  const north = worldY(COVER_BOX[3]);
  const south = worldY(COVER_BOX[1]);
  const inputX = worldX(view.longitude);
  const boundedLatitude = clamp(view.latitude, COVER_BOX[1], COVER_BOX[3]);
  const centerX = clamp(inputX, west, east);
  const centerY = worldY(boundedLatitude);
  // Footprints translate in Mercator coordinates. Measuring from a fixed origin makes the pan clamp idempotent.
  const origin: Point = [(west + east) / 2, (north + south) / 2];
  const ground = groundCorners({ ...view, zoom, longitude: lonOf(origin[0]), latitude: latOf(origin[1]) }, size, insets);
  let x = centerX;
  let y = centerY;
  if (ground) {
    const centers = coverageCenters(ground, origin, west, north, east, south);
    const [dx, dy] = closestPoint([centerX - origin[0], centerY - origin[1]], centers);
    x = origin[0] + dx;
    y = origin[1] + dy;
  }
  const longitude = clamp(Math.abs(x - inputX) < 1e-9 ? view.longitude : lonOf(x), COVER_BOX[0], COVER_BOX[2]);
  const latitude = clamp(Math.abs(y - centerY) < 1e-9 ? boundedLatitude : latOf(y), COVER_BOX[1], COVER_BOX[3]);
  return zoom === view.zoom && longitude === view.longitude && latitude === view.latitude ? view : { ...view, zoom, longitude, latitude };
}
