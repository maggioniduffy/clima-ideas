import { WebMercatorViewport, type MapViewState } from "@deck.gl/core";
import type { Bounds, Size } from "./MapCanvasFit";

/** Covered area: the ERA5 box (`era5.NEUQUEN_BOX`, 34–43 °S, 74–66 °O; docs/architecture.md, "Área del visor"). */
export const COVER_BOX: Bounds = [-74, -43, -66, -34];
export const MAX_ZOOM = 12;
/** The map opens 0.4 zoom levels wider than the zoom at which the ERA5 box fits the free area. */
export const MIN_ZOOM_MARGIN = 0.4;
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

/** Minimum user zoom: show the whole box with a small 0.4-level context margin. */
export function minZoom(size: Size, insets: Insets = {}): number {
  return fitZoom(size, insets) - MIN_ZOOM_MARGIN;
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

const clamp = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

/** Ground footprint of the card (its four corners unprojected) in world coordinates, or null if a corner misses the ground. */
function footprint(view: MapViewState, size: Size, insets: Insets) {
  const free = freeSize(size, insets);
  const vp = new WebMercatorViewport({ ...toCanvasViewState(view, insets), width: size.width, height: size.height });
  const xs: number[] = [];
  const ys: number[] = [];
  const edges = [
    [0, inset(insets.top)],
    [free.width, inset(insets.top)],
    [0, size.height - inset(insets.bottom)],
    [free.width, size.height - inset(insets.bottom)],
  ] as const;
  for (const [px, py] of edges) {
    const [lon, lat] = vp.unproject([px, py]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    xs.push(worldX(lon));
    ys.push(worldY(lat));
  }
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/** Keep the camera footprint inside the box for pitched views, where a rectangular clamp is insufficient. */
function fitTilted<T extends MapViewState>(view: T, size: Size, insets: Insets): T {
  let v = view;
  const [bw, bn, be, bs] = [worldX(COVER_BOX[0]), worldY(COVER_BOX[3]), worldX(COVER_BOX[2]), worldY(COVER_BOX[1])];
  const eps = 1e-9;
  for (let i = 0; i < 300; i++) {
    const f = footprint(v, size, insets);
    if (!f) {
      if (v.zoom >= MAX_ZOOM) return v;
      v = { ...v, zoom: Math.min(MAX_ZOOM, v.zoom + 0.1) };
      continue;
    }
    const tooWide = f.maxX - f.minX > be - bw + eps || f.maxY - f.minY > bs - bn + eps;
    if (tooWide) {
      if (v.zoom >= MAX_ZOOM) return v;
      v = { ...v, zoom: Math.min(MAX_ZOOM, v.zoom + 0.02) };
      continue;
    }
    const dx = f.minX < bw - eps ? bw - f.minX : f.maxX > be + eps ? be - f.maxX : 0;
    const dy = f.minY < bn - eps ? bn - f.minY : f.maxY > bs + eps ? bs - f.maxY : 0;
    if (dx === 0 && dy === 0) return v;
    v = { ...v, longitude: lonOf(worldX(v.longitude) + dx), latitude: latOf(worldY(v.latitude) + dy) };
  }
  return v;
}

/**
 * Limit a view to the covered area. Between minZoom and the box-fit zoom, the box stays fully visible; above that zoom,
 * the card footprint stays inside the box. Pitch, bearing and transition props pass through. Pure; a card without size,
 * or a non-finite view, is returned unchanged.
 */
export function clampView<T extends MapViewState>(view: T, size: Size, insets: Insets = {}): T {
  if (size.width < 1 || size.height < 1) return view;
  if (![view.longitude, view.latitude, view.zoom].every(Number.isFinite)) return view;
  const free = freeSize(size, insets);
  const boxFit = fitZoom(size, insets);
  const zoom = Math.min(MAX_ZOOM, Math.max(minZoom(size, insets), view.zoom));
  const scale = 2 ** zoom;
  const halfW = free.width / 2 / scale;
  const halfH = free.height / 2 / scale;
  const west = worldX(COVER_BOX[0]);
  const east = worldX(COVER_BOX[2]);
  const north = worldY(COVER_BOX[3]);
  const south = worldY(COVER_BOX[1]);
  const [minX, maxX] = zoom <= boxFit ? [east - halfW, west + halfW] : [west + halfW, east - halfW];
  const [minY, maxY] = zoom <= boxFit ? [south - halfH, north + halfH] : [north + halfH, south - halfH];
  const cx = clamp(worldX(view.longitude), minX, maxX);
  const cy = clamp(worldY(view.latitude), minY, maxY);
  const longitude = Math.abs(cx - worldX(view.longitude)) < 1e-9 ? view.longitude : lonOf(cx);
  const latitude = Math.abs(cy - worldY(view.latitude)) < 1e-9 ? view.latitude : latOf(cy);
  let out: T = zoom === view.zoom && longitude === view.longitude && latitude === view.latitude ? view : { ...view, zoom, longitude, latitude };
  if ((out.pitch ?? 0) > 0 || (out.bearing ?? 0) !== 0) out = fitTilted(out, size, insets);
  return out;
}
