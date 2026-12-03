import type { FloodData } from "./result";
import type { FloodCatchment, FloodIndex, FloodStorms } from "./scenario";

export type FloodBackend = "cpu" | "gpu";
export interface FloodProgress {
  backend: FloodBackend;
  progress: number;
}

export interface FloodRunInput {
  index: FloodIndex;
  storms: FloodStorms;
  catchment: FloodCatchment;
  t: number;
  cn: string;
  dem: ArrayBuffer;
}

export type FloodRequest = { type: "run"; input: FloodRunInput } | { type: "cancel" };
export type FloodReply =
  | ({ type: "progress" } & FloodProgress)
  | ({ type: "result" } & FloodData)
  | { type: "cancelled" }
  | { type: "error"; message: string };

export async function runFlood(
  input: FloodRunInput, signal: AbortSignal, onProgress: (progress: FloodProgress) => void,
): Promise<FloodData> {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  return new Promise((resolve, reject) => {
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const close = () => {
      clearTimeout(deadline);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
    };
    const cancel = () => {
      // Let the worker abort the solver cooperatively. Terminate if it is stuck in GPU or DEM initialization.
      deadline = setTimeout(close, 1000);
      worker.postMessage({ type: "cancel" } satisfies FloodRequest);
      reject(signal.reason);
    };
    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessage = ({ data }: MessageEvent<FloodReply>) => {
      if (data.type === "progress") {
        if (!signal.aborted) onProgress(data);
        return;
      }
      close();
      if (data.type === "result" && !signal.aborted) resolve(data);
      else if (data.type === "error") reject(new Error(data.message));
      else reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    };
    worker.onerror = (event) => {
      close();
      reject(new Error(event.message));
    };
    try {
      worker.postMessage({ type: "run", input } satisfies FloodRequest, [input.dem]);
    } catch (error) {
      close();
      reject(error);
    }
  });
}
