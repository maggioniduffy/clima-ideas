import type { ReliefData } from "./reliefLayer";

export interface ReliefSurface {
  heightAt(lon: number, lat: number): number;
  forBounds?(bounds: readonly [number, number, number, number]): ReliefSurface;
}

export const FLAT_RELIEF: ReliefSurface = { heightAt: () => 0 };

type Grid = {
  west: number;
  south: number;
  east: number;
  north: number;
  step: number;
  xs: Float64Array;
  ys: Float64Array;
  heights: Float32Array;
};

const grids = new WeakMap<ReliefData, Grid | null>();
// River shading can wrap the same positions in a new ReliefData object.
const rawGrids = new WeakMap<Float32Array, Grid | null>();

function samplingBounds(data: ReliefData) {
  const { step, tileGrid } = data;
  if (!data.length) return null;
  if (!tileGrid) return gridFor(data);
  const { west, south, columns, rows } = tileGrid;
  return {
    west: west - step / 2, south: south - step / 2,
    east: west + (columns - 0.5) * step, north: south + (rows - 0.5) * step,
    step,
  };
}

function gridFor(data: ReliefData): Grid | null {
  if (grids.has(data)) return grids.get(data)!;
  const grid = rawGrids.has(data.positions) ? rawGrids.get(data.positions)! : buildGrid(data);
  rawGrids.set(data.positions, grid);
  grids.set(data, grid);
  return grid;
}

export function prepareReliefTileGrid(data: ReliefData): void {
  gridFor(data);
}

function buildGrid({ length, step, positions, tileGrid }: ReliefData): Grid | null {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  if (!length || !(step > 0) || !Number.isFinite(step)) return null;
  if (tileGrid) {
    ({ west, south } = tileGrid);
    east = west + (tileGrid.columns - 1) * step;
    north = south + (tileGrid.rows - 1) * step;
  } else {
    for (let i = 0; i < length * 3; i += 3) {
      const lon = positions[i]!, lat = positions[i + 1]!, z = positions[i + 2]!;
      if (!Number.isFinite(lon + lat + z)) continue;
      west = Math.min(west, lon);
      south = Math.min(south, lat);
      east = Math.max(east, lon);
      north = Math.max(north, lat);
    }
  }
  if (west === Infinity) return null;
  const xs = Float64Array.from({ length: Math.round((east - west) / step) + 1 }, (_, i) => Math.fround(west + i * step));
  const ys = Float64Array.from({ length: Math.round((north - south) / step) + 1 }, (_, i) => Math.fround(south + i * step));
  const heights = new Float32Array(xs.length * ys.length).fill(NaN);
  for (let i = 0; i < length * 3; i += 3) {
    const lon = positions[i]!, lat = positions[i + 1]!, z = positions[i + 2]!;
    if (!Number.isFinite(lon + lat + z)) continue;
    const x = Math.round((lon - west) / step), y = Math.round((lat - south) / step);
    xs[x] = lon;
    ys[y] = lat;
    heights[y * xs.length + x] = z;
  }
  const padding = step / 2;
  return { west: west - padding, south: south - padding, east: east + padding, north: north + padding, step, xs, ys, heights };
}

function lowerIndex(value: number, axis: Float64Array, step: number): number {
  const nearest = Math.round((value - axis[0]!) / step);
  return Math.max(0, Math.min(axis.length - 1, nearest - Number(value < axis[nearest]! - DOT_EPSILON)));
}

function interpolate(a: number, b: number, t: number): number {
  return t === 0 ? a : a + (b - a) * t;
}

const DOT_EPSILON = 1e-10;

function sample(grid: Grid | null, lon: number, lat: number, neighbors?: readonly (Grid | null)[]): number {
  if (!grid || lon < grid.west || lon > grid.east || lat < grid.south || lat > grid.north) return NaN;
  const { xs, ys, step, heights } = grid;
  if (neighbors && (lon < xs[0]! - DOT_EPSILON || lon > xs[xs.length - 1]! + DOT_EPSILON ||
      lat < ys[0]! - DOT_EPSILON || lat > ys[ys.length - 1]! + DOT_EPSILON)) {
    return sampleSeam(grid, lon, lat, neighbors);
  }
  const x = lowerIndex(lon, xs, step), y = lowerIndex(lat, ys, step);
  const dx = x + 1 < xs.length && lon > xs[x]! + DOT_EPSILON ? (lon - xs[x]!) / (xs[x + 1]! - xs[x]!) : 0;
  const dy = y + 1 < ys.length && lat > ys[y]! + DOT_EPSILON ? (lat - ys[y]!) / (ys[y + 1]! - ys[y]!) : 0;
  const i = y * xs.length + x;
  const below = interpolate(heights[i]!, heights[i + 1]!, dx);
  if (!dy) return below;
  const j = i + xs.length;
  return interpolate(below, interpolate(heights[j]!, heights[j + 1]!, dx), dy);
}

