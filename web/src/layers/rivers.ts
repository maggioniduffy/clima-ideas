import { useEffect, useState } from "react";
import { COVER_BOX } from "../app/mapCamera";
import type { Theme } from "../theme/themeStore";
import { tokens } from "../theme/tokens";
import type { LonLat } from "./referenceLayers";
import type { ReliefData } from "./reliefLayer";

const RIVERS_URL = "/geo/rivers.geojson";
export const IGN_SOURCE_URL = "https://www.ign.gob.ar/NuestrasActividades/InformacionGeoespacial/CapasSIG";
export const NATURAL_EARTH_RIVERS_URL = "https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-rivers-lake-centerlines/";

export interface River {
  name?: string;
  width: 1 | 2 | 3;
  path: LonLat[];
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const [west, south, east, north] = COVER_BOX;
const isPosition = (value: unknown): value is LonLat => Array.isArray(value) && value.length === 2 &&
  Number.isFinite(value[0]) && Number.isFinite(value[1]) &&
  value[0] >= west && value[0] <= east && value[1] >= south && value[1] <= north;

export function parseRivers(value: unknown): River[] | null {
  if (!isObject(value) || value.type !== "FeatureCollection" || !Array.isArray(value.features)) return null;
  const rivers: River[] = [];
  for (const feature of value.features as unknown[]) {
    if (!isObject(feature) || feature.type !== "Feature" ||
        !isObject(feature.properties) || !isObject(feature.geometry)) return null;
    const { name, width } = feature.properties;
    const { type, coordinates } = feature.geometry;
    if ((width !== 1 && width !== 2 && width !== 3) || (name !== undefined && typeof name !== "string")) return null;
    const paths = type === "LineString" ? [coordinates] : type === "MultiLineString" ? coordinates : null;
    if (!Array.isArray(paths) || paths.length === 0) return null;
    for (const path of paths as unknown[]) {
      if (!Array.isArray(path) || path.length < 2 || !path.every(isPosition)) return null;
      rivers.push({ name, width, path });
    }
  }
  return rivers;
}

export function useRivers(): River[] | null {
  const [rivers, setRivers] = useState<River[] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(RIVERS_URL, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((json) => {
        if (!controller.signal.aborted) setRivers(parseRivers(json));
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return rivers;
}

export function riverColor(theme: Theme): [number, number, number] {
  const color = tokens[theme].river;
  return [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];
}

export const riverMaskDistance = (step: number, width: River["width"]) => step * (0.5 + (width - 1) * 0.09);

/** Walk each segment's padded grid bounds, measuring distance against the actual relief coordinates. */
export function buildRiverMask(
  { positions, length, step }: Pick<ReliefData, "positions" | "length" | "step">,
  rivers: readonly River[],
): Uint8Array {
  const mask = new Uint8Array(length);
  if (!length || !rivers.length) return mask;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < length; i++) {
    const x = positions[3 * i]!;
    const y = positions[3 * i + 1]!;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }

  const nx = Math.round((maxX - minX) / step) + 1;
  const ny = Math.round((maxY - minY) / step) + 1;
  const pointByCell = new Uint32Array(nx * ny);
  for (let i = 0; i < length; i++) {
    const x = Math.round((positions[3 * i]! - minX) / step);
    const y = Math.round((positions[3 * i + 1]! - minY) / step);
    pointByCell[y * nx + x] = i + 1;
  }

  for (const { path, width } of rivers) {
    const radius = riverMaskDistance(step, width);
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1]!;
      const [bx, by] = path[i]!;
      const dx = bx - ax;
      const dy = by - ay;
      const squaredLength = dx * dx + dy * dy;
      // Round bounds outward to account for Float32 rounding of grid positions.
      const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - radius - minX) / step));
      const y0 = Math.max(0, Math.floor((Math.min(ay, by) - radius - minY) / step));
      const x1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + radius - minX) / step));
      const y1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by) + radius - minY) / step));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const point = pointByCell[y * nx + x]! - 1;
          if (point < 0 || mask[point]) continue;
          const px = positions[3 * point]! - ax;
          const py = positions[3 * point + 1]! - ay;
          const t = squaredLength ? Math.min(1, Math.max(0, (px * dx + py * dy) / squaredLength)) : 0;
          const ex = px - t * dx;
          const ey = py - t * dy;
          if (ex * ex + ey * ey <= radius * radius) mask[point] = 1;
        }
      }
    }
  }
  return mask;
}
