/// <reference lib="webworker" />
import { initGpu, readSideFile, simulate, type SimulateOptions } from "@maggioniduffy/flowsim";
import type { FloodBackend, FloodReply, FloodRequest, FloodRunInput } from "./client";
import { buildFloodScenario, createFloodScenario, exportFloodResult } from "./scenario";

const scope = self as unknown as DedicatedWorkerGlobalScope;
let controller: AbortController | undefined;

function post(message: FloodReply, transfer: Transferable[] = []) {
  scope.postMessage(message, transfer);
}

async function run({ index, storms, catchment, t, cn, dem }: FloodRunInput, signal: AbortSignal) {
  const scenario = createFloodScenario(index, storms, catchment, t, cn);
  const { built, ...outlet } = await buildFloodScenario(scenario, async () => dem);
  signal.throwIfAborted();

  const options = (backend: FloodBackend): SimulateOptions => {
    let percent = -1;
    return {
      backend, signal, snapshotIntervalS: storms.step_s,
      onProgress: (time, until) => {
        const next = Math.floor(100 * time / until);
        if (next !== percent) {
          percent = next;
          post({ type: "progress", backend, progress: percent / 100 });
        }
      },
    };
  };

  async function tryGpu() {
    try {
      const gpu = await initGpu();
      if (!gpu.ok) return;
      try {
        signal.throwIfAborted();
        return await simulate(built, { ...options("gpu"), device: gpu.device });
      } finally {
        gpu.device.destroy();
      }
    } catch {
      signal.throwIfAborted();
    }
  }

  const gpuRun = await tryGpu();
  signal.throwIfAborted();
  const solved = gpuRun ?? await simulate(built, options("cpu"));
  signal.throwIfAborted();

  const exported = exportFloodResult(built, solved, outlet);
  const { schemaVersion, metadata, provenance, grid, points, verificationStatus, sources, envelopes,
    outletAdjustment, outletDrainSlope } = exported.json;
  const maxH = readSideFile(envelopes.maxH, exported.files.get(envelopes.maxH.path)!);
  post({
    type: "result",
    result: {
      schemaVersion, metadata, provenance, grid, points, verificationStatus, sources, maxH: envelopes.maxH,
      outletAdjustment, outletDrainSlope,
    },
    maxH,
  }, [maxH.buffer]);
}

scope.onmessage = ({ data }: MessageEvent<FloodRequest>) => {
  if (data.type === "cancel") {
    controller?.abort();
    return;
  }
  controller = new AbortController();
  const { signal } = controller;
  void run(data.input, signal).catch((error: unknown) => {
    if (signal.aborted) post({ type: "cancelled" });
    else post({ type: "error", message: error instanceof Error ? error.message : String(error) });
  });
};
