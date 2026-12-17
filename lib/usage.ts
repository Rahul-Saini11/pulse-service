import source from '../data/service-usage.json';

export type Row = { date: string; service: string; region: string; requests: number; errors: number; p95_ms: number | null; cost_usd: number | null };
export type Issue = { date: string; service: string; message: string };
const knownServices = ['auth-api', 'payments-api', 'search', 'notifications', 'reports', 'media-resize', 'ledger', 'web-gateway'];
export const shiftDate = (date: string, days: number) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
export function cleanData(input: Row[]) {
  const seen = new Set<string>();
  const issues: Issue[] = [];
  const rows: Row[] = [];
  for (const raw of input) {
    const issue = (message: string) => issues.push({ date: raw.date, service: raw.service, message });
    const fingerprint = JSON.stringify(raw);
    if (seen.has(fingerprint)) { issue('Exact duplicate removed.'); continue; }
    seen.add(fingerprint);
    if (!knownServices.includes(raw.service)) { issue('Ambiguous service label quarantined; no service inferred.'); continue; }
    const row = { ...raw };
    if (row.p95_ms == null || !Number.isFinite(row.p95_ms) || row.p95_ms < 0) {
      row.p95_ms = null; issue('Missing latency left unavailable.');
    }
    if (row.cost_usd == null || !Number.isFinite(row.cost_usd) || row.cost_usd < 0) {
      row.cost_usd = null; issue('Invalid cost excluded; cost totals are incomplete.');
    }
    rows.push(row);
  }
  return { rows: rows.sort((a, b) => a.date.localeCompare(b.date)), issues };
}
export function summarize(rows: Row[]) {
  const requests = rows.reduce((n, r) => n + r.requests, 0);
  return {
    requests,
    errorRate: requests ? rows.reduce((n, r) => n + r.errors, 0) / requests * 100 : null,
    cost: rows.reduce((n, r) => n + (r.cost_usd ?? 0), 0),
    costIncomplete: rows.some(r => r.cost_usd == null),
  };
}
const meanLatency = (rows: Row[]) => {
  const valid = rows.filter(r => r.p95_ms != null);
  return valid.length ? valid.reduce((n, r) => n + r.p95_ms!, 0) / valid.length : null;
};
export function latencyChange(current: Row[], previous: Row[]) {
  const a = meanLatency(current), b = meanLatency(previous);
  return a != null && b != null && b > 0 ? (a - b) / b * 100 : null;
}
export function getUsage(filters: { service?: string; from?: string; to?: string; q?: string } = {}, input = source as Row[]) {
  const { rows, issues } = cleanData(input);
  const services = [...new Set(rows.map(r => r.service))].sort();
  if (filters.service && !services.includes(filters.service)) throw new Error('Unknown service.');
  const latest = rows.at(-1)?.date ?? '2026-10-30';
  const to = filters.to ?? latest;
  const from = filters.from ?? shiftDate(to, -6);
  for (const date of [from, to]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) throw new Error('Dates must be valid YYYY-MM-DD values.');
  }
  const days = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
  if (days < 1 || days > 366) throw new Error('Choose a date range of 1–366 days.');
  const previousFrom = shiftDate(from, -days), previousTo = shiftDate(from, -1);
  const query = filters.q?.trim().toLowerCase() ?? '';
  const selectedServices = services.filter(service => (!filters.service || service === filters.service) && service.includes(query));
  const matches = (r: Row) => selectedServices.includes(r.service);
  const records = rows.filter(r => matches(r) && r.date >= from && r.date <= to);
  const previous = rows.filter(r => matches(r) && r.date >= previousFrom && r.date <= previousTo);
  const table = selectedServices.map(service => {
    const current = records.filter(r => r.service === service);
    const prior = previous.filter(r => r.service === service);
    return { service, ...summarize(current), latestP95: [...current].reverse().find(r => r.p95_ms != null)?.p95_ms ?? null,
      latestP95Date: [...current].reverse().find(r => r.p95_ms != null)?.date ?? null,
      latencyChange: latencyChange(current, prior), coverage: current.length, expected: days };
  }).filter(r => r.coverage > 0).sort((a, b) => (b.latencyChange ?? -Infinity) - (a.latencyChange ?? -Infinity));
  const missingDays = days * selectedServices.length - records.length;
  return {
    range: { from, to, previousFrom, previousTo }, datasetRange: { from: rows[0]?.date ?? latest, to: latest }, services, records,
    summary: summarize(records), previous: summarize(previous), previousCoverage: previous.length,
    expectedPrevious: days * selectedServices.length, table,
    alerts: table.filter(r => r.latencyChange != null && r.latencyChange >= 25),
    quality: { issues, missingDays, currentIssues: issues.filter(i => i.date >= from && i.date <= to && matches({ service: i.service } as Row)) },
  };
}
export type Usage = ReturnType<typeof getUsage>;