function sampleSeam(grid: Grid, lon: number, lat: number, neighbors: readonly (Grid | null)[]): number {
  const { xs, ys, step, heights } = grid;
  const x = lon < xs[0]! ? -1 : lowerIndex(lon, xs, step);
  const y = lat < ys[0]! ? -1 : lowerIndex(lat, ys, step);
  const coordinate = (axis: Float64Array, i: number) =>
    i < 0 ? axis[0]! - step : i >= axis.length ? axis[axis.length - 1]! + step : axis[i]!;
  const at = (ix: number, iy: number) => {
    if (ix >= 0 && ix < xs.length && iy >= 0 && iy < ys.length) return heights[iy * xs.length + ix]!;
    const qx = coordinate(xs, ix), qy = coordinate(ys, iy);
    for (const neighbor of neighbors) {
      if (!neighbor || neighbor === grid || neighbor.step !== step ||
          qx < neighbor.west || qx > neighbor.east || qy < neighbor.south || qy > neighbor.north) continue;
      const nx = Math.round((qx - neighbor.xs[0]!) / step);
      const ny = Math.round((qy - neighbor.ys[0]!) / step);
      // Float32 dot coordinates can differ slightly from the extrapolated grid positions.
      if (Math.abs(neighbor.xs[nx]! - qx) < step / 16 && Math.abs(neighbor.ys[ny]! - qy) < step / 16) {
        return neighbor.heights[ny * neighbor.xs.length + nx]!;
      }
    }
    return heights[Math.max(0, Math.min(iy, ys.length - 1)) * xs.length + Math.max(0, Math.min(ix, xs.length - 1))]!;
  };
  const x0 = coordinate(xs, x), y0 = coordinate(ys, y);
  const dx = (lon - x0) / (coordinate(xs, x + 1) - x0);
  const dy = (lat - y0) / (coordinate(ys, y + 1) - y0);
  const below = interpolate(at(x, y), at(x + 1, y), dx);
  if (!dy) return below;
  return interpolate(below, interpolate(at(x, y + 1), at(x + 1, y + 1), dx), dy);
}

type Pieces = readonly ReliefData[];
const NO_PIECES: Pieces = [];
type SurfaceNode = { next: WeakMap<ReliefData, SurfaceNode>; surface?: ReliefSurface };
const surfaces = new WeakMap<Float32Array, SurfaceNode>();
const NO_BASE = new Float32Array();

export function createReliefSurface(base: ReliefData | null, pieces: Pieces = NO_PIECES): ReliefSurface {
  if (!base?.length && !pieces.some(({ length }) => length > 0)) return FLAT_RELIEF;
  const key = base?.positions ?? NO_BASE;
  let node = surfaces.get(key);
  if (!node) surfaces.set(key, node = { next: new WeakMap() });
  for (const piece of pieces) {
    let child: SurfaceNode | undefined = node.next.get(piece);
    if (!child) node.next.set(piece, child = { next: new WeakMap() });
    node = child;
  }
  if (node.surface) return node.surface;

  let tileGrids: (Grid | null)[] | undefined;
  let tileBounds: ReturnType<typeof samplingBounds>[] | undefined;
  let baseGrid: Grid | null | undefined;
  node.surface = {
    heightAt(lon, lat) {
      if (!Number.isFinite(lon + lat)) return 0;
      tileGrids ??= pieces.map(gridFor);
      const neighbors = tileGrids.length > 1 ? tileGrids : undefined;
      for (const grid of tileGrids) {
        const z = sample(grid, lon, lat, neighbors);
        if (Number.isFinite(z)) return z;
      }
      if (baseGrid === undefined) baseGrid = base ? gridFor(base) : null;
      const z = sample(baseGrid, lon, lat);
      return Number.isFinite(z) ? z : 0;
    },
    forBounds([west, south, east, north]) {
      if (pieces.length === 0) return this;
      tileBounds ??= pieces.map(samplingBounds);
      const covering = pieces.filter((_, i) => {
        const grid = tileBounds![i];
        if (!grid) return false;
        const reach = grid.step / 2;
        return grid.west - reach <= east && grid.east + reach >= west &&
          grid.south - reach <= north && grid.north + reach >= south;
      });
      return covering.length === pieces.length ? this : createReliefSurface(base, covering);
    },
  };
  return node.surface;
}
