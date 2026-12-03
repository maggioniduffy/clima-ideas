import { BitmapLayer } from "@deck.gl/layers";
import { TileLayer } from "@deck.gl/geo-layers";
import type { Theme } from "../theme/themeStore";

/** Layer id: the bottom layer of the stack (the map card excludes it from `data-deck-layers`). */
export const BASEMAP_LAYER_ID = "basemap";
/** CARTO raster style per theme (OpenStreetMap data). */
export const BASEMAP_STYLE: Record<Theme, string> = { light: "light_all", dark: "dark_all" };
/**
 * CARTO basemaps API key (build-time `VITE_CARTO_KEY`). CARTO requires one since 2026 (free for non-commercial use;
 * see reports/web/T4-basemap.md). Without it the tiles would only say "API KEY REQUIRED", so no basemap is drawn.
 */
export const BASEMAP_KEY: string = (import.meta.env.VITE_CARTO_KEY ?? "").trim();
export const basemapAvailable = (key: string = BASEMAP_KEY) => key.length > 0;
export const BASEMAP_ATTRIBUTION_URL = "https://carto.com/attributions";
export const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";

/** Tile URL template (@2x raster tiles, keyed). */
export const basemapUrl = (theme: Theme, key: string = BASEMAP_KEY): string =>
  `https://basemaps.cartocdn.com/rastertiles/${BASEMAP_STYLE[theme]}/{z}/{x}/{y}@2x.png?key=${encodeURIComponent(key)}`;

type Bounds = [number, number, number, number];

const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Geographic bounds of the cropped sub-rectangle. */
  bounds: Bounds;
}

/**
 * Sub-rectangle of a Web Mercator tile image that lies inside `clip`: null when the tile is fully outside.
 * Longitude maps linearly to pixel columns; latitude maps to pixel rows through the Mercator y formula.
 */
export function cropRect(tile: Bounds, clip: Bounds, imgW: number, imgH: number): CropRect | null {
  const [tw, ts, te, tn] = tile;
  const w = Math.max(tw, clip[0]);
  const s = Math.max(ts, clip[1]);
  const e = Math.min(te, clip[2]);
  const n = Math.min(tn, clip[3]);
  if (w >= e || s >= n) return null;
  const yTop = mercY(tn);
  const ySpan = yTop - mercY(ts);
  const sy = ((yTop - mercY(n)) / ySpan) * imgH;
  const syEnd = ((yTop - mercY(s)) / ySpan) * imgH;
  const sx = ((w - tw) / (te - tw)) * imgW;
  const sxEnd = ((e - tw) / (te - tw)) * imgW;
  return { sx, sy, sw: sxEnd - sx, sh: syEnd - sy, bounds: [w, s, e, n] };
}

function cropImage(image: ImageBitmap, r: CropRect): CanvasImageSource {
  const w = Math.max(1, Math.round(r.sw));
  const h = Math.max(1, Math.round(r.sh));
  const canvas: HTMLCanvasElement | OffscreenCanvas =
    typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  ctx?.drawImage(image, r.sx, r.sy, r.sw, r.sh, 0, 0, w, h);
  return canvas;
}

/** Raster basemap: deck.gl tiles drawn flat under every other layer. */
export function buildBasemapLayer(theme: Theme, visible = true, key: string = BASEMAP_KEY, clip: Bounds | null = null) {
  return new TileLayer({
    id: BASEMAP_LAYER_ID,
    data: basemapUrl(theme, key),
    // 256-unit tiles of @2x images: 512 px of image per tile, sharp on dense screens.
    tileSize: 256,
    minZoom: 0,
    maxZoom: 18,
    visible: visible && basemapAvailable(key),
    pickable: false,
    ...(clip ? { extent: clip } : {}),
    ...(clip ? { updateTriggers: { renderSubLayers: clip } } : {}),
    renderSubLayers: (props) => {
      const { boundingBox } = props.tile;
      const [[west, south], [east, north]] = boundingBox as [[number, number], [number, number]];
      const { data, ...rest } = props as typeof props & { data: unknown };
      let image = data as ImageBitmap | null;
      let bounds: Bounds = [west, south, east, north];
      if (clip) {
        const inside = west >= clip[0] && south >= clip[1] && east <= clip[2] && north <= clip[3];
        if (!inside) {
          const r = cropRect(bounds, clip, image?.width ?? 512, image?.height ?? 512);
          if (!r) return null;
          bounds = r.bounds;
          if (image) image = cropImage(image, r) as unknown as ImageBitmap;
        }
      }
      return new BitmapLayer({
        id: props.id,
        image,
        bounds,
        opacity: rest.opacity,
        pickable: false,
      });
    },
  });
}
