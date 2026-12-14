import DeckGL from "@deck.gl/react";
import { FlyToInterpolator, MapView, WebMercatorViewport, type Layer, type MapViewState } from "@deck.gl/core";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BASEMAP_ATTRIBUTION_URL, OSM_COPYRIGHT_URL } from "../layers/basemapLayer";
import { acceptsReliefSurface } from "../layers/drapedLayers";
import type { ReliefData } from "../layers/reliefLayer";
import { createReliefSurface, FLAT_RELIEF } from "../layers/reliefSurface";
import { RELIEF_TILE_REST_MS, type ReliefTileView } from "../layers/reliefTiles";
import { useReliefTiles, type ReliefTileOptions } from "../layers/useReliefTiles";
import { IGN_SOURCE_URL, NATURAL_EARTH_RIVERS_URL } from "../layers/rivers";
import { es } from "../i18n/es";
import { FIT_TRANSITION_MS, resolveFocus, type FocusRequest } from "./MapCanvasFit";
import { clampView, freeSize, fromCanvasViewState, PROVINCE_BOX, provinceFitZoom, toCanvasViewState, type Insets } from "./mapCamera";

// Neuquén province; pitch leaves room for the 3D relief layer (F0.5).
const INITIAL_VIEW_STATE: MapViewState = {
  longitude: -69.5,
  latitude: -38.5,
  zoom: 6,
  pitch: 40,
  bearing: 0,
};

/** A labelled point over the map (HTML, positioned from the live view state). */
export interface MapMarker {
  id: string;
  kind: "station" | "cell";
  lon: number;
  lat: number;
  label: string;
  /** Hover text (native tooltip, also the accessible description). */
  tooltip: string;
  /**
   * Where the label sits relative to the point. `left-up` / `left-down` put it to the left of the dot, above /
   * below the point's row, joined by a short leader line (so two labels on nearly the same point stack, and
   * neither covers what lies to the right of the point, such as a city label).
   */
  placement: "up" | "down" | "left-up" | "left-down";
}

const MAP_VIEW = new MapView({ repeat: false });
const NO_INSETS: Insets = {};

/**
 * The map card. deck.gl sizes its canvas to this element, so it follows layout changes (panel resizes, grid
 * reflow); the element size is also tracked here to place the HTML markers.
 */
