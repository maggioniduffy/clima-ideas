import type { ArEvent, ArResponses } from "../api/client";
import type { HindcastCases, HindcastEvent } from "./hindcast";

const DAY_MS = 86_400_000;
type EventDates = Pick<ArEvent, "event_id" | "start" | "end">;

const utcMs = (iso: string) => Date.parse(/[T ]\d{2}:\d{2}(?::[\d.]+)?$/.test(iso) ? `${iso}Z` : iso);
const firstDay = (iso: string) => Math.floor(utcMs(iso) / DAY_MS);

function lastDay(iso: string) {
  const ms = utcMs(iso);
  // Date.parse drops sub-millisecond precision. A fraction after midnight still belongs to that UTC day.
  const pastMidnight = /\.\d{3}\d*[1-9]/.test(iso);
  return Math.floor((ms - (pastMidnight ? 0 : 1)) / DAY_MS);
}

/** Catalog events that intersect the response window or whose own window contains a selected event's station peak. */
export function sharedResponseEvents<T extends EventDates>(
  event: EventDates,
  catalog: readonly T[],
  daysAfter: number,
  peakDates: readonly string[] = [],
) {
  const first = firstDay(event.start);
  const last = lastDay(event.end) + daysAfter;
  const peakDays = peakDates.map(firstDay);
  return catalog.filter((other) => {
    if (other.event_id === event.event_id) return false;
    const otherFirst = firstDay(other.start);
    const otherLast = lastDay(other.end);
    return (otherFirst <= last && otherLast >= first)
      || peakDays.some((peak) => otherFirst <= peak && peak <= otherLast + daysAfter);
  });
}

export function forecastModelsForEvent(cases: Pick<HindcastCases, "models">, eventId: string) {
  return Object.entries(cases.models).flatMap(([id, model]) => {
    const event = model.events.find((candidate) => candidate.event_id === eventId);
    return event ? [{ id, model, event }] : [];
  });
}

export function riverKeyFigure(responses: Pick<ArResponses, "events" | "stations">, eventId: string) {
  const response = responses.events[eventId]?.find(({ q_peak }) => Number.isFinite(q_peak));
  if (!response) return null;
  return {
    name: responses.stations.find(({ id }) => id === response.station_id)?.name ?? response.station_id,
    before: response.q_before,
    peak: response.q_peak,
    peakDate: response.peak_date,
    lag: response.lag_days,
  };
}

export function forecastKeyFigure(event: HindcastEvent, leads: readonly number[], lead: number) {
  return { forecast: event.mean[leads.indexOf(lead)] ?? null, observed: event.obs_mm };
}
