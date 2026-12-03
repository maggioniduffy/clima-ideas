// @vitest-environment node
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import proj4 from "proj4";
import { expect, test, vi } from "vitest";
import type { FloodReply, FloodRequest } from "./client";
import { createFloodScenario } from "./scenario";

test("batch lists the ranked workflow matrix before flood inputs exist and rejects unsafe arguments", () => {
  const layer = mkdtempSync(join(tmpdir(), "flowsim-plan-"));
  const list = (...args: string[]) => spawnSync(
    process.execPath, ["scripts/flowsim-batch.ts", layer, "--list", ...args], { encoding: "utf8", timeout: 5000 },
  );
  try {
    for (const file of ["peaks.json", "catchments.geojson"]) {
      cpSync(join("e2e/fixtures/processed/debris-catchments", file), join(layer, file));
    }
    const ranked = list("--top=1", "--ids=", "--t=10", "--cn=hsg-c");
    expect(ranked.status, ranked.stderr).toBe(0);
    expect(JSON.parse(ranked.stdout)).toEqual({ ids: ["0"], matrix: { include: [{ id: "0" }] } });
    const explicit = list("--ids=1,0,1", "--t=10");
    expect(JSON.parse(explicit.stdout).matrix.include).toEqual([{ id: "1" }, { id: "0" }]);
    for (const value of ["--ids=1,../0", "--t=10e0", "--cn=hsg-c\nextra=1"]) {
      const invalid = list(value);
      expect(invalid.status).toBe(1);
      expect(invalid.stderr).toContain("Invalid workflow selection");
      expect(invalid.stdout).toBe("");
    }
  } finally {
    rmSync(layer, { recursive: true, force: true });
  }
});

