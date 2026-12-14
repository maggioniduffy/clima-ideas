import type { WebMercatorViewport } from "@deck.gl/core";
import { hillshade, RELIEF_EXAGGERATION, reliefSampleSpacing, type ReliefData } from "./reliefLayer";

export const RELIEF_TILE_INDEX = "tiles/index.json";
export const RELIEF_TILE_REST_MS = 150;
const CORE = 225;
const SIDE = CORE + 2;
const NODATA = -32768;
const LEVELS = {
  "1": { step: 1 / 225, span: 1 },
  "2": { step: 1 / 900, span: 0.25 },
} as const;

type LevelId = keyof typeof LEVELS;
type Point = [number, number];
export interface ReliefTile {
  col: number;
  row: number;
  file: string;
}
interface ReliefTileLevel {
  id: LevelId;
  step: number;
  span: number;
  files: ReadonlyMap<string, ReliefTile>;
}
interface ReliefTileIndex {
  origin: Point;
  levels: Record<LevelId, ReliefTileLevel>;
}
export interface ReliefTileSelection {
  level: ReliefTileLevel;
  pieces: ReliefTile[];
}
export interface ReliefTileView {
  viewport: WebMercatorViewport;
  right: number;
  top: number;
  bottom: number;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseLevel(value: unknown, id: LevelId): ReliefTileLevel | null {
  const { step, span } = LEVELS[id];
  if (!isObject(value) || value.id !== id || value.step !== step || value.span !== span ||
      typeof value.cols !== "number" || !Number.isSafeInteger(value.cols) || value.cols < 1 ||
      typeof value.rows !== "number" || !Number.isSafeInteger(value.rows) || value.rows < 1 ||
      !Array.isArray(value.files)) return null;
  const files = new Map<string, ReliefTile>();
  for (const file of value.files as unknown[]) {
    const match = typeof file === "string" && /^tiles\/([12])\/(0|[1-9]\d*)_(0|[1-9]\d*)\.bin$/.exec(file);
    if (!match || match[0] !== file || match[1] !== id || files.has(match[0])) return null;
    const [col, row] = [Number(match[2]), Number(match[3])];
    if (col >= value.cols || row >= value.rows) return null;
    files.set(match[0], { file: match[0], col, row });
  }
  return { id, step, span, files };
}

export function parseReliefTileIndex(value: unknown): ReliefTileIndex | null {
  if (!isObject(value) || value.version !== 1 || value.core !== CORE || value.border !== 1 || value.nodata !== NODATA ||
      !Array.isArray(value.origin) || value.origin.length !== 2 || !value.origin.every(Number.isFinite) ||
      !Array.isArray(value.levels) || value.levels.length !== 2) return null;
  const [west, north] = value.origin as Point;
  if (Math.abs(west) > 180 || Math.abs(north) > 85.051129) return null;
  const coarse = parseLevel(value.levels[0], "1");
  const fine = parseLevel(value.levels[1], "2");
  return coarse && fine ? { origin: [west, north], levels: { "1": coarse, "2": fine } } : null;
}

/** Test intersections in Mercator space, where the ground footprint has straight edges even at a bearing. */
export function selectReliefTileLevels(index: ReliefTileIndex, view: ReliefTileView): ReliefTileSelection[] {
  const { viewport, right, top, bottom } = view;
  if (viewport.zoom < 8.5 || right <= 0 || bottom <= top) return [];
  const corners = [[0, top], [right, top], [right, bottom], [0, bottom]].map((pixel) => viewport.unproject(pixel));
  const footprint = corners.map((point) => viewport.projectFlat(point));
  if (footprint.some((point) => !point.every(Number.isFinite))) return [];
  const longitudes = corners.map(([lon]) => lon!);
  const latitudes = corners.map(([, lat]) => lat!);
  const westEdge = Math.min(...longitudes);
  const eastEdge = Math.max(...longitudes);
  const southEdge = Math.min(...latitudes);
  const northEdge = Math.max(...latitudes);
  const axes: Point[] = [[1, 0], [0, 1], ...footprint.map((point, i): Point => {
    const next = footprint[(i + 1) % footprint.length]!;
    return [point[1] - next[1], next[0] - point[0]];
  })];
  const ranges = axes.map(([x, y]) => {
    const projections = footprint.map(([u, v]) => x * u + y * v);
    return { x, y, min: Math.min(...projections), max: Math.max(...projections) };
  });
  const [originWest, originNorth] = index.origin;
  const budget = viewport.width <= 640 ? 400_000 : 1_000_000;
  const levels = viewport.zoom >= 10.5 ? [index.levels["2"], index.levels["1"]] : [index.levels["1"], index.levels["2"]];
  const selections: ReliefTileSelection[] = [];
  for (const level of levels) {
    const pieces: ReliefTile[] = [];
    for (const piece of level.files.values()) {
      const west = originWest + piece.col * level.span;
      const north = originNorth - piece.row * level.span;
      if (west >= eastEdge || west + level.span <= westEdge || north <= southEdge || north - level.span >= northEdge) continue;
      const [left, upper] = viewport.projectFlat([west, north]);
      const [right, lower] = viewport.projectFlat([west + level.span, north - level.span]);
      const intersects = ranges.every(({ x, y, min, max }) =>
        x * (x >= 0 ? right : left) + y * (y >= 0 ? upper : lower) > min &&
        x * (x >= 0 ? left : right) + y * (y >= 0 ? lower : upper) < max,
      );
      if (intersects) pieces.push(piece);
      if (pieces.length * CORE * CORE > budget) break;
    }
    if (pieces.length * CORE * CORE <= budget) selections.push({ level, pieces });
    // A level 1 request that is over budget falls straight back to the base.
    else if (level.id === "1" && viewport.zoom < 10.5) return [];
  }
  return selections;
}

export function selectReliefTiles(index: ReliefTileIndex, view: ReliefTileView): ReliefTileSelection | null {
  return selectReliefTileLevels(index, view)[0] ?? null;
}

export function decodeReliefTile(
  buffer: ArrayBuffer,
  origin: Point,
  level: ReliefTileLevel,
  { col, row }: Pick<ReliefTile, "col" | "row">,
): ReliefData {
  if (buffer.byteLength !== SIDE * SIDE * 2) throw new Error("relief tile: invalid byte length");
  const bytes = new DataView(buffer);
  const at = (x: number, y: number) => bytes.getInt16(2 * (y * SIDE + x), true);
  const neighbor = (x: number, y: number, elevation: number) => {
    const value = at(x, y);
    return value === NODATA ? elevation : value;
  };
  let length = 0;
  for (let i = 1; i <= CORE; i++) {
    for (let j = 1; j <= CORE; j++) {
      if (at(j, i) !== NODATA) length++;
    }
  }

  const positions = new Float32Array(3 * length);
  const elevation = new Float32Array(length);
  const shade = new Float32Array(length);
  const { span, step } = level;
  const west = origin[0] + col * span;
  const north = origin[1] - row * span;
  let point = 0;
  for (let i = 1; i <= CORE; i++) {
    const lat = Math.fround(north - (i - 0.5) * step);
    const [dx, dy] = reliefSampleSpacing(step, lat);
    for (let j = 1; j <= CORE; j++) {
      const elev = at(j, i);
      if (elev === NODATA) continue;
      positions[3 * point] = west + (j - 0.5) * step;
      positions[3 * point + 1] = lat;
      positions[3 * point + 2] = elev * RELIEF_EXAGGERATION;
      elevation[point] = elev;
      shade[point] = hillshade(
        (neighbor(j + 1, i, elev) - neighbor(j - 1, i, elev)) / dx,
        (neighbor(j, i - 1, elev) - neighbor(j, i + 1, elev)) / dy,
      );
      point++;
    }
  }
  const tileGrid = { west: west + step / 2, south: north - (CORE - 0.5) * step, columns: CORE, rows: CORE };
  return { length, step, tileGrid, positions, elevation, shade, colorCache: {} };
}
