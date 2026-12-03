import { exportResult, validateScenario, type BuiltScenario, type RunResult, type ScenarioV1 } from "@maggioniduffy/flowsim";
import { es } from "../i18n/es.ts";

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

export function exportFloodResult(built: BuiltScenario, run: RunResult) {
  // flowsim opens a numerical drain to the grid edge. Its cells are outside the catchment.
  const maxH = run.envelope.maxH.map((depth, i) => built.terrain.active[i] ? depth : 0);
  return exportResult(built, { ...run, envelope: { ...run.envelope, maxH } }, {
    solverVersion: "0.1.0",
    commit: es.debris.flood.unverified,
    verificationReport: { schemaVersion: 1, commitSha: es.debris.flood.unverified },
  });
}
