import type { FloodData, FloodGrid } from "./result";
import type { Theme } from "../theme/themeStore";
import { tokens } from "../theme/tokens";

export type { FloodGrid } from "./result";

export const DEPTH_STOPS = [0.05, 0.1, 0.25, 0.5, 1] as const;
type LonLat = [number, number];
export type FloodQuad = [LonLat, LonLat, LonLat, LonLat];

async function floodProjection({ zone, south }: FloodGrid["crs"]) {
  const { default: proj4 } = await import("proj4");
  return proj4(`+proj=utm +zone=${zone}${south ? " +south" : ""} +datum=WGS84 +units=m`, "WGS84");
}

export async function floodBounds({ crs, origin, dx, dy, nx, ny }: FloodGrid): Promise<FloodQuad> {
  const projection = await floodProjection(crs);
  const { easting: west, northing: south } = origin;
  const east = west + nx * dx;
  const north = south + ny * dy;
  return [
    projection.forward<LonLat>([west, south]),
    projection.forward<LonLat>([west, north]),
    projection.forward<LonLat>([east, north]),
    projection.forward<LonLat>([east, south]),
  ];
}

export async function floodOutletMax({ result, maxH }: FloodData): Promise<number | undefined> {
  const outlet = result.points.find((point) => point.id === "outlet");
  // Flowsim exports a series only when the outlet projects onto an active catchment cell.
  if (!outlet?.series.length) return;
  const { crs, origin, dx, dy, nx, ny } = result.grid;
  const projection = await floodProjection(crs);
  const [east, north] = projection.inverse<LonLat>([outlet.lon, outlet.lat]);
  const col = Math.floor((east - origin.easting) / dx);
  const row = Math.floor((north - origin.northing) / dy);
  if (col < 0 || row < 0 || col >= nx || row >= ny) return;
  const depth = maxH[row * nx + col];
  if (Number.isFinite(depth)) return depth;
}

export function floodPixels(maxH: Float32Array, { nx, ny }: FloodGrid, theme: Theme) {
  if (maxH.length !== nx * ny) throw new Error("Flood depth raster does not match its grid");
  const palette = tokens.rainRamp[theme].map((hex) => Number.parseInt(hex.slice(1), 16));
  const data = new Uint8ClampedArray(nx * ny * 4);

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const depth = maxH[j * nx + i];
      // Compare with the cutoff as encoded in the Float32 side file.
      if (!Number.isFinite(depth) || depth < Math.fround(DEPTH_STOPS[0])) continue;
      let stop = 0;
      while (stop < DEPTH_STOPS.length - 1 && depth >= Math.fround(DEPTH_STOPS[stop + 1])) stop++;
      const offset = ((ny - 1 - j) * nx + i) * 4;
      const color = palette[stop];
      data[offset] = color >> 16;
      data[offset + 1] = (color >> 8) & 255;
      data[offset + 2] = color & 255;
      data[offset + 3] = 224;
    }
  }

  return { data, width: nx, height: ny };
}
