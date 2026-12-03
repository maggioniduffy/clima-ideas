import { es } from "../i18n/es";
import type { OutlookLead } from "../layers/forecast";
import { pct } from "./forecastFormat";

export const comparisonGroups = ["below", "usual", "above", "missing", "capped"] as const;
const month = new Intl.DateTimeFormat("es-AR", { month: "long", timeZone: "UTC" });
const shortMonth = new Intl.DateTimeFormat("es-AR", { month: "short", timeZone: "UTC" });
const list = new Intl.ListFormat("es-AR", { type: "conjunction" });

export function isCapped(l: OutlookLead) {
  const cap = l.prob_cap;
  return l.above_cap || (cap != null && [l.p, l.p_shown].some((value) => value != null && value > cap));
}

export function capAt(value: number, cap: number | null) {
  return cap == null ? value : Math.min(value, cap);
}

export function forecastValue(l: OutlookLead) {
  if (l.p == null) return null;
  return isCapped(l) ? l.prob_cap : l.p_shown ?? l.p;
}

export function probabilityText(value: number | null, cap: number | null, capped = false) {
  if (capped || (value != null && cap != null && value > cap)) {
    return cap == null ? es.forecast.riskday.unverifiedCap : es.forecast.above(pct(cap));
  }
  return pct(value);
}

function compare(l: OutlookLead): typeof comparisonGroups[number] {
  if (l.p == null) return "missing";
  if (isCapped(l)) return "capped";
  if (l.p_low == null || l.p_high == null || l.clim_p == null || l.clim_low == null || l.clim_high == null) return "missing";
  if (l.p_high < l.clim_low) return "below";
  if (l.p_low > l.clim_high) return "above";
  return "usual";
}

export function groupOutlook(leads: OutlookLead[]) {
  const groups: Record<typeof comparisonGroups[number], OutlookLead[]> = { below: [], usual: [], above: [], missing: [], capped: [] };
  for (const lead of leads) groups[compare(lead)].push(lead);
  return groups;
}

export function evidence(l: OutlookLead) {
  if (l.hindcast == null) return "missing";
  return l.hindcast.verdict?.startsWith("pasa") ? "tested" : "untested";
}

export function outlookMonths(leads: OutlookLead[]) {
  const months = new Map<string, OutlookLead[]>();
  for (const lead of leads) {
    const key = lead.valid_date.slice(0, 7);
    if (!months.has(key)) months.set(key, []);
    months.get(key)!.push(lead);
  }
  return [...months];
}

export function dayNumber(date: string) {
  return Number(date.slice(8, 10));
}

export function monthName(key: string, short = false) {
  return (short ? shortMonth : month).format(new Date(`${key}-01T00:00:00Z`)).replace(/\.$/, "");
}

export function acrossYears(leads: OutlookLead[]) {
  return new Set(leads.map((l) => l.valid_date.slice(0, 4))).size > 1;
}

export function outlookDates(leads: OutlookLead[], showYear: boolean) {
  return outlookMonths(leads).map(([key, days]) => {
    const numbers = days.map((l) => dayNumber(l.valid_date));
    const runs: number[][] = [];
    for (const day of numbers) {
      const last = runs.at(-1);
      if (last?.at(-1) === day - 1) last.push(day);
      else runs.push([day]);
    }
    const dates = runs.flatMap((run) => run.length > 2 ? [es.forecast.range(String(run[0]), String(run.at(-1)))] : run.map(String));
    return `${list.format(dates)} ${monthName(key, true)}${showYear ? ` ${key.slice(0, 4)}` : ""}`;
  }).join("; ");
}
