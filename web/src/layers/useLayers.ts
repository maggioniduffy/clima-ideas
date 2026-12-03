import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Layer } from "@deck.gl/core";
import { fetchLayerBinary, fetchLayerData, fetchLayers, type LayerManifest, type PointFeature } from "../api/client";
import { buildPointsLayer } from "./pointsLayer";
import { buildRiverMask, type River } from "./rivers";
import { useTheme } from "../theme/themeStore";
import { buildReliefLayer, parseRelief, RELIEF_STEP, type ReliefData } from "./reliefLayer";

/** Grid step (degrees) from the layer's `*.meta.json` (field `step`); RELIEF_STEP when absent or unreadable. */
async function fetchReliefStep(id: string, layer: LayerManifest): Promise<number> {
  const meta = layer.files.find((f) => f.endsWith(".meta.json"));
  if (!meta) return RELIEF_STEP;
  try {
    const step = (JSON.parse(new TextDecoder().decode(await fetchLayerBinary(id, meta))) as { step?: unknown }).step;
    return typeof step === "number" && step > 0 ? step : RELIEF_STEP;
  } catch {
    return RELIEF_STEP;
  }
}

/** Binary point-cloud layers: kind "points" whose manifest lists a .bin file. */
const binaryFile = (l: LayerManifest) => (l.kind === "points" ? l.files.find((f) => f.endsWith(".bin")) : undefined);

/** Relief layers (a points layer that ships a .bin): not in the layer menu; the map background control owns them. */
export const isReliefLayer = (l: LayerManifest): boolean => !!binaryFile(l);

