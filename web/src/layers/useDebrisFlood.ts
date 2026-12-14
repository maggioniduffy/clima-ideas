import { DrapedFloodLayer } from "./drapedLayers";
import { useEffect, useMemo, useRef, useState } from "react";
import { fetchLayerBinary, fetchLayerData, type LayerManifest } from "../api/client";
import { runFlood, type FloodProgress } from "../flowsim/client";
import { floodBounds, floodOutletMax, floodPixels, type FloodQuad } from "../flowsim/render";
import type { FloodData, FloodResult, FloodResultsIndex } from "../flowsim/result";
import type { FloodIndex, FloodStorms } from "../flowsim/scenario";
import { useTheme } from "../theme/themeStore";
import type { CatchmentFeature } from "./debrisCatchments";

const INDEX = "flood/index.json";
const RESULTS = "flood/results.json";

type ResultOutcome = {
  status: "result"; mode: "precomputed" | "live"; data: FloodData; bounds: FloodQuad; outletMaxH?: number;
};

type Outcome =
  | { status: "unavailable" | "loading" | "choose" | "ready" | "cancelled" | "failed" }
  | ({ status: "running" } & Partial<FloodProgress>)
  | ResultOutcome;

export type DebrisFloodState = { notes?: string[] } & (
  | { status: "unavailable" | "loading" | "choose" }
  | { status: "ready" | "cancelled"; run: () => void }
  | { status: "failed"; run?: () => void }
  | ({ status: "running"; cancel: () => void } & Partial<FloodProgress>)
  | { status: "result"; mode: "precomputed" | "live"; result: FloodResult; outletMaxH?: number; run?: () => void; liveFailed?: boolean }
);

type Catalog = { index: FloodIndex; results: FloodResultsIndex["runs"] };
type Selection = { layerId: string; catalog: Catalog; catchment: CatchmentFeature; t: number; cn: string };

