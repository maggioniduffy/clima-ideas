import { useRef, useState, type KeyboardEvent } from "react";
import { es } from "../i18n/es";
import type { Outlook } from "../layers/forecast";
import type { ForecastState } from "../layers/useForecastOutlook";
import { ForecastRiskday, RiskdayHeader } from "./ForecastRiskday";
import { HighflowView } from "./HighflowView";
import { SeasonalView } from "./SeasonalView";

export interface ForecastPanelProps {
  state: ForecastState;
  /** Layer manifest values. */
  source: string;
  period: string;
  license?: string;
  /** Optional `outlook_status` of the manifest. */
  outlookStatus?: string;
}

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export function Notices({ o }: { o: Outlook }) {
  return (
    <section className="fc-notices flood-warn" data-testid="forecast-notices" aria-label={es.forecast.noticesLabel}>
      <p data-testid="forecast-official">{o.notices.official}</p>
      <p>
        <span>{es.forecast.officialLinks}{es.forecast.colon}</span>
        {o.official_links.map((l, i) => (
          <span key={l.url}>
            {i > 0 && es.events.sep}
            <a href={l.url} target="_blank" rel="noopener noreferrer" data-testid={`forecast-link-${slug(l.label)}`}>
              {l.label}
            </a>
          </span>
        ))}
        {es.hindcast.stop}
      </p>
      <p data-testid="forecast-audience">{o.notices.audience}</p>
    </section>
  );
}

const VIEWS = ["riskday", "seasonal", "highflow"] as const;
type View = (typeof VIEWS)[number];

function ViewTabs({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const onKey = (e: KeyboardEvent) => {
    const i = VIEWS.indexOf(view);
    const next = e.key === "ArrowRight" ? (i + 1) % VIEWS.length : e.key === "ArrowLeft" ? (i + VIEWS.length - 1) % VIEWS.length : e.key === "Home" ? 0 : e.key === "End" ? VIEWS.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    const v = VIEWS[next]!;
    onChange(v);
    refs.current[v]?.focus();
  };
  return (
    <div className="fc-tabs" role="tablist" aria-label={es.forecast.views.label} onKeyDown={onKey}>
      {VIEWS.map((v) => (
        <button
          key={v}
          ref={(el) => {
            refs.current[v] = el;
          }}
          type="button"
          role="tab"
          id={`forecast-tab-${v}`}
          aria-controls="forecast-tabpanel"
          aria-selected={view === v}
          aria-label={view === "riskday" ? es.forecast.views[v] : undefined}
          tabIndex={view === v ? 0 : -1}
          data-testid={`forecast-view-${v}`}
          onClick={() => onChange(v)}
        >
          {view === "riskday" ? es.forecast.riskday.tabs[v] : es.forecast.views[v]}
        </button>
      ))}
    </div>
  );
}

function Loaded({ o, source, period, license, outlookStatus }: { o: Outlook; source: string; period: string; license?: string; outlookStatus?: string }) {
  const [view, setView] = useState<View>("riskday");
  const [regionId, setRegionId] = useState(o.regions[0]?.id ?? "");
  const r = o.regions.find((x) => x.id === regionId) ?? o.regions[0];
  return (
    <div className="conv-panel hind-panel fc-panel" data-testid="forecast-panel" data-region={r?.id} data-status={outlookStatus} data-view={view}>
      {view === "riskday" && <RiskdayHeader issued={o.issue_date} region={r} />}
      <ViewTabs view={view} onChange={setView} />
      <Notices o={o} />
      <div className="fc-tabpanel" role="tabpanel" id="forecast-tabpanel" aria-labelledby={`forecast-tab-${view}`}>
        {view === "seasonal" && <SeasonalView seasonal={o.seasonal} />}
        {view === "highflow" && <HighflowView highflow={o.highflow} />}
        {view === "riskday" && (
          <ForecastRiskday o={o} region={r} onRegionChange={setRegionId} source={source} period={period} license={license} />
        )}
      </div>
    </div>
  );
}

/**
 * The 1–10 day view groups each region’s forecast against its usual range
 * and charts probability, uncertainty, climatology and hindcast evidence.
 * Disclosures hold the accessible numerical tables and model notes.
 * All views keep the official notice and links visible.
 */
export function ForecastPanel({ state, source, period, license, outlookStatus }: ForecastPanelProps) {
  const { status, outlook } = state;
  if (status === "loading" || status === "idle") return <p className="empty">{es.forecast.loading}</p>;
  if (status === "error" || !outlook) return <p className="empty">{es.forecast.error}</p>;
  return <Loaded o={outlook} source={source} period={period} license={license} outlookStatus={outlookStatus} />;
}
