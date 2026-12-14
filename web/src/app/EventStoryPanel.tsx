import { useState } from "react";
import type { ArEvent, ArResponses } from "../api/client";
import { es } from "../i18n/es";
import { forecastModelsForEvent, sharedResponseEvents } from "../layers/eventStory";
import { fmt1, NO_DATA, type HindcastCases } from "../layers/hindcast";
import { ArResponseChart } from "./ArResponseChart";
import { Disclosure } from "./Disclosure";
import { eventFields } from "./eventFormat";
import { formatDateEs } from "./floodCharts";
import { ForecastChart } from "./HindcastPanel";
import { OFFICIAL_LINKS } from "./officialLinks";
import { useWidth } from "./useWidth";

type StoryData<T> = {
  status: "none" | "loading" | "error" | "ready";
  data: T | null;
};

export interface EventStoryPanelProps {
  event: ArEvent;
  catalog: ArEvent[];
  source: string;
  period: string;
  river: StoryData<ArResponses>;
  forecast: StoryData<HindcastCases>;
  onClose: () => void;
}

const copy = es.eventStory;
const hc = es.hindcast;
const sourceLine = es.events.responses.source;

function RiverStep({ event, catalog, river }: Pick<EventStoryPanelProps, "event" | "catalog" | "river">) {
  const { data, status } = river;
  if (status === "loading") return <p className="empty" role="status">{copy.riverLoading}</p>;
  if (status === "error") return <p className="empty" role="status">{copy.riverError}</p>;
  if (!data) return <p className="empty">{copy.noData}</p>;
  const stations = data.events[event.event_id];
  if (!stations?.length) return (
    <>
      <p className="empty">{copy.noData}</p>
      <Disclosure label={es.disclosure.sources}>
        <p className="empty">{sourceLine(data.source, data.period)}</p>
      </Disclosure>
    </>
  );
  const neighbours = sharedResponseEvents(event, catalog, data.window_days_after, stations.map((station) => station.peak_date));
  return (
    <>
      <p className="empty">{copy.riverCoincidence}</p>
      {neighbours.length > 0 && <p className="empty">{copy.sharedWindow(neighbours.map((other) => other.event_id))}</p>}
      <ArResponseChart responses={data} event={event} idPrefix="story-" showHeading={false} />
    </>
  );
}

const FORECAST_LEADS = Array.from({ length: 10 }, (_, index) => index + 1);

function ForecastStep({ forecast, event }: Pick<EventStoryPanelProps, "forecast" | "event">) {
  const { data, status } = forecast;
  const models = data ? forecastModelsForEvent(data, event.event_id) : [];
  const [modelId, setModelId] = useState<string | null>(null);
  const [lead, setLead] = useState(1);
  const [ref, width] = useWidth();
  const chosen = models.find(({ id }) => id === modelId) ?? models[0];
  if (status === "loading") return <p className="empty" role="status">{copy.forecastLoading}</p>;
  if (status === "error") return <p className="empty" role="status">{copy.forecastError}</p>;
  if (!data || !chosen) return <p className="empty">{copy.noData}</p>;
  // Replace a selection that is unavailable for the new event, including on a later return to the previous event.
  if (modelId !== chosen.id) setModelId(chosen.id);
  const leadIndex = data.leads.indexOf(lead);
  const { event: record, model } = chosen;
  const mean = record.mean[leadIndex];
  const hasRange = model.n_members > 1;
  const range = hasRange
    ? mean == null ? NO_DATA : `${fmt1(record.min[leadIndex])} a ${fmt1(record.max[leadIndex])} ${hc.mm}`
    : hc.singleMember;
  const atLeads = (values: (number | null)[]) => FORECAST_LEADS.map((day) => values[data.leads.indexOf(day)] ?? null);
  const chartRecord = { ...record, mean: atLeads(record.mean), min: atLeads(record.min), max: atLeads(record.max) };
  return (
    <div className="hind-section hind-panel" ref={ref}>
      <p className="hind-tag"><strong>{hc.tag}</strong>{hc.stop}</p>
      <p className="flood-warn">
        {hc.notAlert} {hc.officialLead}{" "}
        {OFFICIAL_LINKS.map(({ id, href }, index) => (
          <span key={id}>
            {index > 0 && es.events.sep}
            <a href={href} target="_blank" rel="noopener noreferrer">{hc.links[id]}</a>
          </span>
        ))}
        {hc.stop}
      </p>
      <label className="hind-field">
        {hc.modelLabel}
        <select className="hind-select" value={chosen.id} onChange={(e) => setModelId(e.target.value)}>
          {models.map(({ id, model }) => <option key={id} value={id}>{model.label}</option>)}
        </select>
      </label>
      <label className="hind-field">
        {hc.leadLabel}
        <select className="hind-select" value={lead} onChange={(e) => setLead(Number(e.target.value))}>
          {FORECAST_LEADS.map((day) => <option key={day} value={day}>{day}</option>)}
        </select>
      </label>
      <dl className="kv">
        <dt>{hc.readValid}</dt><dd>{formatDateEs(record.date)}</dd>
        <dt>{hc.readFc}</dt><dd>{mean == null ? hc.noForecast : `${fmt1(mean)} ${hc.mm}`}</dd>
        <dt>{hc.readRange}</dt><dd>{range}</dd>
        <dt>{copy.observedRain}</dt><dd>{fmt1(record.obs_mm)} {hc.mm}</dd>
      </dl>
      <figure className="flood-figure">
        <ForecastChart ev={chartRecord} leads={FORECAST_LEADS} lead={lead} w={width} members={model.n_members} />
        <figcaption>{hasRange ? hc.forecastLegend : copy.singleForecastLegend}</figcaption>
      </figure>
      <p className="empty">{sourceLine(model.source, model.period)} {copy.observedSource(data.obs_source)}</p>
    </div>
  );
}

export function EventStoryPanel({ event, catalog, source, period, river, forecast, onClose }: EventStoryPanelProps) {
  const f = eventFields(event);
  return (
    <section className="event-story" id="event-story" data-testid="event-story" aria-labelledby="event-story-title">
      <header className="enso-head">
        <h2 id="event-story-title">{copy.title(event.event_id)}</h2>
        <button type="button" onClick={onClose}>{copy.close}</button>
      </header>
      <ol className="event-story-steps">
        <li data-testid="event-story-air">
          <h3>{copy.air}</h3>
          <dl className="kv">
            <dt>{es.events.start}</dt><dd>{f.start}</dd>
            <dt>{es.events.end}</dt><dd>{f.end}</dd>
            <dt>{es.events.duration}</dt><dd>{f.duration}</dd>
            <dt>{es.events.ivtMax}</dt><dd>{f.ivtMax}</dd>
            <dt className="kv-wide">{es.events.ivtMaxAt}</dt><dd className="kv-wide">{f.ivtMaxAt}</dd>
          </dl>
          <p className="empty">{sourceLine(source, period)}</p>
        </li>
        <li data-testid="event-story-rain">
          <h3>{copy.rain}</h3>
          <dl className="kv">
            <dt>{copy.rainLabel}</dt><dd>{event.tp_sum_mm == null ? copy.noData : f.rain}</dd>
          </dl>
          <p className="empty">{sourceLine(source, period)}</p>
        </li>
        <li data-testid="event-story-river">
          <h3>{copy.river}</h3>
          <RiverStep event={event} catalog={catalog} river={river} />
        </li>
        <li data-testid="event-story-forecast">
          <h3>{copy.forecast}</h3>
          <ForecastStep forecast={forecast} event={event} />
        </li>
      </ol>
    </section>
  );
}
