// @vitest-environment node
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import proj4 from "proj4";
import { expect, test, vi } from "vitest";
import type { FloodReply, FloodRequest } from "./client";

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
    expect(reply.result.grid).toEqual(batchResult.grid);
  } finally {
    vi.unstubAllGlobals();
    rmSync(layer, { recursive: true, force: true });
  }
});