test("batch verifies and restores only complete matching runs from workflow artifacts", () => {
  const scratch = mkdtempSync(join(tmpdir(), "flowsim-artifacts-"));
  const layer = join(scratch, "layer");
  const artifacts = join(scratch, "artifacts");
  const summary = join(scratch, "summary.md");
  const stem = "1_T10_hsg-c";
  const run = (...args: string[]) => spawnSync(
    process.execPath, ["scripts/flowsim-batch.ts", layer, "--ids=1", "--t=10", ...args],
    { encoding: "utf8", timeout: 12_000, env: { ...process.env, GITHUB_STEP_SUMMARY: summary } },
  );
  try {
    cpSync("e2e/fixtures/processed/debris-catchments", layer, { recursive: true });
    const results = join(layer, "flood/results");
    rmSync(results, { recursive: true });
    const missing = run("--verify", "--artifacts", artifacts);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain(stem);
    expect(missing.stdout).not.toContain("running");
    expect(readFileSync(summary, "utf8")).toContain(stem);

    const simulated = run("--artifacts", artifacts);
    expect(simulated.status, simulated.stderr).toBe(0);
    const prior = join(artifacts, "flowsim-results-1-attempt-9");
    mkdirSync(artifacts);
    cpSync(results, prior, { recursive: true });
    rmSync(results, { recursive: true });
    const corrupt = join(artifacts, "flowsim-results-1-attempt-10");
    cpSync(prior, corrupt, { recursive: true });
    const binary = join(corrupt, stem + ".maxH.bin");
    const bytes = readFileSync(binary);
    bytes[0] ^= 1;
    writeFileSync(binary, bytes);
    const resumed = run("--artifacts", artifacts);
    expect(resumed.status, resumed.stderr).toBe(0);
    expect(resumed.stdout).toContain("skipped");
    expect(readFileSync(join(results, stem + ".maxH.bin"))).toEqual(readFileSync(join(prior, stem + ".maxH.bin")));
    rmSync(results, { recursive: true });

    const verified = run("--verify", "--artifacts", artifacts);
    expect(verified.status, verified.stderr).toBe(0);
    expect(verified.stdout).toContain("skipped");
    expect(readFileSync(join(layer, "flood/results.json"), "utf8")).toContain(stem);
    expect(readFileSync(join(layer, "manifest.json"), "utf8")).toContain("flood/results.json");
    expect(readFileSync(summary, "utf8")).toMatch(/\| 1 \| 10 \| hsg-c \| \d+\.\d+ s \|/);
    expect(run().stdout).toContain("skipped");

    rmSync(results, { recursive: true });
    const storms = join(layer, "flood/storms.json");
    writeFileSync(storms, readFileSync(storms, "utf8") + "\n");
    const stale = run("--verify", "--artifacts", artifacts);
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain(stem);
    expect(stale.stdout).not.toContain("running");
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 30_000);

test("batch selects the top catchment, resumes validated runs and records failures independently", () => {
  const layer = mkdtempSync(join(tmpdir(), "flowsim-batch-"));
  const manifest = join(layer, "manifest.json");
  const catalog = join(layer, "flood/results.json");
  const bin = join(layer, "flood/results/1_T10_hsg-c.maxH.bin");
  const json = join(layer, "flood/results/1_T10_hsg-c.json");
  const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
  const run = (...args: string[]) => spawnSync(
    process.execPath, ["scripts/flowsim-batch.ts", layer, ...args], { encoding: "utf8", timeout: 12_000 },
  );
  try {
    cpSync("e2e/fixtures/processed/debris-catchments", layer, { recursive: true });
    rmSync(catalog, { force: true });
    rmSync(join(layer, "flood/results"), { recursive: true, force: true });
    const initial = read(manifest);
    initial.files = initial.files.filter((name: string) => name !== "flood/results.json");
    writeFileSync(manifest, JSON.stringify(initial));
    const args = ["--top", "1", "--t", "10"];
    const first = run(...args);
    expect(first.status, first.stderr).toBe(1);
    expect(first.stderr).toContain("0_T10_hsg-c");

    const partial = run("--ids", "0,1", "--t", "10");
    expect(partial.status, partial.stderr).toBe(1);
    expect(partial.stderr).toContain("0_T10_hsg-c");
    expect(partial.stdout).toMatch(/1_T10_hsg-c.*\d+\.\d+ s/);
    expect(read(catalog)).toMatchObject({ version: 1, runs: [{ id: "1", t: 10, cn: "hsg-c" }] });
    expect(read(manifest)).toEqual({ ...initial, files: [...initial.files, "flood/results.json"] });
    const result = read(json);
    expect(result).not.toHaveProperty("snapshots");
    expect(readFileSync(bin).length).toBe(4 * result.grid.nx * result.grid.ny);
    const only = ["--ids", "1", "--t", "10"];
    expect(run(...only).stdout).toContain("skipped");

    writeFileSync(bin, Buffer.alloc(1));
    expect(run(...only).stdout).not.toContain("skipped");
    expect(readFileSync(bin).length).toBe(4 * result.grid.nx * result.grid.ny);
    const storm = join(layer, "flood/storms.json");
    writeFileSync(storm, Buffer.concat([readFileSync(storm), Buffer.from("\n")]));
    expect(run(...only).stdout).not.toContain("skipped");
    expect(run(...only).stdout).toContain("skipped");
    expect(read(manifest).files).toEqual([...initial.files, "flood/results.json"]);
  } finally {
    rmSync(layer, { recursive: true, force: true });
  }
}, 30_000);

test("batch and browser worker use the same adjusted outlet and result", async () => {
  const layer = mkdtempSync(join(tmpdir(), "flowsim-outlet-"));
  const read = (path: string) => JSON.parse(readFileSync(join(layer, path), "utf8"));
  const write = (path: string, data: unknown) => writeFileSync(join(layer, path), JSON.stringify(data));
  try {
    cpSync("e2e/fixtures/processed/debris-catchments", layer, { recursive: true });
    const index = { ...read("flood/index.json"), tail_s: 2 };
    const storms = {
      ...read(index.storms), duration_s: 4, step_s: 1,
      storms: { "10": { "hsg-c": { series: [{ t_s: 0, intensity_mm_h: 360 }], total_mm: 0.4, excess_mm: 0.4 } } },
    };
    const catchments = read("catchments.geojson");
    const catchment = catchments.features[1];
    const projection = proj4("WGS84", "+proj=utm +zone=19 +south +datum=WGS84 +units=m");
    const [outlet_lon, outlet_lat] = projection.inverse([496545, 5844115]);
    Object.assign(catchment.properties, { outlet_lon, outlet_lat });
    write("flood/index.json", index);
    write(index.storms, storms);
    write("catchments.geojson", catchments);
    const batch = spawnSync(
      process.execPath, ["scripts/flowsim-batch.ts", layer, "--ids", "1", "--t", "10"], { encoding: "utf8", timeout: 5000 },
    );
    expect(batch.status, batch.stderr).toBe(0);
    const batchResult = read("flood/results/1_T10_hsg-c.json");

    const worker: {
      onmessage?: (event: { data: FloodRequest }) => void;
      postMessage?: (message: FloodReply) => void;
    } = {};
    vi.stubGlobal("self", worker);
    await import("./worker");
    const reply = await new Promise<FloodReply>((resolve) => {
      worker.postMessage = (message) => {
        if (message.type === "result" || message.type === "error") resolve(message);
      };
      if (!worker.onmessage) throw new Error("Flood worker did not assign its message handler");
      worker.onmessage({
        data: { type: "run", input: {
          index, storms, catchment, t: 10, cn: "hsg-c",
          dem: Uint8Array.from(readFileSync(join(layer, "flood/dem/1.tif"))).buffer,
        } },
      });
    });
    if (reply.type !== "result") throw new Error(JSON.stringify(reply));
    expect(batchResult.outletAdjustment?.distance_m).toBeCloseTo(20);
    expect(reply.result.outletAdjustment).toEqual(batchResult.outletAdjustment);
    expect(reply.result.points).toEqual(batchResult.points);
    expect(batchResult.outletDrainSlope).toBe(0.01);
    expect(reply.result.outletDrainSlope).toBe(batchResult.outletDrainSlope);
    expect(Buffer.from(reply.maxH.buffer)).toEqual(readFileSync(join(layer, "flood/results/1_T10_hsg-c.maxH.bin")));
    expect(reply.result.grid).toEqual(batchResult.grid);
  } finally {
    vi.unstubAllGlobals();
    rmSync(layer, { recursive: true, force: true });
  }
});

test("flat-drain results are neither verified nor reused from disk or artifacts", () => {
  const scratch = mkdtempSync(join(tmpdir(), "flowsim-flat-drain-"));
  const layer = join(scratch, "layer");
  const artifacts = join(scratch, "artifacts");
  const stem = "1_T10_hsg-c";
  const results = join(layer, "flood/results");
  const resultFile = join(results, stem + ".json");
  const read = (path: string) => readFileSync(join(layer, path));
  const parse = (path: string) => JSON.parse(read(path).toString());
  const hash = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
  const run = (...args: string[]) => spawnSync(
    process.execPath, ["scripts/flowsim-batch.ts", layer, "--ids=1", "--t=10", "--cn=hsg-c", ...args],
    { encoding: "utf8", timeout: 12_000 },
  );
  try {
    cpSync("e2e/fixtures/processed/debris-catchments", layer, { recursive: true });
    const input = parse("flood/index.json");
    const feature = parse("catchments.geojson").features.find((f: { properties: { id: number } }) => f.properties.id === 1);
    const scenario = createFloodScenario(input, parse(input.storms), feature, 10, "hsg-c");
    const flatHash = hash(JSON.stringify([
      hash(read("flood/index.json")), hash(read(input.storms)), hash(read(scenario.terrain.dem.uri)), scenario,
    ]));
    const candidate = parse("flood/results/" + stem + ".json");
    // Keep all non-input fingerprints valid so only the old input identity can reject this pair.
    delete candidate.outletDrainSlope;
    candidate.metadata.inputsSha256 = flatHash;
    writeFileSync(resultFile, JSON.stringify(candidate));
    cpSync(results, join(artifacts, "flowsim-results-1-attempt-1"), { recursive: true });

    const localVerify = run("--verify");
    expect(localVerify.status, localVerify.stdout).toBe(1);
    expect(localVerify.stderr).toContain("Missing or invalid result");
    expect(localVerify.stdout).not.toMatch(/running|skipped/);
    const recomputed = run();
    expect(recomputed.status, recomputed.stderr).toBe(0);
    expect(recomputed.stdout).toMatch(/running[\s\S]+completed/);
    const updated = JSON.parse(readFileSync(resultFile, "utf8"));
    expect(updated.metadata.inputsSha256).not.toBe(flatHash);
    expect(updated.outletDrainSlope).toBe(0.01);

    rmSync(results, { recursive: true });
    const artifactVerify = run("--verify", "--artifacts", artifacts);
    expect(artifactVerify.status, artifactVerify.stdout).toBe(1);
    expect(artifactVerify.stderr).toContain("Missing or invalid result");
    expect(artifactVerify.stdout).not.toMatch(/running|skipped/);
    const artifactBatch = run("--artifacts", artifacts);
    expect(artifactBatch.status, artifactBatch.stderr).toBe(0);
    expect(artifactBatch.stdout).toMatch(/running[\s\S]+completed/);
    expect(JSON.parse(readFileSync(resultFile, "utf8")).metadata.inputsSha256).toBe(updated.metadata.inputsSha256);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 30_000);
