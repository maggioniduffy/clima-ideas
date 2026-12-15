import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ArEvent, ArResponses } from "../api/client";
import { es } from "../i18n/es";
import { forecastKeyFigure, forecastModelsForEvent, riverKeyFigure, sharedResponseEvents } from "../layers/eventStory";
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
const flowFormat = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });

function KeyFigure({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <div className="event-story-figure" data-testid="event-story-figure">
      <div className="event-story-figure-label">{label}</div>
      <strong>{value}</strong>
      {children}
    </div>
  );
}

function RiverStep({ event, catalog, river }: Pick<EventStoryPanelProps, "event" | "catalog" | "river">) {
  const { data, status } = river;
  if (status === "loading") return <p className="empty" role="status">{copy.riverLoading}</p>;
  if (status === "error") return <p className="empty" role="status">{copy.riverError}</p>;
  if (!data) return <p className="empty">{copy.noData}</p>;
  const stations = data.events[event.event_id] ?? [];
  const peak = riverKeyFigure(data, event.event_id);
  if (!peak) return (
    <>
      <p className="empty">{copy.noData}</p>
      <Disclosure label={es.disclosure.sources}>
        <p className="empty">{sourceLine(data.source, data.period)}</p>
      </Disclosure>
    </>
  );
  const flow = peak.before == null ? flowFormat.format(peak.peak)
    : `${flowFormat.format(peak.before)} → ${flowFormat.format(peak.peak)}`;
  const neighbours = sharedResponseEvents(event, catalog, data.window_days_after, stations.map((station) => station.peak_date));
  return (
    <>
      <KeyFigure label={peak.name} value={`${flow} ${es.events.responses.axisQ}`}>
        <div>{es.events.responses.peakOn(formatDateEs(peak.peakDate), peak.lag)}</div>
      </KeyFigure>
      <p className="empty">{copy.riverCoincidence}</p>
      {neighbours.length > 0 && <p className="empty">{copy.sharedWindow(neighbours.map((other) => other.event_id))}</p>}
      <ArResponseChart responses={data} event={event} idPrefix="story-" showHeading={false} />
    </>
  );
}

const FORECAST_LEADS = Array.from({ length: 10 }, (_, index) => index + 1);

function ForecastNotice() {
  return (
    <>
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
    </>
  );
}

function ForecastStep({ forecast, event }: Pick<EventStoryPanelProps, "forecast" | "event">) {
  const { data, status } = forecast;
  const models = data ? forecastModelsForEvent(data, event.event_id) : [];
  const [modelId, setModelId] = useState<string | null>(null);
  const [lead, setLead] = useState(1);
  const [ref, width] = useWidth();
  const chosen = models.find(({ id }) => id === modelId) ?? models[0];
  if (status === "loading" || status === "error" || !data || !chosen) {
    const message = status === "loading" ? copy.forecastLoading : status === "error" ? copy.forecastError : copy.noData;
    return (
      <div className="hind-section hind-panel">
        <p className="empty" role={status === "loading" || status === "error" ? "status" : undefined}>{message}</p>
        <ForecastNotice />
      </div>
    );
  }
  // Replace a selection that is unavailable for the new event, including on a later return to the previous event.
  if (modelId !== chosen.id) setModelId(chosen.id);
  const leadIndex = data.leads.indexOf(lead);
  const { event: record, model } = chosen;
  const { forecast: mean, observed } = forecastKeyFigure(record, data.leads, lead);
  const hasRange = model.n_members > 1;
  const range = hasRange
    ? mean == null ? NO_DATA : `${fmt1(record.min[leadIndex])} a ${fmt1(record.max[leadIndex])} ${hc.mm}`
    : hc.singleMember;
  const atLeads = (values: (number | null)[]) => FORECAST_LEADS.map((day) => values[data.leads.indexOf(day)] ?? null);
  const chartRecord = { ...record, mean: atLeads(record.mean), min: atLeads(record.min), max: atLeads(record.max) };
  return (
    <div className="hind-section hind-panel" ref={ref}>
      <KeyFigure
        label={`${copy.forecast} / ${hc.readObs}`}
        value={mean == null ? hc.noForecast : `${fmt1(mean)} ${hc.mm} / ${fmt1(observed)} ${hc.mm}`}
      />
      <ForecastNotice />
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
        <dt>{copy.observedRain}</dt><dd>{fmt1(observed)} {hc.mm}</dd>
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
  const [navigation, setNavigation] = useState({ eventId: event.event_id, step: 0 });
  if (navigation.eventId !== event.event_id) setNavigation({ eventId: event.event_id, step: 0 });
  const { step } = navigation;

  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  useLayoutEffect(() => {
    if (previousStep.current !== step) heading.current?.focus();
    previousStep.current = step;
  }, [step]);

  const goTo = (nextStep: number) => setNavigation({ eventId: event.event_id, step: nextStep });
  const steps = [
    { id: "air", label: copy.air, content: (
      <>
        <KeyFigure label={es.events.ivtMax} value={f.ivtMax}>
          <div>{es.events.duration} {f.duration}</div>
        </KeyFigure>
        <dl className="kv">
          <dt>{es.events.start}</dt><dd>{f.start}</dd>
          <dt>{es.events.end}</dt><dd>{f.end}</dd>
          <dt className="kv-wide">{es.events.ivtMaxAt}</dt><dd className="kv-wide">{f.ivtMaxAt}</dd>
        </dl>
        <p className="empty">{sourceLine(source, period)}</p>
      </>
    ) },
    { id: "rain", label: copy.rain, content: (
      <>
        <KeyFigure
          label={copy.rainLabel}
          value={event.tp_sum_mm == null ? copy.noData : `${fmt1(event.tp_sum_mm)} ${es.events.units.mm}`}
        />
        <p className="empty">{sourceLine(source, period)}</p>
      </>
    ) },
    { id: "river", label: copy.river, content: <RiverStep event={event} catalog={catalog} river={river} /> },
    { id: "forecast", label: copy.forecast, content: <ForecastStep forecast={forecast} event={event} /> },
  ];
  return (
    <section className="event-story" id="event-story" data-testid="event-story" aria-labelledby="event-story-title">
      <header className="enso-head">
        <h2 id="event-story-title">{copy.title(event.event_id)}</h2>
        <button type="button" onClick={onClose}>{copy.close}</button>
      </header>
      <ol className="event-story-steps">
        {steps.map(({ id, label }, index) => (
          <li key={id}>
            <button type="button" aria-current={index === step ? "step" : undefined} onClick={() => goTo(index)}>
              {label}
            </button>
          </li>
        ))}
      </ol>
      {steps.map(({ id, label, content }, index) => (
        <div key={id} className="event-story-step" data-testid={`event-story-${id}`} hidden={index !== step}>
          <h3 tabIndex={-1} ref={index === step ? heading : undefined}>
            <span className="sr-only">{copy.stepCount(index + 1, steps.length)}</span>{" "}
            {label}
          </h3>
          {content}
        </div>
      ))}
      <div className="event-story-actions">
        {step > 0 && <button type="button" onClick={() => goTo(step - 1)}>{copy.previous}</button>}
        {step < steps.length - 1 && <button type="button" className="event-story-next" onClick={() => goTo(step + 1)}>{copy.next}</button>}
      </div>
    </section>
  );
}
