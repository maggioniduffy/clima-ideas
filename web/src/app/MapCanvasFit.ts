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
  drape?: boolean;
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

function cornersFit(view: MapViewState, bounds: Bounds, size: Size, insets: Insets, pad: number, height = 0): boolean {
  const free = freeSize(size, insets);
  const top = Math.max(0, insets.top ?? 0);
  const vp = new WebMercatorViewport({ ...toCanvasViewState(view, insets), ...size });
  const [west, south, east, north] = bounds;
  return [[west, south], [west, north], [east, south], [east, north]].every((corner) => {
    const [x, y, z] = vp.project(height ? [...corner, height] : corner);
    if (height && !(z >= -1 && z <= 1)) return false;
    return x >= pad && x <= free.width - pad && y >= top + pad && y <= top + free.height - pad;
  });
}

function fitRaised(view: MapViewState, bounds: Bounds, size: Size, insets: Insets, pad: number, height: number) {
  const [west, south, east, north] = bounds;
  const center = [(west + east) / 2, (south + north) / 2];
  const free = freeSize(size, insets);
  const pixel = [free.width / 2, Math.max(0, insets.top ?? 0) + free.height / 2];
  function centered(zoom: number): MapViewState {
    let target = { ...view, longitude: center[0]!, latitude: center[1]!, zoom };
    // The vertical meter scale changes slightly as the camera latitude moves.
    for (let i = 0; i < 3; i++) {
      const vp = new WebMercatorViewport({ ...toCanvasViewState(target, insets), ...size });
      const [x, y] = vp.projectFlat(center);
      const [px, py] = vp.projectFlat(vp.unproject(pixel, { targetZ: height }));
      const [cx, cy] = vp.projectFlat([target.longitude, target.latitude]);
      const [longitude, latitude] = vp.unprojectFlat([cx + x - px, cy + y - py]);
      target = { ...target, longitude, latitude };
    }
    return target;
  }
  const top = centered(view.zoom);
  if (cornersFit(top, bounds, size, insets, pad, height)) return top;
  let low = view.zoom - 12;
  let high = view.zoom;
  let best = centered(low);
  for (let i = 0; i < 24; i++) {
    const zoom = (low + high) / 2;
    const candidate = centered(zoom);
    if (cornersFit(candidate, bounds, size, insets, pad, height)) {
      low = zoom;
      best = candidate;
    } else high = zoom;
  }
  return best;
}

/** View state that frames `bounds` (pitch and bearing are kept); null while the viewport has no size. */
export function fitView(
  view: MapViewState,
  bounds: Bounds,
  size: Size,
  { padding = FIT_PADDING_PX, maxZoom = FIT_MAX_ZOOM, insets = {}, height = 0 }:
  { padding?: number; maxZoom?: number; insets?: Insets; height?: number } = {},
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
  if (height) return fitRaised(centered, bounds, size, insets, pad, height);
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
export function isComfortablyInView(view: MapViewState, bounds: Bounds, size: Size, fittedZoom: number, insets: Insets = {}, height = 0): boolean {
  const pad = paddingFor(freeSize(size, insets), FIT_PADDING_PX);
  return fittedZoom - view.zoom <= TOO_SMALL_ZOOM_DELTA && cornersFit(view, bounds, size, insets, pad, height);
}

/** Target view for a request, or null when nothing should move. */
export function resolveFocus(view: MapViewState, req: FocusRequest, size: Size, insets: Insets = {}, height = 0): MapViewState | null {
  const target = fitView(view, req.bounds, size, { insets, height });
  if (!target) return null;
  if (req.ifNeeded && isComfortablyInView(view, req.bounds, size, target.zoom, insets, height)) return null;
  // A constrained intermediate frame differs from deck.gl's interpolation and would otherwise cancel the flight.
  return { ...target, transitionInterruption: TRANSITION_EVENTS.IGNORE };
}
