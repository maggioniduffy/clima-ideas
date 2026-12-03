import { simulate } from "@maggioniduffy/flowsim";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { parseArgs, promisify } from "node:util";
import type { FloodResult, FloodResultsIndex } from "../src/flowsim/result.ts";
import { buildFloodScenario, createFloodScenario, exportFloodResult, OUTLET_DRAIN_SLOPE, type FloodIndex, type FloodStorms } from "../src/flowsim/scenario.ts";
import type { CatchmentCollection, DebrisPeaks } from "../src/layers/debrisCatchments.ts";

const INPUT_INDEX = "flood/index.json";
const RESULTS_INDEX = "flood/results.json";
const USAGE = `Usage: flowsim:batch LAYER_DIR [--ids 184,185] [--top 20] [--t all|10,25] [--cn hsg-c]
                     [--backend cpu] [--max-temp 85] [--list | --verify] [--artifacts DIR]
  --list           Print the selected IDs and GitHub Actions matrix without reading flood inputs.
  --verify         Rebuild the catalog only if all selected results pass validation. Never simulate.
  --artifacts DIR  Restore validated result pairs from downloaded workflow artifacts before running.
                   Record elapsed time for new simulations.`;

type Entry = FloodResultsIndex["runs"][number];
type BatchResult = FloodResult & {
  metadata: FloodResult["metadata"] & { inputsSha256: string; maxHSha256: string; runtimeSeconds?: number };
};