export function useDebrisFlood(layer: LayerManifest | undefined, active: boolean, catchment: CatchmentFeature | null, t: number, cn: string | null) {
  const layerId = layer?.id;
  const hasIndex = active && !!layer?.files.includes(INDEX);
  const hasResults = !!layer?.files.includes(RESULTS);
  const catalogKey = hasIndex ? JSON.stringify([layerId, layer?.updated_at, hasResults]) : null;
  const [loaded, setLoaded] = useState<{ key: string; catalog?: Catalog | null; notes?: string[] }>();
  const [precomputed, setPrecomputed] = useState<{ selection: Selection; outcome: ResultOutcome | { status: "failed" } }>();
  const [view, setView] = useState<{ selection: Selection; outcome: Outcome }>();
  const pending = useRef<AbortController | null>(null);
  const theme = useTheme();

  useEffect(() => {
    if (!catalogKey || !layerId) return;
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      let notes: string[] | undefined;
      try {
        const index = await fetchLayerData<FloodIndex>(layerId, INDEX, signal);
        if (index.version !== 1) throw new Error("Unsupported flood data version");
        signal.throwIfAborted();
        notes = index.notes;
        setLoaded({ key: catalogKey, notes });
        const results = hasResults ? await fetchLayerData<FloodResultsIndex>(layerId, RESULTS, signal) : null;
        if (results && results.version !== 1) throw new Error("Unsupported flood data version");
        if (!signal.aborted) setLoaded({ key: catalogKey, notes, catalog: { index, results: results?.runs ?? [] } });
      } catch {
        if (!signal.aborted) setLoaded({ key: catalogKey, notes, catalog: null });
        controller.abort();
      }
    };
    void load();
    return () => controller.abort();
  }, [catalogKey, layerId, hasResults]);

  const current = catalogKey != null && loaded?.key === catalogKey ? loaded : undefined;
  const catalog = current?.catalog;
  const selection = useMemo<Selection | null>(() => (
    catalog && layerId && catchment && cn != null ? { catalog, layerId, catchment, t, cn } : null
  ), [catalog, layerId, catchment, t, cn]);
  const id = catchment ? String(catchment.properties.id) : null;
  const match = selection?.catalog.results.find((run) => run.id === id && Number(run.t) === t && run.cn === cn);
  const saved = precomputed?.selection === selection ? precomputed.outcome : undefined;
  const canRun = !!selection && id !== null && selection.catalog.index.ids.includes(id)
    && (!match || saved?.status === "result");

  useEffect(() => {
    if (selection && match) {
      const controller = new AbortController();
      const load = async () => {
        try {
          const [result, bytes, { readSideFile }] = await Promise.all([
            fetchLayerData<FloodResult>(selection.layerId, match.json, controller.signal),
            fetchLayerBinary(selection.layerId, match.maxh, controller.signal),
            import("@maggioniduffy/flowsim"),
          ]);
          if (controller.signal.aborted) return;
          if (result.schemaVersion !== 1 || result.maxH.path !== match.maxh
            || result.maxH.shape[0] !== result.grid.ny || result.maxH.shape[1] !== result.grid.nx) {
            throw new Error("Flood result and raster do not match");
          }
          const data = { result, maxH: readSideFile(result.maxH, bytes) };
          const [bounds, outletMaxH] = await Promise.all([floodBounds(result.grid), floodOutletMax(data)]);
          if (!controller.signal.aborted) setPrecomputed({
            selection, outcome: { status: "result", mode: "precomputed", data, bounds, outletMaxH },
          });
        } catch {
          if (!controller.signal.aborted) setPrecomputed({ selection, outcome: { status: "failed" } });
          controller.abort();
        }
      };
      void load();
      return () => controller.abort();
    }
  }, [selection, match]);

  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, [selection]);

  async function run() {
    if (!selection || !id || !canRun || pending.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    const { catalog: { index }, layerId, catchment, t, cn } = selection;
    const show = (outcome: Outcome) => {
      if (!signal.aborted) setView({ selection, outcome });
    };
    show({ status: "running" });
    try {
      const [storms, dem] = await Promise.all([
        fetchLayerData<FloodStorms>(layerId, index.storms, signal),
        fetchLayerBinary(layerId, index.dem.path.replace("{id}", id), signal),
      ]);
      signal.throwIfAborted();
      const data = await runFlood({ index, storms, catchment, t, cn, dem }, signal, (progress) => show({ ...progress, status: "running" }));
      signal.throwIfAborted();
      const [bounds, outletMaxH] = await Promise.all([floodBounds(data.result.grid), floodOutletMax(data)]);
      show({ status: "result", mode: "live", data, bounds, outletMaxH });
    } catch {
      show({ status: "failed" });
      controller.abort();
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  function cancel() {
    pending.current?.abort();
    pending.current = null;
    if (selection) setView({ selection, outcome: { status: "cancelled" } });
  }

  const live = view?.selection === selection ? view.outcome : undefined;
  const restoreSaved = saved?.status === "result" && (live?.status === "cancelled" || live?.status === "failed");
  const outcome: Outcome = (restoreSaved ? saved : live ?? saved)
    ?? (
      !hasIndex ? { status: "unavailable" }
      : catalog === undefined ? { status: "loading" }
      : catalog === null ? { status: "failed" }
      : !selection ? { status: "choose" }
      : match ? { status: "loading" }
      : canRun ? { status: "ready" }
      : { status: "unavailable" }
    );

  const overlay = outcome.status === "result" ? outcome : null;
  const deckLayer = useMemo(() => {
    if (!overlay) return null;
    const { data, width, height } = floodPixels(overlay.data.maxH, overlay.data.result.grid, theme);
    return new DrapedFloodLayer({
      id: "debris-flood",
      image: new ImageData(data, width, height),
      bounds: overlay.bounds,
      textureParameters: { minFilter: "nearest", magFilter: "nearest", mipmapFilter: "none" },
    });
  }, [overlay, theme]);

  let state: DebrisFloodState;
  if (outcome.status === "result") state = {
    status: "result", mode: outcome.mode, result: outcome.data.result, outletMaxH: outcome.outletMaxH,
    run: canRun ? run : undefined,
    liveFailed: restoreSaved && live?.status === "failed",
  };
  else if (outcome.status === "running") state = { ...outcome, cancel };
  else if (outcome.status === "ready" || outcome.status === "cancelled") state = { ...outcome, run };
  else if (outcome.status === "failed") state = { status: "failed", run: canRun ? run : undefined };
  else state = { status: outcome.status };
  return { state: { ...state, notes: current?.notes }, layer: deckLayer };
}
