import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { fetchLayerBinary, fetchLayerData } from "../api/client";
import type { Theme } from "../theme/themeStore";
import { buildReliefLayer, reliefColors, type ReliefData } from "./reliefLayer";
import { prepareReliefTileGrid } from "./reliefSurface";
import {
  decodeReliefTile, parseReliefTileIndex, RELIEF_TILE_INDEX, selectReliefTileLevels,
  type ReliefTileSelection, type ReliefTileView,
} from "./reliefTiles";
import { buildRiverMask, type River } from "./rivers";

const CACHE_LIMIT = 64;

export interface ReliefTileOptions {
  layerId: string;
  enabled: boolean;
  rivers: readonly River[] | null;
  theme: Theme;
  opacity: number;
}

type Index = NonNullable<ReturnType<typeof parseReliefTileIndex>>;
type Plan = ReliefTileSelection & { key: string };
type TileLayer = ReturnType<typeof buildReliefLayer>;
type CachedTile = { raw: ReliefData; relief: ReliefData; colors: Record<Theme, Uint8Array> };
type DrawnTiles = { layers: TileLayer[]; data: ReliefData[] };
type Drawn = {
  requests: TileRequests;
  key: string;
  theme: Theme;
  opacity: number;
  pieces: Map<string, { data: CachedTile; layer: TileLayer }>;
  result: DrawnTiles;
};

function prepareTile(raw: ReliefData, rivers: readonly River[] | null): CachedTile {
  const relief = rivers?.length ? { ...raw, riverMask: buildRiverMask(raw, rivers), colorCache: {} } : raw;
  return { raw, relief, colors: { light: reliefColors(relief, "light"), dark: reliefColors(relief, "dark") } };
}

class TileRequests {
  private readonly cache = new Map<string, CachedTile>();
  private readonly pending = new Map<string, AbortController>();
  private readonly preparations = new Map<string, () => void>();
  private preparationFrame: number | undefined;
  private readonly failed = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private snapshot: ReadonlyMap<string, CachedTile> = new Map();
  private rivers: readonly River[] | null = null;
  private requestedKey: string | undefined;
  private drawnKey: string | undefined;
  private pinned = new Set<string>();

  constructor(readonly layerId: string | undefined) {}

  getSnapshot = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  setRivers(rivers: readonly River[] | null) {
    if (this.rivers === rivers || (this.rivers?.length === rivers?.length &&
        this.rivers?.every((river, i) => river === rivers?.[i]))) return;
    this.rivers = rivers;
    if (this.cache.size === 0) return;
    for (const [file, tile] of this.cache) this.cache.set(file, prepareTile(tile.raw, rivers));
    this.publish();
  }

  updateLive(requested: Plan | undefined, drawn: Plan | undefined) {
    if (this.requestedKey === requested?.key && this.drawnKey === drawn?.key) return;
    this.requestedKey = requested?.key;
    this.drawnKey = drawn?.key;
    const needed = new Set(requested?.pieces.map(({ file }) => file));
    this.pinned = new Set([...needed, ...(drawn?.pieces.map(({ file }) => file) ?? [])]);
    for (const [file, controller] of this.pending) {
      if (needed.has(file)) continue;
      controller.abort();
      this.pending.delete(file);
      this.preparations.delete(file);
    }
    if (!this.preparations.size && this.preparationFrame !== undefined) {
      window.cancelAnimationFrame(this.preparationFrame);
      this.preparationFrame = undefined;
    }
    for (const file of this.failed) if (!needed.has(file)) this.failed.delete(file);
    for (const file of this.pinned) {
      const data = this.cache.get(file);
      if (!data) continue;
      this.cache.delete(file);
      this.cache.set(file, data);
    }
  }

  fetch(index: Index, plan: Plan, prepareDrape: boolean) {
    if (!this.layerId || this.requestedKey !== plan.key) return;
    for (const piece of plan.pieces) {
      const { file } = piece;
      if (this.cache.has(file) || this.pending.has(file) || this.failed.has(file)) continue;
      const controller = new AbortController();
      this.pending.set(file, controller);
      const fail = () => {
        if (controller.signal.aborted) return;
        this.pending.delete(file);
        this.failed.add(file);
      };
      fetchLayerBinary(this.layerId, file, controller.signal)
        .then((buffer) => {
          if (controller.signal.aborted) return;
          const prepare = () => {
            try {
              const raw = decodeReliefTile(buffer, index.origin, plan.level, piece);
              if (prepareDrape) prepareReliefTileGrid(raw);
              this.cache.set(file, prepareTile(raw, this.rivers));
            } catch {
              fail();
              return;
            }
            this.pending.delete(file);
            // Both live sets together are smaller than the cache, even at the wide viewport budget.
            if (this.cache.size > CACHE_LIMIT) {
              for (const oldest of this.cache.keys()) {
                if (this.pinned.has(oldest)) continue;
                this.cache.delete(oldest);
                break;
              }
            }
            this.publish();
          };
          if (prepareDrape) {
            this.preparations.set(file, prepare);
            this.schedulePreparation();
          } else {
            prepare();
          }
        })
        .catch(fail);
    }
  }