function sha256(bytes: Uint8Array | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

function commaList(value: string) {
  return [...new Set(value.split(",").map((part) => part.trim()))];
}

function entry(id: string, t: string | number, cn: string): Entry {
  if (!/^\d+$/.test(id) || !/^\d+(?:\.\d+)?$/.test(String(t)) || !/^[\w-]+$/.test(cn)) {
    throw new Error(`Invalid run identifier: ${id}, T=${t}, CN=${cn}`);
  }
  const path = `flood/results/${id}_T${t}_${cn}`;
  return { id, t: Number(t), cn, json: `${path}.json`, maxh: `${path}.maxH.bin` };
}

function selectJobs(
  peaks: DebrisPeaks, catchments: CatchmentCollection, top: number,
  { cn: requestedCn, ids: requestedIds, t }: { cn?: string; ids?: string; t: string },
) {
  const cn = requestedCn ?? (peaks.cn.scenarios.find((scenario) => scenario.central) ?? peaks.cn.scenarios[0])?.id;
  if (!cn || !peaks.cn.scenarios.some((scenario) => scenario.id === cn)) throw new Error(`Unknown CN scenario: ${cn}`);
  const periods = t === "all" ? peaks.return_periods : commaList(t).map(Number);
  if (!periods.length || periods.some((period) => !peaks.return_periods.includes(period))) throw new Error(`Unknown return period: ${t}`);

  const ids = requestedIds == null ? (() => {
    const rankCn = peaks.cn.scenarios.find((scenario) => scenario.cn === 85)?.id;
    const periodIndex = peaks.return_periods.indexOf(10);
    if (!rankCn || periodIndex === -1) throw new Error("Ranking requires T 10 and CN 85");
    return catchments.features.flatMap(({ properties }) => {
      const { id, planar_flow, overlaps_id } = properties;
      const peak = peaks.catchments[String(id)]?.peak_m3s[rankCn]?.[periodIndex];
      return !planar_flow && overlaps_id == null && Number.isFinite(peak) ? [{ id, peak }] : [];
    }).sort((a, b) => b.peak - a.peak || a.id - b.id).slice(0, top).map(({ id }) => String(id));
  })() : commaList(requestedIds);
  const jobs = ids.flatMap((id) => [...new Set(periods)].map((period) => entry(id, period, cn)));
  if (!jobs.length) throw new Error("No catchments selected");
  return { ids, jobs };
}

async function atomicWrite(path: string, data: string | Uint8Array) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, data, { flag: "wx" });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function artifactDirectories(root: string | undefined) {
  if (root == null) return [];
  try {
    const items = await readdir(root, { withFileTypes: true });
    const artifacts = items.flatMap((item) => {
      const match = /^flowsim-results-(\d+)-attempt-(\d+)$/.exec(item.name);
      return item.isDirectory() && match
        ? [{ dir: resolve(root, item.name), id: match[1], attempt: Number(match[2]) }]
        : [];
    });
    return artifacts.sort((a, b) => b.attempt - a.attempt);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return [];
  }
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function temperatureGate(limit: number) {
  let enabled = true;
  return async () => {
    if (!enabled) return;
    try {
      const readTemperature = async () => {
        const { stdout } = await promisify(execFile)("sensors", { timeout: 5000 });
        const match = stdout.match(/^Tctl:\s*([+-]?\d+(?:\.\d+)?)\s*°C/m);
        if (!match) throw new Error("Tctl unavailable");
        return Number(match[1]);
      };
      let temperature = await readTemperature();
      if (temperature <= limit) return;
      console.log(`Tctl ${temperature} °C, waiting until below 75 °C.`);
      do {
        await setTimeout(5000);
        temperature = await readTemperature();
      } while (temperature >= 75);
    } catch (error) {
      enabled = false;
      console.warn(`Temperature check unavailable (${describe(error)}); continuing.`);
    }
  };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ids: { type: "string" },
      top: { type: "string", default: "20" },
      t: { type: "string", default: "all" },
      cn: { type: "string" },
      backend: { type: "string", default: "cpu" },
      "max-temp": { type: "string" },
      list: { type: "boolean" },
      verify: { type: "boolean" },
      artifacts: { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const top = Number(values.top);
  const maxTemp = values["max-temp"] == null ? undefined : Number(values["max-temp"]);
  if (positionals.length !== 1 || values.backend !== "cpu" || !Number.isSafeInteger(top) || top < 1
    || (values.list && (values.verify || values.artifacts != null))
    || (maxTemp != null && (!Number.isFinite(maxTemp) || maxTemp <= 0))) {
    throw new Error(USAGE);
  }
  const requestedIds = values.list && values.ids === "" ? undefined : values.ids;
  if (values.list && (
    (requestedIds != null && !/^\d+(?:,\d+)*$/.test(requestedIds))
    || !/^(?:all|\d+(?:\.\d+)?(?:,\d+(?:\.\d+)?)*)$/.test(values.t)
    || (values.cn != null && !/^[a-zA-Z0-9_-]+$/.test(values.cn))
  )) throw new Error("Invalid workflow selection. Use comma-separated IDs or periods, 'all' for periods and a CN scenario ID.");

  const root = resolve(positionals[0]);
  const path = (name: string) => resolve(root, name);
  const read = (name: string) => readFile(path(name));
  const readJson = async <T,>(name: string): Promise<T> => JSON.parse((await read(name)).toString("utf8"));
  const writeJson = (name: string, value: unknown) => atomicWrite(path(name), JSON.stringify(value) + "\n");
  const layer = [
    readJson<DebrisPeaks>("peaks.json"),
    readJson<CatchmentCollection>("catchments.geojson"),
  ] as const;
  const selection = { ids: requestedIds, t: values.t, cn: values.cn };
  if (values.list) {
    const [peaks, catchments] = await Promise.all(layer);
    const { ids } = selectJobs(peaks, catchments, top, selection);
    if (ids.length > 256) throw new Error("GitHub Actions supports at most 256 catchments per workflow run");
    console.log(JSON.stringify({ ids, matrix: { include: ids.map((id) => ({ id })) } }));
    return;
  }

  const [manifest, peaks, catchments, inputBytes, artifacts] = await Promise.all([
    readJson<{ files: string[] }>("manifest.json"),
    ...layer,
    read(INPUT_INDEX),
    artifactDirectories(values.artifacts),
  ]);
  const input: FloodIndex = JSON.parse(inputBytes.toString("utf8"));
  if (input.version !== 1) throw new Error("Unsupported flood input index version");
  const stormBytes = await read(input.storms);
  const storms: FloodStorms = JSON.parse(stormBytes.toString("utf8"));
  if (storms.version !== 1) throw new Error("Unsupported flood storms version");
  const inputHash = sha256(inputBytes);
  const stormHash = sha256(stormBytes);
  const byId = new Map(catchments.features.map((feature) => [String(feature.properties.id), feature]));
  const { jobs } = selectJobs(peaks, catchments, top, selection);

  async function runInputs(job: Entry) {
    const feature = byId.get(job.id);
    if (!feature || !input.ids.includes(job.id)) throw new Error(`No flood inputs for catchment ${job.id}`);
    const scenario = createFloodScenario(input, storms, feature, job.t, job.cn);
    const dem = await read(scenario.terrain.dem.uri);
    const inputsSha256 = sha256(JSON.stringify([inputHash, stormHash, sha256(dem), scenario, { outletDrainSlope: OUTLET_DRAIN_SLOPE }]));
    return { scenario, dem, inputsSha256 };
  }

  async function reusable(job: Entry, inputsSha256: string, artifactDir?: string) {
    try {
      const from = (name: string) => artifactDir == null ? read(name) : readFile(resolve(artifactDir, basename(name)));
      const [json, bytes] = await Promise.all([from(job.json), from(job.maxh)]);
      const result: BatchResult = JSON.parse(json.toString("utf8"));
      const { grid, maxH, metadata } = result;
      const valid = result.schemaVersion === 1 && metadata.backend === "cpu" && metadata.inputsSha256 === inputsSha256
        && maxH.path === job.maxh && maxH.dtype === "float32" && maxH.byteOrder === "little" && maxH.units === "m"
        && Number.isSafeInteger(grid.nx) && grid.nx > 0 && Number.isSafeInteger(grid.ny) && grid.ny > 0
        && maxH.shape[0] === grid.ny && maxH.shape[1] === grid.nx
        && bytes.length === 4 * grid.nx * grid.ny && sha256(bytes) === metadata.maxHSha256
        && Array.isArray(result.points) && Array.isArray(result.provenance)
        && typeof result.verificationStatus === "string" && !!result.sources;
      return valid ? { json, bytes, runtimeSeconds: metadata.runtimeSeconds } : undefined;
    } catch {
      return undefined;
    }
  }

  async function restore(job: Entry, inputsSha256: string) {
    const dirs = artifacts.filter(({ id }) => id === job.id).map(({ dir }) => dir);
    // download-artifact extracts a single match directly into the requested directory.
    if (values.artifacts != null) dirs.push(values.artifacts);
    for (const dir of dirs) {
      const result = await reusable(job, inputsSha256, dir);
      if (result) {
        await atomicWrite(path(job.maxh), result.bytes);
        await atomicWrite(path(job.json), result.json);
        return result;
      }
    }
  }

  await mkdir(dirname(path(jobs[0].json)), { recursive: true });
  const runs = new Map<string, Entry>();
  let prior: Entry[] = [];
  if (!values.verify) {
    try {
      const existing = await readJson<FloodResultsIndex>(RESULTS_INDEX);
      if (existing.version === 1 && Array.isArray(existing.runs)) prior = existing.runs;
    } catch (error) {
      if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  for (const row of prior) {
    try {
      const job = entry(row.id, row.t, row.cn);
      const { inputsSha256 } = await runInputs(job);
      if (await reusable(job, inputsSha256)) runs.set(job.json, job);
    } catch {
      // Keep only entries with matching local inputs and side files.
    }
  }

  const writeCatalog = async () => {
    const entries = [...runs.values()];
    await writeJson(RESULTS_INDEX, { version: 1, runs: entries, files: entries.flatMap(({ json, maxh }) => [json, maxh]) });
    const first = manifest.files.indexOf(RESULTS_INDEX);
    if (first === -1 || manifest.files.lastIndexOf(RESULTS_INDEX) !== first) {
      manifest.files = first === -1 ? [...manifest.files, RESULTS_INDEX]
        : manifest.files.filter((file, i) => file !== RESULTS_INDEX || i === first);
      await writeJson("manifest.json", manifest);
    }
  };
  const waitForTemperature = maxTemp == null ? undefined : temperatureGate(maxTemp);
  const failures: string[] = [];
  const timings: string[] = [];
  for (const [i, job] of jobs.entries()) {
    await waitForTemperature?.();
    const progress = `[${i + 1}/${jobs.length}] ${job.id}_T${job.t}_${job.cn}`;
    const started = performance.now();
    const elapsed = () => ((performance.now() - started) / 1000).toFixed(2);
    try {
      const { scenario, dem, inputsSha256 } = await runInputs(job);
      const existing = await reusable(job, inputsSha256) ?? await restore(job, inputsSha256);
      if (existing) {
        console.log(`${progress} skipped (${elapsed()} s)`);
        if (values.verify) {
          const seconds = existing.runtimeSeconds;
          const time = typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0
            ? `${seconds.toFixed(2)} s` : "sin verificar";
          timings.push(`| ${job.id} | ${job.t} | ${job.cn} | ${time} |`);
        }
      } else if (values.verify) {
        throw new Error("Missing or invalid result");
      } else {
        console.log(`${progress} running`);
        const demBytes = new Uint8Array(dem).buffer;
        const { built, ...outlet } = await buildFloodScenario(scenario, async () => demBytes);
        const run = await simulate(built, { backend: "cpu", snapshotIntervalS: storms.step_s });
        const exported = exportFloodResult(built, run, outlet);
        const { schemaVersion, metadata, provenance, grid, points, verificationStatus, sources, envelopes,
          outletAdjustment, outletDrainSlope } = exported.json;
        const maxH = { ...envelopes.maxH, path: job.maxh };
        const bytes = new Uint8Array(exported.files.get(envelopes.maxH.path)!);
        const result: BatchResult = {
          schemaVersion, provenance, grid, points, verificationStatus, sources, maxH, outletAdjustment, outletDrainSlope,
          metadata: { ...metadata, inputsSha256, maxHSha256: sha256(bytes) },
        };
        if (values.artifacts != null) result.metadata.runtimeSeconds = Number(elapsed());
        await atomicWrite(path(job.maxh), bytes);
        await writeJson(job.json, result);
        console.log(`${progress} completed (${elapsed()} s)`);
      }
      runs.set(job.json, job);
    } catch (error) {
      runs.delete(job.json);
      const failure = `${progress} failed (${elapsed()} s): ${describe(error)}`;
      console.error(failure);
      failures.push(failure);
    }
    if (!values.verify) await writeCatalog();
  }
  if (values.verify) {
    if (!failures.length) await writeCatalog();
    if (process.env.GITHUB_STEP_SUMMARY) {
      await appendFile(process.env.GITHUB_STEP_SUMMARY, [
        "### Resultados de flowsim", "", `Verificados: ${timings.length}/${jobs.length}`, "",
        "| Cuenca | Período de retorno (años) | Escenario CN | Tiempo |", "| --- | --- | --- | --- |", ...timings, "",
        "### Simulaciones faltantes o inválidas", "",
        ...(failures.length ? jobs.filter((job) => !runs.has(job.json)).map((job) => `- \`${basename(job.json, ".json")}\``) : ["Ninguna."]),
        "",
      ].join("\n"));
    }
  }
  if (failures.length) {
    console.error(`\nFailed runs (${failures.length}):\n${failures.join("\n")}`);
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(describe(error));
  process.exitCode = 1;
});