export function MapCanvas({
  basemap = null,
  hasRivers = false,
  layers = [],
  markers = [],
  focus = null,
  insets = NO_INSETS,
  reliefTiles = null,
  reliefData = null,
  children,
}: {
  /** Raster basemap, drawn under `layers`; not listed in `data-deck-layers` (that lists data layers only). */
  basemap?: Layer | null;
  hasRivers?: boolean;
  layers?: Layer[];
  markers?: MapMarker[];
  /** Frame a box: the map acts once per request object (see `FocusRequest`). Generic, usable by any layer. */
  focus?: FocusRequest | null;
  /** Occluded map edges; the camera stays centered in the remaining free area. */
  insets?: Insets;
  reliefTiles?: ReliefTileOptions | null;
  /** Visible base relief, also used to fill gaps in the displayed tiles. */
  reliefData?: ReliefData | null;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const [rawView, setView] = useState<MapViewState>(INITIAL_VIEW_STATE);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const read = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Opening view: once the card has a size, the province fills the free area (the floor leaves a margin to zoom out).
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || size.width < 1 || size.height < 1) return;
    opened.current = true;
    const [w, s, e, n] = PROVINCE_BOX;
    setView((v) => ({ ...v, longitude: (w + e) / 2, latitude: (s + n) / 2, zoom: provinceFitZoom(size, insets) }));
  }, [size, insets]);
  // Camera limits (S11): whatever the state holds, the card shows the clamped view; changes are clamped as they arrive.
  const view = useMemo(() => clampView(rawView, size, insets), [rawView, size, insets]);
  const canvasView = useMemo(() => toCanvasViewState(view, insets), [view, insets]);
  const [interacting, setInteracting] = useState(false);
  const [rest, setRest] = useState<ReliefTileView | null>(null);
  const tileLayerId = reliefTiles?.layerId;
  const tileView = useMemo<ReliefTileView | null>(() => {
    if (!tileLayerId || size.width < 1 || size.height < 1) return null;
    const free = freeSize(size, insets);
    const viewport = new WebMercatorViewport({ ...canvasView, ...size });
    const top = viewport.padding?.top ?? 0;
    return { viewport, right: free.width, top, bottom: top + free.height };
  }, [tileLayerId, size, insets, canvasView]);
  useEffect(() => {
    if (!tileView || interacting) return;
    const timeout = window.setTimeout(() => setRest(tileView), RELIEF_TILE_REST_MS);
    return () => window.clearTimeout(timeout);
  }, [tileView, interacting]);

  const hasDrapedLayers = layers.some(acceptsReliefSurface);
  const availableTiles = useReliefTiles(reliefTiles, tileView, !interacting && rest === tileView, hasDrapedLayers);
  const baseReliefId = reliefTiles ? `relief-${reliefTiles.layerId}` : null;
  const tiles = availableTiles && layers.some(({ id }) => id === baseReliefId) ? availableTiles : null;
  const tileData = tiles?.data;
  const surface = useMemo(
    () => hasDrapedLayers ? createReliefSurface(reliefData, tileData) : FLAT_RELIEF,
    [hasDrapedLayers, reliefData, tileData],
  );
  const mapLayers = useMemo(() => tiles || hasDrapedLayers
    ? layers.flatMap((layer) => {
      if (tiles && layer.id === baseReliefId) return [layer.clone({ visible: false }), ...tiles.layers];
      return [acceptsReliefSurface(layer) && layer.props.surface !== surface ? layer.clone({ surface }) : layer];
    })
    : layers, [layers, tiles, baseReliefId, hasDrapedLayers, surface]);

  // Focus is a one-shot request that uses the surface drawn on that render.
  const live = useRef({ view, size, insets, surface });
  useEffect(() => {
    live.current = { view, size, insets, surface };
  });
  useEffect(() => {
    if (!focus) return;
    const { view: currentView, size: currentSize, insets: currentInsets, surface: currentSurface } = live.current;
    const [west, south, east, north] = focus.bounds;
    const height = focus.drape ? currentSurface.heightAt((west + east) / 2, (south + north) / 2) : 0;
    const found = resolveFocus(currentView, focus, currentSize, currentInsets, height);
    if (!found) return;
    const target = clampView(found, currentSize, currentInsets);
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    setView(
      reduce
        ? target
        : { ...target, transitionDuration: FIT_TRANSITION_MS, transitionInterpolator: new FlyToInterpolator({ speed: 1.6 }) },
    );
  }, [focus]);

  const placed = useMemo(() => {
    if (!markers.length || size.width < 1 || size.height < 1) return [];
    const vp = new WebMercatorViewport({ ...canvasView, width: size.width, height: size.height });
    return markers.flatMap((m) => {
      const [x, y] = vp.project([m.lon, m.lat]);
      return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 && x <= size.width && y <= size.height
        ? [{ m, x, y }]
        : [];
    });
  }, [markers, canvasView, size]);
  const drawnLayers = useMemo(() => basemap ? [basemap, ...mapLayers] : mapLayers, [basemap, mapLayers]);
  return (
    <main ref={ref} className="shell-canvas" data-testid="map-canvas" data-deck-layers={mapLayers.map((l) => l.id).join(",")}
      data-layer-stack={drawnLayers.map((l) => l.id).join(",")}
      data-view-pitch={view.pitch}
      data-hidden-layers={mapLayers.filter((l) => l.props.visible === false).map((l) => l.id).join(",")}
      data-view-zoom={view.zoom.toFixed(2)}
      data-view-center={`${view.longitude.toFixed(4)},${view.latitude.toFixed(4)}`}
      data-view-insets={`${insets.right ?? 0},${insets.top ?? 0},${insets.bottom ?? 0}`}
    >
      <DeckGL
        views={MAP_VIEW}
        viewState={canvasView}
        onViewStateChange={({ viewState }) => {
          const current = live.current;
          setView(clampView(fromCanvasViewState(viewState as MapViewState, current.insets), current.size, current.insets));
        }}
        onInteractionStateChange={({ isDragging, inTransition }) => {
          setInteracting(Boolean(tileLayerId && (isDragging || inTransition)));
        }}
        controller
        layers={drawnLayers}
        style={{ position: "absolute", left: "0", top: "0", width: "100%", height: "100%", background: "transparent" }}
      />
      {placed.map(({ m, x, y }) => (
        <div
          key={m.id}
          className={`map-marker map-marker-${m.kind}`}
          data-testid={`marker-${m.id}`}
          data-placement={m.placement}
          style={{ left: x, top: y }}
          title={m.tooltip}
          role="img"
          aria-label={m.tooltip}
        >
          <span className="map-marker-dot" />
          <span className="map-marker-label">{m.label}</span>
        </div>
      ))}
      {children}
      {(basemap || hasRivers) && <p className="map-attribution" data-testid="map-attribution" aria-label={es.map.attribution}
        style={hasRivers ? { boxSizing: "border-box", fontSize: "clamp(10px, 3vw, 13px)" } : undefined}>
        {basemap && <>
          {es.map.attributionPrefix}
          <a href={OSM_COPYRIGHT_URL} target="_blank" rel="noreferrer">{es.map.attributionOsm}</a>
          {es.map.attributionSep}
          <a href={BASEMAP_ATTRIBUTION_URL} target="_blank" rel="noreferrer">{es.map.attributionCarto}</a>
        </>}
        {hasRivers && <span data-testid="river-attribution">
          {basemap && " · "}
          {es.map.attributionRivers}
          <a href={IGN_SOURCE_URL} title={es.map.attributionIgnFull} aria-label={es.map.attributionIgnFull} target="_blank" rel="noreferrer">{es.map.attributionIgn}</a>
          {es.map.attributionRiverSourceSep}
          <a href={NATURAL_EARTH_RIVERS_URL} target="_blank" rel="noreferrer">{es.map.attributionNaturalEarth}</a>
        </span>}
      </p>}
    </main>
  );
}