/** Layer catalogue + activation + selection state for the viewer shell. */
export function useLayers(rivers: readonly River[] | null = null) {
  const [layers, setLayers] = useState<LayerManifest[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [activeIds, setActiveIds] = useState<ReadonlySet<string>>(new Set());
  const [data, setData] = useState<Record<string, PointFeature[]>>({});
  const [failedPoints, setFailedPoints] = useState<ReadonlySet<string>>(new Set());
  const requests = useRef(new Map<string, Promise<void>>());
  const [rawReliefs, setReliefs] = useState<Record<string, ReliefData>>({});
  const reliefs = useMemo(() => {
    if (!rivers?.length) return rawReliefs;
    return Object.fromEntries(Object.entries(rawReliefs).map(([id, relief]) => [
      id,
      { ...relief, riverMask: buildRiverMask(relief, rivers), colorCache: {} },
    ]));
  }, [rivers, rawReliefs]);
  const theme = useTheme();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchLayers()
      .then((l) => {
        if (cancelled) return;
        setLayers(l);
        setActiveIds((prev) => new Set([...prev, ...l.filter(isReliefLayer).map((r) => r.id)])); // relief starts on
        setStatus("ready");
      })
      .catch(() => !cancelled && setStatus("error"));
    return () => {
      cancelled = true;
    };
  }, []);

  // Relief layers turn on by themselves once the catalogue is in (the background control hides them again).
  useEffect(() => {
    const found = layers.filter(isReliefLayer);
    if (found.length === 0) return;
    let cancelled = false;
    for (const l of found) {
      Promise.all([fetchLayerBinary(l.id, binaryFile(l)!), fetchReliefStep(l.id, l)])
        .then(([b, step]) => !cancelled && setReliefs((prev) => ({ ...prev, [l.id]: parseRelief(b, step) })))
        .catch(() => !cancelled && setActiveIds((prev) => new Set([...prev].filter((x) => x !== l.id))));
    }
    return () => {
      cancelled = true;
    };
  }, [layers]);

  const loadLayer = useCallback((id: string) => {
    const pending = requests.current.get(id);
    if (pending) return pending;
    const layer = layers.find((l) => l.id === id);
    const bin = layer && binaryFile(layer);
    let request: Promise<void>;
    if (bin && !reliefs[id]) {
      request = Promise.all([fetchLayerBinary(id, bin), fetchReliefStep(id, layer)])
        .then(([bytes, step]) => setReliefs((prev) => ({ ...prev, [id]: parseRelief(bytes, step) })));
    } else if (layer?.kind === "points" && !bin && !data[id]) {
      setFailedPoints((prev) => prev.has(id) ? new Set([...prev].filter((key) => key !== id)) : prev);
      request = fetchLayerData(id)
        .then((points) => setData((prev) => ({ ...prev, [id]: points })))
        .catch((error: unknown) => {
          setFailedPoints((prev) => new Set([...prev, id]));
          throw error;
        });
    } else {
      return Promise.resolve();
    }
    const tracked = request.finally(() => requests.current.delete(id));
    requests.current.set(id, tracked);
    return tracked;
  }, [layers, reliefs, data]);

  const toggle = useCallback(
    (id: string) => {
      const turnOn = !activeIds.has(id);
      setActiveIds((prev) => {
        const next = new Set(prev);
        if (turnOn) next.add(id);
        else next.delete(id);
        return next;
      });
      if (turnOn) {
        setSelectedId(id);
        void loadLayer(id).catch(() => setActiveIds((prev) => new Set([...prev].filter((key) => key !== id))));
      }
    },
    [activeIds, loadLayer],
  );

  const setSelection = useCallback((ids: ReadonlySet<string>, id: string | null, point: string | null) => {
    const reliefIds = new Set(layers.filter(isReliefLayer).map((layer) => layer.id));
    setActiveIds((prev) => new Set([
      ...[...prev].filter((key) => reliefIds.has(key)),
      ...[...ids].filter((key) => !reliefIds.has(key)),
    ]));
    setSelectedId(id);
    setSelectedPointId(point);
    for (const key of ids) {
      if (!reliefIds.has(key)) void loadLayer(key).catch(() => undefined);
    }
  }, [layers, loadLayer]);

  const select = useCallback((id: string) => {
    setSelectedId(id);
    setSelectedPointId(null);
  }, []);

  const pickPoint = useCallback((layerId: string, f: PointFeature) => {
    setSelectedId(layerId);
    setSelectedPointId(f.id);
  }, []);

  const deckLayers = useMemo(
    () =>
      layers
        .filter((l) => activeIds.has(l.id))
        .sort((a, b) => Number(!!reliefs[b.id]) - Number(!!reliefs[a.id])) // terrain at the bottom
        .flatMap((l): Layer[] => {
          if (reliefs[l.id]) return [buildReliefLayer(l.id, reliefs[l.id]!, theme)];
          if (l.kind === "points" && data[l.id])
            return [
              buildPointsLayer(l.id, data[l.id]!, selectedId === l.id ? selectedPointId : null, theme, (f) =>
                pickPoint(l.id, f),
              ),
            ];
          return [];
        }),
    [layers, activeIds, data, reliefs, theme, selectedId, selectedPointId, pickPoint],
  );

  const reliefId = layers.find((l) => activeIds.has(l.id) && reliefs[l.id])?.id;
  /** The active relief (id + parsed data), for layers that color it (IVT drape); null when none is on. */
  const activeRelief = useMemo(
    () => (reliefId ? { layerId: reliefId, data: reliefs[reliefId]! } : null),
    [reliefId, reliefs],
  );

  const selectedLayer = layers.find((l) => l.id === selectedId) ?? null;
  const selectedFeatures = selectedLayer && activeIds.has(selectedLayer.id) ? (data[selectedLayer.id] ?? []) : [];

  return {
    layers,
    status,
    activeIds,
    selectedId,
    selectedLayer,
    selectedFeatures,
    selectedPointsStatus: selectedId && data[selectedId] ? "ready" : selectedId && failedPoints.has(selectedId) ? "error" : "loading",
    setSelection,
    selectedPointId,
    deckLayers,
    activeRelief,
    toggle,
    select,
    selectPoint: (pid: string) => setSelectedPointId(pid),
  };
}
