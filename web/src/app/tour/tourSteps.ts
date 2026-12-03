import type { LayerManifest } from "../../api/client";
import type { es } from "../../i18n/es";
import { CONVECTION_LAYER_ID } from "../../layers/convectionIdf";
import { DEBRIS_LAYER_ID } from "../../layers/debrisCatchments";
import { FORECAST_LAYER_ID } from "../../layers/forecast";
import { HINDCAST_LAYER_ID } from "../../layers/hindcast";
import { ENSO_FILE } from "../../layers/useEnsoStats";
import { FLOOD_LAYER_ID } from "../../layers/useFloodStation";

export type TourStepId = keyof typeof es.tour.steps;

export interface TourStep {
  id: TourStepId;
  target?: string;
  layerId?: string;
}

export function tourSteps(layers: readonly LayerManifest[], eventsLayer?: LayerManifest): TourStep[] {
  const arSteps: TourStep[] = eventsLayer ? [
    { id: "events", target: "event-card", layerId: eventsLayer.id },
    { id: "event", target: "inspector", layerId: eventsLayer.id },
    { id: "timeline", target: "timeline-slot", layerId: eventsLayer.id },
  ] : [];
  if (eventsLayer?.files.includes(ENSO_FILE)) arSteps.push({ id: "enso", target: "detail-card", layerId: eventsLayer.id });
  const steps: TourStep[] = [
    { id: "intro" },
    { id: "map", target: "map-canvas" },
    { id: "menu", target: "layer-menu" },
    { id: "background", target: "map-bg" },
    ...arSteps,
    { id: "flood", target: "detail-card", layerId: FLOOD_LAYER_ID },
    { id: "convection", target: "detail-card", layerId: CONVECTION_LAYER_ID },
    { id: "debris", target: "detail-card", layerId: DEBRIS_LAYER_ID },
    { id: "hindcast", target: "detail-card", layerId: HINDCAST_LAYER_ID },
    { id: "forecast", target: "detail-card", layerId: FORECAST_LAYER_ID },
    { id: "finish", target: "tour-toggle" },
  ];
  return steps.filter(({ layerId }) => !layerId || layers.some(({ id }) => id === layerId));
}
