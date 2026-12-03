import type { ReactNode } from "react";
import { es } from "../i18n/es";
import type { Outlook, OutlookLead, OutlookRegion } from "../layers/forecast";
import { fmt0, fmt1, fmt2, NO_DATA } from "../layers/hindcast";
import { Disclosure } from "./Disclosure";
import { formatDateEs } from "./floodCharts";
import { fmt2s, interval, pct } from "./forecastFormat";
import { ForecastConfidence, ForecastRiskdayChart } from "./ForecastRiskdayChart";
import { acrossYears, comparisonGroups, forecastValue, groupOutlook, isCapped, outlookDates, probabilityText } from "./forecastRiskdayData";

const f = es.forecast;
const t = f.riskday;
const issueDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "long", timeZone: "UTC" });
const comparisonSymbols: Partial<Record<typeof comparisonGroups[number], string>> = {
  below: "M0 0h12L6 9Z",
  usual: "M0 0h12v3H0zM0 6h12v3H0z",
  above: "M0 9 6 0l6 9Z",
};

export function RiskdayHeader({ issued, region }: { issued: string; region: OutlookRegion | undefined }) {
  const states = [...new Set(region?.leads.map((l) => l.estado))];
  return (
    <div className="fc-issue">
      <time dateTime={issued} data-testid="forecast-issued">{t.issued(issueDate.format(new Date(`${issued}T00:00:00Z`)))}</time>
      <span data-testid="forecast-status">{states.join(f.sep) || t.evidence.missing}</span>
    </div>
  );
}

function Comparisons({ leads }: { leads: OutlookLead[] }) {
  const groups = groupOutlook(leads);
  const showYear = acrossYears(leads);
  return (
    <dl className="fc-comparisons" aria-label={t.comparison}>
      {comparisonGroups.map((group, index) => {
        const days = groups[group];
        if (index >= 3 && !days.length) return null;
        const symbol = comparisonSymbols[group];
        return (
          <div key={group} data-testid={`forecast-group-${group}`}>
            <dt>
              {symbol ? (
                <svg className="fc-group-symbol" width="12" height="9" viewBox="0 0 12 9" aria-hidden="true">
                  <path d={symbol} />
                </svg>
              ) : <span className="fc-group-dot" aria-hidden="true" />}
              {t.groups[group]}
            </dt>
            <dd className="fc-group-dates">{outlookDates(days, showYear) || t.emptyGroup}</dd>
          </div>
        );
      })}
    </dl>
  );
}

function LeadDate({ l }: { l: OutlookLead }) {
  return (
    <th scope="row">
      <span className="num">{f.leadCell(l.lead)}</span>
      <time dateTime={l.valid_date} className="num fc-sub">{formatDateEs(l.valid_date)}</time>
    </th>
  );
}

function HistoryCell({ l }: { l: OutlookLead }) {
  const h = l.history;
  if (!h) return <>{NO_DATA}</>;
  if (h.insufficient) return <>{f.insufficient(fmt0(h.n))}</>;
  const labels = f.historyLine;
  const parts = [
    `${labels.n} ${fmt0(h.n)}`,
    `${labels.events} ${fmt0(h.n_events)}`,
    `${labels.skill} ${h.skill == null ? NO_DATA : `${fmt2(h.skill)} [${interval(h.ci?.[0], h.ci?.[1], fmt2s)}]`}`,
    `${labels.pod} ${pct(h.pod)}`,
    `${labels.far} ${pct(h.far)}`,
  ];
  return <>{parts.join(f.sep)}</>;
}

