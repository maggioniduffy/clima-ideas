import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { es } from "../i18n/es";
import { periodDomain, type IvtView } from "../layers/arEvents";
import type { FloodStationFeature } from "../api/client";
import { buildFloodStationsLayer } from "../layers/floodStations";
import { FLOOD_LAYER_ID, useFloodStation } from "../layers/useFloodStation";
import { useArEvents } from "../layers/useArEvents";
import type { CellRef } from "../layers/ivtRasterLayer";
import { useArResponses } from "../layers/useArResponses";
import { DEFAULT_TOGGLES, TOP_N, responseRatios, revealEvent, type ArToggles, type SortKey, visibleEvents } from "../layers/arFilter";
import { useEnsoExtremes } from "../layers/useEnsoExtremes";
import { useEnsoStats } from "../layers/useEnsoStats";
import { basemapAvailable, buildBasemapLayer } from "../layers/basemapLayer";
import { buildReliefLayer, reliefBounds } from "../layers/reliefLayer";
import { RELIEF_TILE_INDEX } from "../layers/reliefTiles";
import { useRivers } from "../layers/rivers";
import { buildRiverLineLayer, useReferenceLayers } from "../layers/referenceLayers";
import { CONVECTION_LAYER_ID } from "../layers/convectionIdf";
import { useConvectionIdf } from "../layers/useConvectionIdf";
import { DEBRIS_LAYER_ID } from "../layers/debrisCatchments";
import { useDebrisFlood } from "../layers/useDebrisFlood";
import { useDebrisCatchments } from "../layers/useDebrisCatchments";
import { ANALOGS_LAYER_ID, HINDCAST_LAYER_ID } from "../layers/hindcast";
import { FORECAST_LAYER_ID } from "../layers/forecast";
import { useForecastOutlook } from "../layers/useForecastOutlook";
import { useHindcast } from "../layers/useHindcast";
import { isReliefLayer, useLayers } from "../layers/useLayers";
import { useTheme } from "../theme/themeStore";
import { ClockBox } from "./ClockBox";
import { DebrisLegend } from "./DebrisLegend";
import { DetailCard } from "./DetailCard";
import { DisclosureScope } from "./Disclosure";
import { EventListCard } from "./EventListCard";
import { Inspector } from "./Inspector";
import { LayerPanel } from "./LayerPanel";
import { MapBackground, RELIEF_OPACITY_BOTH, effectiveBackground, readBackground, reliefVisible, writeBackground, type MapBackgroundMode } from "./MapBackground";
import { MapCanvas } from "./MapCanvas";
import { MapLegend } from "./MapLegend";
import { RainClock, RainLegend } from "./RainLegend";
import { PanelResizer } from "./PanelResizer";
import {
  clampAll,
  clampSize,
  limitsFor,
  loadSizes,
  PANEL_LIMITS,
  saveSizes,
  timelineMinFor,
  type PanelId,
  type PanelSizes,
} from "./panelSizes";
import { Hero } from "./Hero";
import { heroStats, type HeroInput } from "./heroStats";
import { Timeline } from "./Timeline";
import { TopBar } from "./TopBar";
import { Tour } from "./tour/Tour";
import { tourSteps, type TourStep, type TourStepId } from "./tour/tourSteps";
import { useTour } from "./tour/useTour";
import "./shell.css";

const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
/** Same breakpoint as the narrow-screen rules in shell.css: everything stacks and there are no handles. */
const NARROW_MAX_W = 800;
/** Room beside the map point for the city name on narrow screens. */
const CITY_LABEL_INSET = 64;
/** Above this height the timeline is a tall card instead of a pill (a 999 px radius would swallow its content). */
const TALL_TIMELINE = 200;

interface ViewerSelection {
  activeIds: ReadonlySet<string>;
  layer: string | null;
  point: string | null;
  event: string | null;
  cell: CellRef | null;
  catchment: number | null;
  ensoOpen: boolean;
  storyOpen: boolean;
  arToggles: ArToggles;
}