  stop() {
    this.updateLive(undefined, undefined);
  }

  private schedulePreparation() {
    if (!this.preparations.size || this.preparationFrame !== undefined) return;
    // Spread completed downloads across frames. Publish from the same cache as the rendered dots.
    this.preparationFrame = window.requestAnimationFrame(() => {
      this.preparationFrame = undefined;
      const next = this.preparations.entries().next();
      if (!next.done) {
        const [file, prepare] = next.value;
        this.preparations.delete(file);
        prepare();
      }
      this.schedulePreparation();
    });
  }

  private publish() {
    this.snapshot = new Map(this.cache);
    this.listeners.forEach((listener) => listener());
  }
}

export function useReliefTiles(options: ReliefTileOptions | null, view: ReliefTileView | null, atRest = true, prepareDrape = false) {
  const { layerId, enabled, rivers = null, theme = "light", opacity = 1 } = options ?? {};
  const requests = useMemo(() => new TileRequests(layerId), [layerId]);
  const cache = useSyncExternalStore(requests.subscribe, requests.getSnapshot);
  const [loaded, setLoaded] = useState<{ requests: TileRequests; index: Index | null } | null>(null);
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const hasIndexResult = loaded?.requests === requests;
  useEffect(() => {
    if (!layerId || !enabled || hasIndexResult) return;
    const controller = new AbortController();
    fetchLayerData<unknown>(layerId, RELIEF_TILE_INDEX, controller.signal)
      .then(parseReliefTileIndex, () => null)
      .then((index) => {
        if (!controller.signal.aborted) setLoaded({ requests, index });
      });
    return () => controller.abort();
  }, [layerId, enabled, hasIndexResult, requests]);

  const index = hasIndexResult ? loaded.index : null;
  const plans = useMemo<Plan[]>(() => enabled && index && view
    ? selectReliefTileLevels(index, view).map((selected) => ({
      ...selected,
      key: [selected.level.id, ...selected.pieces.map(({ file }) => file)].join(":"),
    }))
    : [], [enabled, index, view]);
  const requested = plans[0];
  // An empty target is ready, but an empty alternate has no visible tiles to retain.
  const visible = plans.find(({ pieces }, i) => (i === 0 || pieces.length > 0) &&
    pieces.every(({ file }) => cache.has(file)));
  useLayoutEffect(() => requests.setRivers(rivers), [requests, rivers]);
  useLayoutEffect(() => () => requests.stop(), [requests]);
  useLayoutEffect(() => requests.updateLive(requested, visible), [requests, requested, visible]);
  useEffect(() => {
    if (index && requested && atRest) requests.fetch(index, requested, prepareDrape);
  }, [index, requested, atRest, prepareDrape, requests]);

  if (!visible) {
    if (drawn) setDrawn(null);
    return null;
  }

  const previous = drawn?.requests === requests && drawn.theme === theme && drawn.opacity === opacity ? drawn : null;
  if (previous?.key === visible.key &&
      visible.pieces.every(({ file }) => previous.pieces.get(file)?.data === cache.get(file))) return previous.result;

  // Only attached layers can be reused. Re-entering pieces get new Deck instances from cached attributes.
  const pieces = new Map(visible.pieces.map((piece) => {
    const data = cache.get(piece.file)!;
    const old = previous?.pieces.get(piece.file);
    const layer = old?.data === data ? old.layer
      : buildReliefLayer(`tile-${visible.level.id}-${piece.col}-${piece.row}`, data.relief, theme, data.colors[theme], opacity);
    return [piece.file, { data, layer }];
  }));
  const unchangedData = drawn?.requests === requests && drawn.key === visible.key &&
    visible.pieces.every(({ file }) => drawn.pieces.get(file)?.data.raw === cache.get(file)?.raw);
  const result = {
    layers: Array.from(pieces.values(), ({ layer }) => layer),
    data: unchangedData ? drawn.result.data : Array.from(pieces.values(), ({ data }) => data.raw),
  };
  setDrawn({ requests, key: visible.key, theme, opacity, pieces, result });
  return result;
}
