import { TRANSITION_EVENTS, WebMercatorViewport, type MapViewState } from "@deck.gl/core";
import { freeSize, toCanvasViewState, type Insets } from "./mapCamera";

/** [minLon, minLat, maxLon, maxLat] */
export type Bounds = [number, number, number, number];

/**
 * Ask the map to frame a box. A new object (new identity) is a new request; the map acts once per object.
 * `ifNeeded` is for requests that come from the map itself (a click): the view then only moves when the box is not
 * comfortably in view already.
 */
export interface FocusRequest {
  bounds: Bounds;
  ifNeeded?: boolean;
}

export const FIT_PADDING_PX = 48;
/** Keeps a ~0.1 km² box from zooming past useful context. */
export const FIT_MAX_ZOOM = 13;
export const FIT_TRANSITION_MS = 800;
/** With `ifNeeded`, a box that would need this many more zoom levels than the current view is "too small" to leave. */
export const TOO_SMALL_ZOOM_DELTA = 1.5;

export interface Size {
  width: number;
  height: number;
}

/** Padding that never exceeds what the viewport can spare (deck throws when padding eats the whole viewport). */
const paddingFor = (size: Size, padding: number) => Math.max(0, Math.min(padding, Math.floor(Math.min(size.width, size.height) / 2) - 1));

function cornersFit(view: MapViewState, bounds: Bounds, size: Size, insets: Insets, pad: number): boolean {
  const free = freeSize(size, insets);
  const top = Math.max(0, insets.top ?? 0);
  const vp = new WebMercatorViewport({ ...toCanvasViewState(view, insets), ...size });
  const [west, south, east, north] = bounds;
  return [[west, south], [west, north], [east, south], [east, north]].every((corner) => {
    const [x, y] = vp.project(corner);
    return x >= pad && x <= free.width - pad && y >= top + pad && y <= top + free.height - pad;
  });
}

/** View state that frames `bounds` (pitch and bearing are kept); null while the viewport has no size. */
export function fitView(
  view: MapViewState,
  bounds: Bounds,
  size: Size,
  { padding = FIT_PADDING_PX, maxZoom = FIT_MAX_ZOOM, insets = {} }: { padding?: number; maxZoom?: number; insets?: Insets } = {},
): MapViewState | null {
  if (size.width < 1 || size.height < 1 || bounds.some((n) => !Number.isFinite(n))) return null;
  const free = freeSize(size, insets);
  const vp = new WebMercatorViewport({ ...view, width: free.width, height: free.height });
  const pad = paddingFor(free, padding);
  const { longitude, latitude, zoom } = vp.fitBounds(
    [
      [bounds[0], bounds[1]],
      [bounds[2], bounds[3]],
    ],
    { padding: pad, maxZoom },
  );
  const centered = { ...view, longitude, latitude, zoom };
  const canvas = new WebMercatorViewport({ ...toCanvasViewState(centered, insets), ...size });
  const matrix = canvas.pixelProjectionMatrix;
  const top = Math.max(0, insets.top ?? 0);
  const clearances = (point: [number, number]) => {
    const [east, north] = canvas.projectFlat(point);
    const x = matrix[0] * east + matrix[4] * north + matrix[12];
    const y = matrix[1] * east + matrix[5] * north + matrix[13];
    const w = matrix[3] * east + matrix[7] * north + matrix[15];
    return [x - pad * w, (free.width - pad) * w - x, y - (top + pad) * w, (top + free.height - pad) * w - y, w];
  };

  // At fixed pitch and bearing the center stays at the same screen position. Changing zoom scales the
  // homogeneous corner-to-center vector, so each padded edge gives a linear limit on that zoom scale.
  const center = clearances([longitude, latitude]);
  const [west, south, east, north] = bounds;
  let scale = 1;
  for (const corner of [[west, south], [west, north], [east, south], [east, north]] as const) {
    clearances([corner[0], corner[1]]).forEach((atFlatFit, i) => {
      if (atFlatFit < 0) scale = Math.min(scale, center[i] / (center[i] - atFlatFit));
    });
  }
  return scale >= 1 ? centered : { ...centered, zoom: zoom + Math.log2(scale) - 1e-8 };
}

/** True when the box lies inside the padded canvas viewport and is not far smaller than the view calls for. */
export function isComfortablyInView(view: MapViewState, bounds: Bounds, size: Size, fittedZoom: number, insets: Insets = {}): boolean {
  const pad = paddingFor(freeSize(size, insets), FIT_PADDING_PX);
  return fittedZoom - view.zoom <= TOO_SMALL_ZOOM_DELTA && cornersFit(view, bounds, size, insets, pad);
}

/** Target view for a request, or null when nothing should move. */
export function resolveFocus(view: MapViewState, req: FocusRequest, size: Size, insets: Insets = {}): MapViewState | null {
  const target = fitView(view, req.bounds, size, { insets });
  if (!target) return null;
  if (req.ifNeeded && isComfortablyInView(view, req.bounds, size, target.zoom, insets)) return null;
  // A constrained intermediate frame differs from deck.gl's interpolation and would otherwise cancel the flight.
  return { ...target, transitionInterruption: TRANSITION_EVENTS.IGNORE };
}