export function Shell() {
  const app = useRef<HTMLDivElement>(null);
  const savedViewer = useRef<ViewerSelection | null>(null);
  const tourDestination = useRef<TourStepId | null>(null);
  const rivers = useRivers();
  const s = useLayers(rivers);
  const eventsLayer = s.layers.find((l) => l.kind === "events");
  const tour = useTour(useMemo(() => tourSteps(s.layers, eventsLayer), [s.layers, eventsLayer]));
  const tourStep = tour.step;
  const touring = !!tourStep;
  // panel sizes (desktop only): the stored preference, re-clamped against the window on every render
  const [pref, setPref] = useState<PanelSizes>(loadSizes);
  const [vp, setVp] = useState(viewport);
  useEffect(() => {
    const onResize = () => setVp(viewport());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const showTourPanels = !!tourStep?.layerId;
  const showTourTimeline = tourStep?.id === "timeline" || tourStep?.id === "convection";
  const sizes = useMemo(() => clampAll({
    panels: showTourPanels && pref.panels === 0 ? PANEL_LIMITS.panels.def : pref.panels,
    timeline: showTourTimeline && pref.timeline === 0 ? PANEL_LIMITS.timeline.def : pref.timeline,
  }, vp), [pref, vp, showTourPanels, showTourTimeline]);
  // A size of 0 is a collapsed (hidden) panel; narrow screens ignore it because they have no handles to bring it back.
  const narrow = vp.width <= NARROW_MAX_W;
  const [panelExpanded, setExpanded] = useState(false);
  const expanded = panelExpanded && !touring;
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => !e.defaultPrevented && e.key === "Escape" && setExpanded(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);
  // the map keeps its size under the expanded panel; nudge listeners (deck.gl) after it is uncovered again
  useEffect(() => {
    if (!expanded) window.dispatchEvent(new Event("resize"));
  }, [expanded]);
  const collapsed = (panel: PanelId) => !narrow && sizes[panel] === 0;
  const rightInset = collapsed("panels") ? 16 : sizes.panels + 32;
  const resize = (panel: PanelId) => (value: number) =>
    setPref((cur) => {
      const next = { ...cur, [panel]: clampSize(panel, value, clampAll(cur, vp), vp) };
      saveSizes(next);
      return next;
    });
  const resizer = (panel: PanelId) => {
    const { min, max } = limitsFor(panel, sizes, vp);
    return {
      value: sizes[panel],
      min,
      max,
      defaultValue: PANEL_LIMITS[panel].def,
      label: es.resize[panel],
      testId: `resizer-${panel}`,
      onChange: resize(panel),
    };
  };

  const eventsActive = !!eventsLayer && s.activeIds.has(eventsLayer.id);
  const enso = useEnsoStats(eventsLayer, eventsActive);
  const ensoExtremes = useEnsoExtremes(eventsLayer, eventsActive);
  const river = useArResponses(eventsLayer, eventsActive);
  const responses = river.data;
  const ratios = useMemo(() => responseRatios(responses), [responses]);
  const [ensoOpen, setEnsoOpen] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);
  const storyTrigger = useRef<HTMLButtonElement | null>(null);
  const showEnso = ensoOpen && eventsActive && enso.status !== "none";
  const [ivtView, setIvtView] = useState<IvtView>("drape");
  const theme = useTheme();
  const [storedBackground, setBackgroundState] = useState<MapBackgroundMode>(readBackground);
  // Without a CARTO key there is no basemap: the control only switches the relief on and off.
  const hasBasemap = basemapAvailable();
  const background: MapBackgroundMode = effectiveBackground(storedBackground, hasBasemap);
  const setBackground = (m: MapBackgroundMode) => {
    setBackgroundState(m);
    writeBackground(m);
  };
  // "Ambos": the basemap is clipped to the relief rectangle; outside it the map looks like "Relieve".
  const reliefData = s.activeRelief?.data ?? null;
  const basemapClip = useMemo(
    () => (background === "both" && reliefData ? reliefBounds(reliefData) : null),
    [background, reliefData],
  );
  const basemap = useMemo(
    () => (hasBasemap ? buildBasemapLayer(theme, background !== "relief", undefined, basemapClip) : null),
    [hasBasemap, theme, background, basemapClip],
  );
  // AR event filter: year and month toggles, ranking key and the "top N" switch (state lives here, no store).
  // A selected event that the filter hides stays selected: the map and the replay keep working.
  const [arToggles, setArToggles] = useState<ArToggles>(DEFAULT_TOGGLES);
  const [arSortKey, setArSortKey] = useState<SortKey>("ivt_max");
  const [arTopOn, setArTopOn] = useState(false);
  const ar = useArEvents(eventsLayer, eventsActive, { relief: s.activeRelief?.data ?? null, view: ivtView, toggles: arToggles });
  const storyEvent = eventsActive ? ar.selectedEvent : null;
  if (storyOpen && !touring && !storyEvent) setStoryOpen(false);
  const showStory = storyOpen && !touring && !!storyEvent && !showEnso && s.selectedLayer?.id === eventsLayer?.id;
  // In the drape view the relief itself carries the IVT: swap its slate colors for the frame's drape colors.
  const reliefOpacity = background === "both" ? RELIEF_OPACITY_BOTH : 1;
  const reliefId = s.activeRelief?.layerId;
  const tiledRelief = s.layers.find((layer) => layer.id === reliefId && layer.files.includes(RELIEF_TILE_INDEX));
  const baseLayers = useMemo(
    () =>
      s.deckLayers.map((l) => {
        if (!l.id.startsWith("relief-")) return l;
        if (!reliefVisible(background)) return l.clone({ visible: false });
        return ar.drapeColors && s.activeRelief && l.id === `relief-${s.activeRelief.layerId}`
          ? buildReliefLayer(s.activeRelief.layerId, s.activeRelief.data, theme, ar.drapeColors, reliefOpacity)
          : reliefOpacity === 1
            ? l
            : l.clone({ opacity: reliefOpacity });
      }),
    [s.deckLayers, s.activeRelief, ar.drapeColors, theme, background, reliefOpacity],
  );
  // Flood stations replace the generic points layer: sized by value, hollow when regulated.
  const { select: selectLayer, selectPoint, selectedId, selectedPointId } = s;
  const mapLayers = useMemo(
    () =>
      baseLayers.map((l) =>
        l.id === `points-${FLOOD_LAYER_ID}`
          ? buildFloodStationsLayer(
              (l.props as { data: FloodStationFeature[] }).data,
              selectedId === FLOOD_LAYER_ID ? selectedPointId : null,
              theme,
              (f) => {
                selectLayer(FLOOD_LAYER_ID);
                selectPoint(f.id);
              },
            )
          : l,
      ),
    [baseLayers, selectedId, selectedPointId, theme, selectLayer, selectPoint],
  );
  // Stations go after the relief and IVT so nothing paints over them.
  const isFlood = (l: { id: string }) => l.id === `points-${FLOOD_LAYER_ID}`;
  // The flood station picked in the inspector list; its charts open in the detail card.
  const floodPoint =
    s.selectedLayer?.id === FLOOD_LAYER_ID ? (s.selectedFeatures.find((f) => f.id === s.selectedPointId) ?? null) : null;
  const flood = useFloodStation(floodPoint ? FLOOD_LAYER_ID : null, floodPoint?.id ?? null);
  const convLayer = s.layers.find((l) => l.id === CONVECTION_LAYER_ID);
  const convActive = !!convLayer && s.activeIds.has(convLayer.id);
  const conv = useConvectionIdf(convLayer, convActive);
  const debrisLayer = s.layers.find((l) => l.id === DEBRIS_LAYER_ID);
  const debrisActive = !!debrisLayer && s.activeIds.has(debrisLayer.id);
  const debris = useDebrisCatchments(debrisLayer, debrisActive);
  const floodCatchment = debris.geo?.features.find((feature) => feature.properties.id === debris.selectedId) ?? null;
  const debrisFlood = useDebrisFlood(debrisLayer, debrisActive, floodCatchment, debris.t, debris.cnId);
  const hindcastLayer = s.layers.find((l) => l.id === HINDCAST_LAYER_ID);
  const hindcastActive = !!hindcastLayer && s.activeIds.has(hindcastLayer.id);
  const hindcast = useHindcast(hindcastLayer, s.layers.find((l) => l.id === ANALOGS_LAYER_ID), hindcastActive, showStory);
  const forecastLayer = s.layers.find((l) => l.id === FORECAST_LAYER_ID);
  const forecastActive = !!forecastLayer && s.activeIds.has(forecastLayer.id);
  const forecast = useForecastOutlook(forecastLayer, forecastActive);
  const refLayers = useReferenceLayers();
  const riverLines = useMemo(() => buildRiverLineLayer(background, theme, rivers), [background, theme, rivers]);
  const arVisible = useMemo(
    () => visibleEvents(ar.events, arToggles, arSortKey, arTopOn, TOP_N, ratios),
    [ar.events, arToggles, arSortKey, arTopOn, ratios],
  );
  // Hero numbers: only what the selected layer's own panel already computes.
  const sel = s.selectedLayer;
  const heroInput: HeroInput = {};
  if (sel && s.activeIds.has(sel.id)) {
    if (sel.id === eventsLayer?.id && ar.status === "ready") heroInput.events = { shown: arVisible.events.length, total: ar.events.length };
    if (s.selectedFeatures.length > 0) heroInput.points = { count: s.selectedFeatures.length, station: sel.id === FLOOD_LAYER_ID };
    if (sel.id === debrisLayer?.id && debris.status === "ready") heroInput.catchments = debris.shownCount;
  }
  const hero = heroStats(heroInput);
  const activeName = sel && s.activeIds.has(sel.id) && !isReliefLayer(sel) ? (es.layers.short[sel.id] ?? sel.title) : null;
  const selectEvent = (id: string) => {
    if (eventsLayer) s.select(eventsLayer.id);
    ar.select(id);
  };
  // Flood tag -> AR event: turn the ar-events layer on if needed, show it in the inspector and select the event once the
  // events are loaded; its year and month are switched back on so the filter never hides the selected event.
  const [pendingArId, setPendingArId] = useState<string | null>(null);
  const openArEvent = (id: string) => {
    if (!eventsLayer) return;
    if (eventsActive) s.select(eventsLayer.id);
    else s.toggle(eventsLayer.id);
    setPendingArId(id);
  };
  const pendingEvent = pendingArId ? ar.events.find((e) => e.event_id === pendingArId) : undefined;
  if (!touring && pendingArId && eventsActive && !pendingEvent && (ar.status === "error" || ar.status === "ready")) setPendingArId(null);
  if (!touring && pendingEvent && eventsActive) {
    setPendingArId(null);
    setArToggles((t) => revealEvent(t, pendingEvent));
    ar.select(pendingEvent.event_id);
  }
  const openTour = () => {
    if (savedViewer.current) return;
    savedViewer.current = {
      activeIds: s.activeIds,
      layer: s.selectedId,
      point: s.selectedPointId,
      event: ar.selectedEventId,
      cell: ar.pickedCell,
      catchment: debris.selectedId,
      ensoOpen,
      storyOpen,
      arToggles,
    };
    tourDestination.current = "intro";
    if (ar.playing) ar.seek(ar.frame);
    if (conv.playing) conv.seek(conv.frame);
    tour.open();
  };

  const restoreViewer = (saved: ViewerSelection) => {
    s.setSelection(saved.activeIds, saved.layer, saved.point);
    ar.select(saved.event);
    ar.pickCell(saved.cell);
    debris.select(saved.catchment);
    setEnsoOpen(saved.ensoOpen);
    setStoryOpen(saved.storyOpen);
    setArToggles(saved.arToggles);
  };

  const closeTour = () => {
    const saved = savedViewer.current;
    if (saved) restoreViewer(saved);
    savedViewer.current = null;
    tourDestination.current = null;
    tour.close();
  };

  useEffect(() => {
    if (s.status !== "loading" && tour.shouldOpenAutomatically()) openTour();
  });

  const prepareTourStep = (step: TourStep) => {
    const saved = savedViewer.current;
    if (!saved) return;
    tourDestination.current = step.id;
    if (step.layerId) {
      s.setSelection(new Set([step.layerId]), step.layerId, null);
      ar.select(null);
      debris.select(null);
      setEnsoOpen(step.id === "enso");
      setArToggles(saved.arToggles);
    } else if (tourStep?.layerId) {
      restoreViewer(saved);
    }
  };

  const goTourStep = (id: TourStepId, direction?: -1 | 1) => {
    const step = tour.steps.find((candidate) => candidate.id === id);
    if (!step || step === tourStep) return;
    prepareTourStep(step);
    tour.go(id, direction);
  };

  const tourEvent = arVisible.events[0] ?? ar.events[0];
  const firstStation = s.selectedFeatures[0];
  const selectingEvent = tourStep?.id === "event" || tourStep?.id === "timeline";
  const tourLayerStatus =
    tourStep?.id === "enso" ? enso.status :
    tourStep?.id === "flood" ? flood.status :
    tourStep?.id === "convection" ? conv.status :
    tourStep?.id === "debris" ? debris.status :
    tourStep?.id === "hindcast" ? hindcast.status :
    tourStep?.id === "forecast" ? forecast.status : ar.status;

  useLayoutEffect(() => {
    if (!tourStep?.layerId) return;
    // Apply data-driven changes only while the corresponding step is still committed.
    const update = requestAnimationFrame(() => {
      if (tourDestination.current !== tourStep.id) return;
      const omit = (...ids: TourStepId[]) => {
        const next = tour.omit(ids);
        if (next) prepareTourStep(next);
      };
      if (tourStep.layerId === eventsLayer?.id) {
        if (ar.status === "error" || ar.status === "idle" || (ar.status === "ready" && !ar.events.length)) {
          omit("events", "event", "timeline", "enso");
        } else if (selectingEvent && ar.status === "ready" && tourEvent && !ar.selectedEventId) {
          if (!arVisible.events.length) setArToggles((toggles) => revealEvent(toggles, tourEvent));
          ar.select(tourEvent.event_id);
        } else if (selectingEvent && ar.framesFailed) {
          omit("event", "timeline");
        } else if (tourStep.id === "enso" && (enso.status === "error" || enso.status === "none")) {
          omit("enso");
        }
        return;
      }
      if (tourStep.id === "flood") {
        if (s.selectedPointsStatus === "error" || flood.status === "error" ||
            (s.selectedPointsStatus === "ready" && !firstStation) || s.selectedLayer?.kind !== "points") {
          omit("flood");
        } else if (firstStation && !s.selectedPointId) {
          selectPoint(firstStation.id);
        }
        return;
      }
      if (tourLayerStatus === "error" || tourLayerStatus === "idle") omit(tourStep.id);
    });
    return () => cancelAnimationFrame(update);
  });

  const tourReady = !tourStep?.layerId || (
    tourLayerStatus === "ready" && (!selectingEvent || (!!ar.selectedEvent && !ar.loadingFrames))
  );
  const arDomain = useMemo(() => periodDomain(eventsLayer?.period ?? ""), [eventsLayer?.period]);
  const timelineRows = { convection: convActive && conv.status === "ready", ar: !!arDomain && !!ar.selectedEvent };
  const hasTimelineData = timelineRows.convection || (!!arDomain && (timelineRows.ar || (eventsActive && arVisible.filtered.length > 0)));
  // Keep the preferred height for when tracks return, while reserving only one row for the empty message.
  const timelineH = collapsed("timeline") ? 0 : hasTimelineData ? Math.max(sizes.timeline, timelineMinFor(timelineRows)) : 56;
  const bottomInset = collapsed("timeline") ? 16 : timelineH + 32;
  const mapInsets = useMemo(
    () => ({ right: narrow ? CITY_LABEL_INSET : rightInset, bottom: narrow ? 0 : bottomInset, top: 68 }),
    [narrow, rightInset, bottomInset],
  );
  return (
    <div
      ref={app}
      className="shell"
      data-testid="shell"
      style={
        {
          "--panels-w": `${sizes.panels}px`,
          "--timeline-h": `${timelineH}px`,
          // free edges of the map area: the floating panels sit 16 px from the window and 16 px apart
          "--right-inset": `${rightInset}px`,
          "--bottom-inset": `${bottomInset}px`,
          "--panels-handle-r": collapsed("panels") ? "0px" : `${sizes.panels + 16}px`,
          "--timeline-handle-b": collapsed("timeline") ? "0px" : `${timelineH + 10}px`,
        } as CSSProperties
      }
    >
      <TopBar
        activeName={activeName}
        onOpenTour={openTour}
        touring={touring}
        tourMenuOpen={tourStep?.id === "menu" ? true : tourStep?.layerId ? false : undefined}
      >
        <LayerPanel
          layers={s.layers}
          status={s.status}
          activeIds={s.activeIds}
          selectedId={s.selectedId}
          onToggle={s.toggle}
          onSelect={s.select}
        />
      </TopBar>
      <DisclosureScope selection={JSON.stringify([s.selectedId, s.selectedPointId, ar.selectedEventId, debris.selectedId])}>
      <div className="shell-body" data-expanded={expanded ? "" : undefined}>
        <MapCanvas
          basemap={basemap}
          hasRivers={!!rivers?.length}
          markers={conv.markers}
          focus={debris.focus}
          insets={mapInsets}
          reliefData={reliefVisible(background) ? reliefData : null}
          reliefTiles={tiledRelief ? {
            layerId: tiledRelief.id,
            enabled: reliefVisible(background) && !ar.drapeColors,
            rivers,
            theme,
            opacity: reliefOpacity,
          } : null}
          layers={[
            ...(riverLines ? [riverLines] : []),
            ...mapLayers.filter((l) => !isFlood(l)),
            ...ar.deckLayers,
            ...conv.deckLayers,
            ...debris.deckLayers.slice(0, 1),
            ...(debrisFlood.layer ? [debrisFlood.layer] : []),
            ...debris.deckLayers.slice(1),
            ...mapLayers.filter(isFlood),
            ...refLayers,
          ]}
        >
          <div className="map-legends" data-testid="map-legends">
            {eventsActive && <MapLegend view={ivtView} onViewChange={setIvtView} count={ar.count} />}
            {convActive && convLayer && conv.status === "ready" && <RainLegend source={convLayer.source} />}
            {debrisActive && debrisLayer && debris.status === "ready" && (
              <DebrisLegend domain={debris.domain} source={debrisLayer.source} />
            )}
          </div>
          <MapBackground value={background} onChange={setBackground} hasBasemap={hasBasemap} />
          <div className="map-clocks" data-testid="map-clocks">
            {ar.selectedEvent && ar.cursorMs != null && (
              <ClockBox cursorMs={ar.cursorMs} frame={ar.frame} nFrames={ar.nFrames} />
            )}
            {convActive && convLayer && conv.status === "ready" && <RainClock cursorMs={conv.cursorMs} />}
          </div>
        </MapCanvas>
        <PanelResizer className="panel-resizer panel-resizer-panels" orientation="vertical" dir={-1} {...resizer("panels")} />
        {/* Right column: layer list, inspector, detail card and event list stacked; it scrolls only as a fallback. */}
        <div className="shell-panels glass" data-testid="panels-slot" hidden={collapsed("panels")}>
          <Hero title={s.selectedLayer?.title ?? es.appTitle} stats={hero} source={hero.length > 0 && s.selectedLayer ? s.selectedLayer : null} />
          <Inspector
            layer={s.selectedLayer}
            features={s.selectedFeatures}
            selectedPointId={s.selectedPointId}
            onSelectPoint={s.selectPoint}
            expanded={expanded}
            onToggleExpanded={() => setExpanded((e) => !e)}
            event={{ selected: ar.selectedEvent, loadingFrames: ar.loadingFrames, reading: ar.reading, responses }}
            storyButtonRef={storyTrigger}
            story={storyEvent && !touring ? {
              open: showStory,
              onOpen: () => {
                setEnsoOpen(false);
                setStoryOpen(true);
              },
            } : undefined}
          />
          <DetailCard
            onOpenArEvent={openArEvent}
            story={showStory && storyEvent && eventsLayer ? {
              event: storyEvent,
              catalog: ar.events,
              source: eventsLayer.source,
              period: eventsLayer.period,
              river,
              forecast: { status: hindcast.casesStatus, data: hindcast.cases },
              onClose: () => {
                setStoryOpen(false);
                storyTrigger.current?.focus();
              },
            } : null}
            flood={floodPoint ? flood : null}
            convection={
              convActive && convLayer && s.selectedLayer?.id === convLayer.id
                ? { state: conv, source: convLayer.source, period: convLayer.period }
                : null
            }
            debris={
              debrisActive && debrisLayer && s.selectedLayer?.id === debrisLayer.id
                ? { state: debris, source: debrisLayer.source, period: debrisLayer.period, flood: debrisFlood.state }
                : null
            }
            hindcast={
              hindcastActive && hindcastLayer && s.selectedLayer?.id === hindcastLayer.id
                ? { state: hindcast, source: hindcastLayer.source, period: hindcastLayer.period, license: hindcastLayer.license }
                : null
            }
            forecast={
              forecastActive && forecastLayer && s.selectedLayer?.id === forecastLayer.id
                ? { state: forecast, source: forecastLayer.source, period: forecastLayer.period, license: forecastLayer.license, outlookStatus: forecastLayer.outlook_status }
                : null
            }
            enso={
              showEnso && eventsLayer && enso.status !== "none"
                ? {
                    status: enso.status,
                    stats: enso.data,
                    extremes: ensoExtremes.data,
                    source: eventsLayer.source,
                    period: eventsLayer.period,
                    onClose: () => setEnsoOpen(false),
                  }
                : null
            }
          />
          {eventsActive && (
            <EventListCard
              status={ar.status}
              items={ar.events}
              shown={arVisible.events}
              toggles={arToggles}
              onTogglesChange={setArToggles}
              sortKey={arSortKey}
              onSortKeyChange={setArSortKey}
              topOn={arTopOn}
              onTopOnChange={setArTopOn}
              topN={TOP_N}
              hasResponses={!!responses}
              selectedEventId={ar.selectedEventId}
              onSelectEvent={selectEvent}
              ensoStatus={enso.status}
              ensoOpen={showEnso}
              onToggleEnso={() => {
                setStoryOpen(false);
                setEnsoOpen((o) => !o);
              }}
            />
          )}
        </div>
        <PanelResizer className="panel-resizer panel-resizer-timeline" orientation="horizontal" dir={-1} {...resizer("timeline")} />
        <div className="timeline-slot glass" data-testid="timeline-slot" data-empty={!hasTimelineData ? "true" : undefined} data-tall={timelineH > TALL_TIMELINE ? "" : undefined} hidden={collapsed("timeline")}>
          <Timeline
            events={eventsActive ? arVisible.filtered : []}
            peakIds={arVisible.peakIds}
            domain={arDomain}
            selectedEventId={ar.selectedEventId}
            onSelectEvent={selectEvent}
            replay={ar.selectedEvent ? ar : null}
            convection={convActive ? conv : null}
          />
        </div>
      </div>
      </DisclosureScope>
      {tourStep && (
        <Tour
          app={app}
          step={tourStep}
          steps={tour.steps}
          index={tour.index}
          ready={tourReady}
          hasBasemap={hasBasemap}
          onGo={goTourStep}
          onClose={closeTour}
        />
      )}
    </div>
  );
}
