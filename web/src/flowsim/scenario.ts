import {
  buildScenario, exportResult, validateScenario, type BuiltScenario, type Loader, type RunResult, type ScenarioV1,
} from "@maggioniduffy/flowsim";
import { es } from "../i18n/es.ts";
import type { FloodOutletAdjustment, FloodResult } from "./result.ts";

export const OUTLET_DRAIN_SLOPE = 0.01;
type OutletDetails = Pick<FloodResult, "outletAdjustment" | "outletDrainSlope">;

interface SourcePeriod {
  source: string;
  period: string;
}

export interface FloodIndex {
  version: 1;
  ids: string[];
  dem: { path: string; source: ScenarioV1["terrain"]["dem"]["source"] };
  catchment: SourcePeriod;
  manning: SourcePeriod & { n: number };
  cell_size_m: number;
  tail_s: number;
  storms: string;
  files: string[];
  notes: string[];
}

export interface FloodStorms extends SourcePeriod {
  version: 1;
  method: string;
  duration_s: number;
  step_s: number;
  storms: Record<string, Record<string, {
    series: ScenarioV1["storm"]["series"];
    total_mm: number;
    excess_mm: number;
  }>>;
}

export interface FloodCatchment {
  geometry: { type: "Polygon" | "MultiPolygon"; coordinates: unknown };
  properties: { id: string | number; outlet_lat: number; outlet_lon: number };
}

/** Build the same validated scenario in the offline batch runner and in the browser worker. */
export function createFloodScenario(
  index: FloodIndex, storms: FloodStorms, catchment: FloodCatchment, t: number | string, cn: string,
): ScenarioV1 {
  const { id, outlet_lat: lat, outlet_lon: lon } = catchment.properties;
  const storm = storms.storms[t]?.[cn];
  if (!storm) throw new Error(`Missing flood storm for T=${t}, CN=${cn}`);
  const checked = validateScenario({
    version: 1,
    name: es.debris.flood.scenario(String(id), Number(t), cn),
    terrain: {
      dem: { uri: index.dem.path.replace("{id}", String(id)), source: index.dem.source },
      catchment: catchment.geometry,
      catchmentSource: index.catchment.source,
      catchmentPeriod: index.catchment.period,
      cellSize: index.cell_size_m,
      outlet: { lat, lon },
    },
    manning: { kind: "constant", ...index.manning },
    storm: {
      version: 0, source: storms.source, period: storms.period, durationS: storms.duration_s,
      series: storm.series, returnPeriodYears: Number(t), verified: false,
    },
    output: { times_s: [0, storms.duration_s + index.tail_s], points: [{ id: "outlet", lat, lon }] },
  });
  if (!checked.ok) {
    const { path, message } = checked.errors[0];
    throw new Error(`${path}: ${message}`);
  }
  return checked.scenario;
}

export async function buildFloodScenario(
  scenario: ScenarioV1, load: Loader,
): Promise<{ built: BuiltScenario } & OutletDetails> {
  const result = await buildWithOutlet(scenario, load);
  const { state, terrain, outlet } = result.built;
  if (!outlet.path.length) return result;

  // flowsim lists inactive drain cells from the outlet's neighbor to the grid edge.
  const outletBed = state.z[outlet.index];
  const drop = OUTLET_DRAIN_SLOPE * terrain.grid.dx;
  for (const [offset, cell] of outlet.path.entries()) {
    const bed = outletBed - drop * (offset + 1);
    state.z[cell] = bed;
    terrain.z[cell] = bed;
  }
  return { ...result, outletDrainSlope: OUTLET_DRAIN_SLOPE };
}

/** Keep the published outlet whenever flowsim accepts its cell. */
async function buildWithOutlet(
  scenario: ScenarioV1, load: Loader,
): Promise<{ built: BuiltScenario; outletAdjustment?: FloodOutletAdjustment }> {
  try {
    return { built: await buildScenario(scenario, load) };
  } catch (error) {
    const published = scenario.terrain.outlet;
    if (!published || !(error instanceof RangeError) || error.message !== "Outlet must lie inside the catchment") {
      throw error;
    }

    // Use flowsim's own grid and active mask. The automatic outlet only opens cells outside that mask.
    const { terrain } = await buildScenario({ ...scenario, terrain: { ...scenario.terrain, outlet: undefined } }, load);
    const { grid: { nx, dx, dy }, crs, origin, active } = terrain;
    const { default: proj4 } = await import("proj4");
    const projection = proj4("WGS84", `+proj=utm +zone=${crs.zone}${crs.south ? " +south" : ""} +datum=WGS84 +units=m`);
    const [east, north] = projection.forward([published.lon, published.lat]);
    const limit = Math.hypot(dx, dy);
    let nearest: { east: number; north: number; distance: number } | undefined;
    // Keep the first cell in south-to-north, west-to-east order for ties at projection precision.
    for (let i = 0; i < active.length; i++) {
      if (!active[i]) continue;
      const cellEast = origin.easting + (i % nx + 0.5) * dx;
      const cellNorth = origin.northing + (Math.floor(i / nx) + 0.5) * dy;
      const distance = Math.hypot(east - cellEast, north - cellNorth);
      if (distance > limit || (nearest && distance >= nearest.distance - 1e-8)) continue;
      nearest = { east: cellEast, north: cellNorth, distance };
    }
    if (!nearest) throw error;

    const [lon, lat] = projection.inverse([nearest.east, nearest.north]);
    const used = { lat, lon };
    const built = await buildScenario({
      ...scenario,
      terrain: { ...scenario.terrain, outlet: used },
      output: {
        ...scenario.output,
        points: scenario.output.points.map((point) => point.id === "outlet" ? { ...point, ...used } : point),
      },
    }, load);
    return { built, outletAdjustment: { published, used, distance_m: nearest.distance } };
  }
}

export function exportFloodResult(built: BuiltScenario, run: RunResult, outlet: OutletDetails = {}) {
  // flowsim opens a numerical drain to the grid edge. Its cells are outside the catchment.
  const maxH = run.envelope.maxH.map((depth, i) => built.terrain.active[i] ? depth : 0);
  const exported = exportResult(built, { ...run, envelope: { ...run.envelope, maxH } }, {
    solverVersion: "0.1.0",
    commit: es.debris.flood.unverified,
    verificationReport: { schemaVersion: 1, commitSha: es.debris.flood.unverified },
  });
  return { ...exported, json: { ...exported.json, ...outlet } };
}