function EvidenceTable({ region, column, field, children }: {
  region: OutlookRegion;
  column: string;
  field: string;
  children: (l: OutlookLead) => ReactNode;
}) {
  return (
    <table className="fc-risk-table fc-evidence-table">
      <caption className="sr-only">{[region.label, column].join(f.sep)}</caption>
      <thead><tr><th scope="col">{t.date}</th><th scope="col">{column}</th></tr></thead>
      <tbody>
        {region.leads.map((l) => (
          <tr key={l.lead}>
            <LeadDate l={l} />
            <td data-testid={`forecast-${field}-${l.lead}`}>{children(l)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RegionTables({ region, level }: { region: OutlookRegion; level: number }) {
  return (
    <Disclosure label={t.numbers}>
      <div id="forecast-numbers" data-testid="forecast-table-wrap">
        <table className="fc-risk-table fc-numbers-table" data-testid="forecast-table">
          <caption className="sr-only">{f.tableLabel(region.label)}</caption>
          <thead>
            <tr>
              <th scope="col" title={f.head.lead}>{t.date}</th>
              <th scope="col">{f.head.prob}</th>
              <th scope="col" title={f.head.interval(level)}>{t.rangeHead(level)}</th>
              <th scope="col" title={f.head.clim}>{t.usualLabel}</th>
            </tr>
          </thead>
          <tbody>
            {region.leads.map((l) => (
              <tr key={l.lead} data-testid={`forecast-row-${l.lead}`} data-lead={l.lead}>
                <LeadDate l={l} />
                <td className="num" data-testid={`forecast-p-${l.lead}`}>{probabilityText(forecastValue(l), l.prob_cap, l.p != null && isCapped(l))}</td>
                <td className="num" data-testid={`forecast-interval-${l.lead}`}>{interval(l.p_low, l.p_high, (p) => probabilityText(p, l.prob_cap))}</td>
                <td className="num">{pct(l.clim_p)}<span className="fc-sub">{interval(l.clim_low, l.clim_high, pct)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Disclosure label={t.hindcast}>
        <p className="conv-note">{t.testedExplanation}</p>
        <EvidenceTable region={region} column={f.head.hindcast} field="hindcast">
          {(l) => l.hindcast ? (
            <>
              <span className="num">{f.bssCi(fmt2s(l.hindcast.bss_clim), interval(l.hindcast.ci?.[0], l.hindcast.ci?.[1], fmt2s))}</span>
              {l.hindcast.verdict && <span className="fc-sub">{l.hindcast.verdict}</span>}
            </>
          ) : t.evidence.missing}
        </EvidenceTable>
      </Disclosure>
      <Disclosure label={t.liveHistory}>
        <EvidenceTable region={region} column={f.head.history} field="history">
          {(l) => <span className="num"><HistoryCell l={l} /></span>}
        </EvidenceTable>
      </Disclosure>
    </Disclosure>
  );
}

interface Props {
  o: Outlook;
  region: OutlookRegion | undefined;
  source: string;
  period: string;
  license?: string;
}

function ModelSources({ o, source, period, license }: Omit<Props, "region">) {
  return (
    <Disclosure label={t.modelSources}>
      <Disclosure label={t.modelTraining}>
        <dl className="kv">
          <dt>{t.variable}</dt><dd>{o.variable_label}</dd>
          <dt>{f.model}</dt><dd data-testid="forecast-model">{o.model.name} {o.model.version}</dd>
          <dt>{f.training}</dt><dd className="num" data-testid="forecast-training">{o.model.training_period}</dd>
          <dt>{f.baseline}</dt><dd data-testid="forecast-baseline">{o.model.baseline}</dd>
        </dl>
      </Disclosure>
      <Disclosure label={t.inputData}>
        <dl className="kv">
          <dt>{f.gefsInit}</dt><dd className="num" data-testid="forecast-gefs">{formatDateEs(o.gefs_init_date)}</dd>
          <dt className="kv-wide">{f.inputs}</dt>
          <dd className="kv-wide fc-inputs" data-testid="forecast-inputs">
            <ul>{o.inputs.map((i) => <li key={i.name}>{f.inputLine(i.name, f.latency(i.latency_hours))}</li>)}</ul>
          </dd>
        </dl>
      </Disclosure>
      <Disclosure label={t.sourceLicense}>
        <p className="conv-note" data-testid="forecast-source">{f.sourceLine(source, period, license ?? NO_DATA)}</p>
      </Disclosure>
    </Disclosure>
  );
}

function StatesAndCaps({ o, region }: Pick<Props, "o" | "region">) {
  return (
    <Disclosure label={t.statesAndCaps}>
      <Disclosure label={t.states}>
        <dl className="kv fc-states" data-testid="forecast-states">
          {Object.entries(o.notices.states).map(([state, description]) => (
            <div key={state}><dt>{state}</dt><dd>{description}</dd></div>
          ))}
        </dl>
        {region && <EvidenceTable region={region} column={f.head.estado} field="estado">{(l) => l.estado}</EvidenceTable>}
      </Disclosure>
      <Disclosure label={f.capTitle}><p className="conv-note" data-testid="forecast-cap-rule">{o.cap_rule}</p></Disclosure>
      <Disclosure label={t.historyMethod}><p className="conv-note" data-testid="forecast-history-note">{o.history_note}</p></Disclosure>
    </Disclosure>
  );
}

export function ForecastRiskday({ o, region, source, period, license, onRegionChange }: Props & { onRegionChange: (id: string) => void }) {
  const level = region?.leads[0]?.interval_level ?? 0.9;
  return (
    <div className="fc-riskday">
      {region && (
        <div className="fc-region">
          <span>{f.regionLabel}</span>
          {o.regions.length === 1 ? <strong>{region.label}</strong> : <div className="conv-seg" role="group" aria-label={f.regionLabel}>
            {o.regions.map((r) => (
              <button key={r.id} type="button" data-testid={`forecast-region-${r.id}`} aria-pressed={region?.id === r.id} onClick={() => onRegionChange(r.id)}>
                {r.label}
              </button>
            ))}
          </div>}
        </div>
      )}
      <div className="fc-event">
        <h3 data-testid="forecast-variable">{o.variable === "p_dia_riesgo" ? t.heavyRain : o.variable_label}</h3>
        <p data-testid="forecast-definition">{region?.threshold_mm == null ? t.missingDefinition : t.definition(fmt1(region.threshold_mm))}</p>
      </div>
      {region?.leads.length ? (
        <>
          <Comparisons leads={region.leads} />
          <ForecastRiskdayChart region={region} level={level} />
          <ForecastConfidence leads={region.leads} />
        </>
      ) : <p className="empty">{f.noData}</p>}
      <div key={region?.id} className="fc-risk-disclosures">
        {region && <RegionTables region={region} level={Math.round(level * 100)} />}
        <ModelSources o={o} source={source} period={period} license={license} />
        <StatesAndCaps o={o} region={region} />
      </div>
    </div>
  );
}
