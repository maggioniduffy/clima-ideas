import { useId } from "react";
import { es } from "../i18n/es";
import type { OutlookLead, OutlookRegion } from "../layers/forecast";
import { formatDateEs } from "./floodCharts";
import { interval, pct } from "./forecastFormat";
import { acrossYears, capAt, dayNumber, evidence, forecastValue, isCapped, monthName, outlookDates, outlookMonths, probabilityText } from "./forecastRiskdayData";

const t = es.forecast.riskday;
const colon = es.forecast.colon;
const axisPercent = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });
const STEPS = [0.0025, 0.005, 0.01, 0.02, 0.025, 0.05, 0.1, 0.2, 0.25];
const LEFT = 44;
const RIGHT = 364;
const TOP = 18;
const BOTTOM = 192;

function range(low: number | null, high: number | null) {
  return low == null || high == null ? [] : [low, high];
}

function axisTicks(leads: OutlookLead[]) {
  const max = Math.max(0, ...leads.flatMap((l) => [
    forecastValue(l) ?? 0,
    ...range(l.p_low, l.p_high).map((p) => capAt(p, l.prob_cap)),
    l.clim_p ?? 0,
    ...range(l.clim_low, l.clim_high),
  ]));
  const step = STEPS.find((value) => 4 * value >= max) ?? 0.25;
  const steps = Math.max(2, Math.ceil(max / step));
  return Array.from({ length: steps + 1 }, (_, i) => i * step);
}

function ChartMarks({ l, x, width, y }: { l: OutlookLead; x: number; width: number; y: (p: number) => number }) {
  const value = forecastValue(l);
  return (
    <g>
      <title>{t.chartDay(formatDateEs(l.valid_date), probabilityText(value, l.prob_cap, l.p != null && isCapped(l)),
        interval(l.p_low, l.p_high, (p) => probabilityText(p, l.prob_cap)),
        pct(l.clim_p), interval(l.clim_low, l.clim_high, pct), t.evidence[evidence(l)])}</title>
      {l.clim_low != null && l.clim_high != null && (
        <rect className="fc-clim-band" x={x - width / 2} width={width} y={y(l.clim_high)} height={y(l.clim_low) - y(l.clim_high)} />
      )}
      {l.clim_p != null && (
        <line className="fc-clim-line" data-testid={`forecast-clim-point-${l.lead}`} x1={x - width / 2} x2={x + width / 2}
          y1={y(l.clim_p)} y2={y(l.clim_p)} />
      )}
      {l.p_low != null && l.p_high != null && (
        <line className="fc-range-mark" data-testid={`forecast-range-${l.lead}`} x1={x} x2={x}
          y1={y(capAt(l.p_low, l.prob_cap))} y2={y(capAt(l.p_high, l.prob_cap))} />
      )}
      {value != null && <circle className="fc-dot" data-testid={`forecast-dot-${l.lead}`} data-evidence={evidence(l)} cx={x} cy={y(value)} r={4.5} />}
      <text x={x} y={BOTTOM + 18} textAnchor="middle">{dayNumber(l.valid_date)}</text>
    </g>
  );
}

export function ForecastRiskdayChart({ region, level }: { region: OutlookRegion; level: number }) {
  const titleId = useId();
  const { leads } = region;
  const width = (RIGHT - LEFT) / leads.length;
  const ticks = axisTicks(leads);
  const ceiling = ticks.at(-1)!;
  const y = (p: number) => BOTTOM - (p / ceiling) * (BOTTOM - TOP);
  const months = outlookMonths(leads);
  const showYear = acrossYears(leads);
  const capLabels = new Map<string, OutlookLead[]>();
  for (const l of leads) {
    if ((l.p == null || !isCapped(l)) && ![l.p_low, l.p_high].some((v) => v != null && l.prob_cap != null && v > l.prob_cap)) continue;
    const label = probabilityText(null, l.prob_cap, true);
    capLabels.set(label, [...(capLabels.get(label) ?? []), l]);
  }

  return (
    <figure className="fc-figure">
      <svg className="fc-chart" viewBox="0 0 376 230" role="img" aria-labelledby={titleId} aria-details="forecast-numbers"
        data-testid="forecast-chart">
        <title id={titleId}>{t.chartTitle}</title>
        {ticks.map((tick) => (
          <g key={tick} className="fc-axis">
            <line x1={LEFT} x2={RIGHT} y1={y(tick)} y2={y(tick)} />
            <text x={LEFT - 7} y={y(tick)} textAnchor="end" dominantBaseline="central">{t.axisPercent(axisPercent.format(tick * 100))}</text>
          </g>
        ))}
        {leads.map((l, i) => <ChartMarks key={l.lead} l={l} x={LEFT + (i + 0.5) * width} width={width} y={y} />)}
        {months.map(([key, days]) => (
          <text key={key} className="fc-axis" x={LEFT + width * leads.indexOf(days[0]!)} y={BOTTOM + 34}>{monthName(key, months.length > 1)}</text>
        ))}
      </svg>
      <figcaption className="fc-chart-legend">
        <span><i className="fc-key-dot" />{t.prediction}</span>
        <span><i className="fc-key-range" />{t.rangeLabel(Math.round(level * 100))}</span>
        <span><i className="fc-key-dot fc-key-hollow" />{t.untestedLabel}</span>
        <span data-testid="forecast-climatology-legend">
          <i className="fc-key-clim" />
          <span>{t.usualLabel}{months.map(([key, days]) => {
            const bounds = days.flatMap((l) => range(l.clim_low, l.clim_high));
            const value = bounds.length ? interval(Math.min(...bounds), Math.max(...bounds), pct) : t.evidence.missing;
            return <span key={key} className="fc-sub">{monthName(key)}{showYear && ` ${key.slice(0, 4)}`}{colon}{value}</span>;
          })}</span>
        </span>
      </figcaption>
      {capLabels.size > 0 && (
        <p className="fc-cap-labels" data-testid="forecast-cap-labels">
          {[...capLabels].map(([label, days]) => <span key={label}>{outlookDates(days, showYear)}{colon}{label}</span>)}
        </p>
      )}
    </figure>
  );
}

export function ForecastConfidence({ leads }: { leads: OutlookLead[] }) {
  const showYear = acrossYears(leads);
  const labels = ["tested", "untested", "missing"] as const;
  return (
    <section className="fc-confidence" data-testid="forecast-confidence">
      <h4>{t.confidence}</h4>
      <div className="fc-confidence-strip" aria-hidden="true">
        {leads.map((l) => (
          <span key={l.lead} data-testid={`forecast-confidence-${l.lead}`} data-evidence={evidence(l)}
            title={[formatDateEs(l.valid_date), t.evidence[evidence(l)]].join(colon)} />
        ))}
      </div>
      <ul>
        {labels.map((label) => {
          const days = leads.filter((l) => evidence(l) === label);
          return days.length ? <li key={label}>{outlookDates(days, showYear)}{colon}{t.evidence[label]}</li> : null;
        })}
      </ul>
    </section>
  );
}
