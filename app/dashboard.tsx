'use client';

import { useEffect, useRef, useState } from 'react';
import type { Usage } from '../lib/usage';
import { readFilters, writeFilters, type Filters, type DateRange } from '../lib/filters';

const number = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const colors = ['#7685a5', '#8d63ce', '#cc8455', '#78a595', '#c0a655', '#e06f59', '#668dbd', '#bd779e'];
const dateLabel = (s: string) => new Date(s + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
function Delta({ current, previous, available, unit = '%', days }: { current: number; previous: number | null; available: boolean; unit?: string; days: number }) {
  if (!available || previous == null || previous === 0) return <span className="muted">Comparison unavailable</span>;
  const value = unit === 'pp' ? current - previous : (current - previous) / previous * 100;
  return <span className="delta">{value >= 0 ? '↗ +' : '↘ '}{value.toFixed(2)}{unit} <span className="muted">vs previous {days} {days === 1 ? 'day' : 'days'}</span></span>;
}
function LatencyChart({ data }: { data: Usage }) {
  const dayCount = (Date.parse(data.range.to) - Date.parse(data.range.from)) / 86400000 + 1;
  const days = Array.from({ length: dayCount }, (_, i) => new Date(Date.parse(data.range.from) + i * 86400000).toISOString().slice(0, 10));
  const services = data.table.map(r => r.service).sort();
  const max = Math.max(100, ...data.records.map(r => r.p95_ms ?? 0));
  const ceiling = Math.ceil(max / 250) * 250;
  const x = (i: number) => dayCount === 1 ? 455 : 58 + i * (794 / (dayCount - 1));
  const y = (v: number) => 220 - v / ceiling * 185;
  return <>
    <svg viewBox="0 0 890 265" role="img" aria-label={`Daily p95 latency by service, ${dateLabel(data.range.from)} to ${dateLabel(data.range.to)}. Missing values appear as gaps.`}>
      {[0, 1, 2, 3, 4].map(i => { const value = ceiling * i / 4; return <g key={i}><line x1="58" x2="852" y1={y(value)} y2={y(value)} stroke="#eae9e5" strokeDasharray="3 5" /><text x="44" y={y(value) + 4} textAnchor="end" className="axis">{Math.round(value)}</text></g>; })}
      {days.map((day, i) => (i === 0 || i === days.length - 1 || i % Math.ceil(days.length / 7) === 0) && <text key={day} x={x(i)} y="248" textAnchor="middle" className="axis">{dateLabel(day)}</text>)}
      {services.map(service => {
        const color = colors[data.services.indexOf(service) % colors.length];
        const values = days.map(day => data.records.find(r => r.service === service && r.date === day)?.p95_ms ?? null);
        let path = ''; let connected = false;
        values.forEach((v, i) => { if (v == null) { connected = false; return; } path += `${connected ? ' L' : ' M'}${x(i)},${y(v)}`; connected = true; });
        return <g key={service}><path d={path} fill="none" stroke={color} strokeWidth={service === 'search' ? 3 : 2} strokeLinejoin="round" />{values.map((v, i) => v == null ? null : <circle key={i} cx={x(i)} cy={y(v)} r="3.5" fill={color} stroke="white" strokeWidth="1.5"><title>{service} · {days[i]} · {v} ms</title></circle>)}</g>;
      })}
    </svg>
    <div className="legend">{services.map(service => <span key={service}><i style={{ background: colors[data.services.indexOf(service) % colors.length] }} />{service}</span>)}</div>
  </>;
}
export default function Dashboard({ initial, initialFilters, defaultRange, initialNotice }: { initial: Usage; initialFilters: Filters; defaultRange: DateRange; initialNotice: string }) {
  const [data, setData] = useState(initial);
  const [service, setService] = useState(initialFilters.service);
  const [query, setQuery] = useState(initialFilters.q);
  const [filterNotice, setFilterNotice] = useState(initialNotice);
  const [range, setRange] = useState({ from: initial.range.from, to: initial.range.to });
  const [draftFrom, setDraftFrom] = useState(initial.range.from);
  const [draftTo, setDraftTo] = useState(initial.range.to);
  const [dateError, setDateError] = useState('');
  const resetFilters = () => {
    setService(''); setQuery(''); setDateError(''); setFilterNotice('');
    setDraftFrom(defaultRange.from); setDraftTo(defaultRange.to);
    setRange({ ...defaultRange });
  };
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const mounted = useRef(false);
  useEffect(() => {
    const restore = () => {
      const { filters, notice } = readFilters(new URLSearchParams(window.location.search), {
        services: initial.services, defaultRange, datasetRange: initial.datasetRange,
      });
      setService(filters.service); setQuery(filters.q);
      setRange({ from: filters.from, to: filters.to });
      setDraftFrom(filters.from); setDraftTo(filters.to);
      setDateError(''); setFilterNotice(notice);
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [initial.services, initial.datasetRange, defaultRange]);
  useEffect(() => {
    const url = new URL(window.location.href);
    url.search = writeFilters(url.searchParams, { service, q: query, ...range }).toString();
    // Replace rather than push: typing a search must not add a history entry per key.
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
    if (!mounted.current) { mounted.current = true; return; }
    const controller = new AbortController();
    setLoading(true); setError('');
    const params = new URLSearchParams({ from: range.from, to: range.to });
    if (service) params.set('service', service);
    if (query.trim()) params.set('q', query.trim());
    const timer = setTimeout(() => { fetch(`/api/usage?${params}`, { signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error('Could not load service usage. Please try again.'); return response.json() as Promise<Usage>; })
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(e => { if (e.name !== 'AbortError') setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [service, query, range, attempt]);
  const periodDays = (Date.parse(data.range.to) - Date.parse(data.range.from)) / 86400000 + 1;
  const completePrevious = data.previousCoverage === data.expectedPrevious;
  const missing = data.quality.missingDays;
  return <div className="shell">
    <aside className="sidebar">
      <a className="brand" href="/" aria-label="Service Pulse home"><span className="brand-mark">▥</span> pulse<span className="brand-dot">.</span></a>
      <div className="workspace"><span className="workspace-icon">O</span><div>Operations<div className="workspace-sub">Service workspace</div></div><span className="workspace-arrow">⌄</span></div>
      <div className="nav-label">WORKSPACE</div>
      <nav aria-label="Main navigation"><a className="nav-active" href="/" aria-current="page"><span>▦</span> Overview <span className="nav-dot" /></a><a href="#services"><span>▤</span> Services <span className="nav-count">8</span></a><a href="#data-quality"><span>◇</span> Data quality</a></nav>
      <div className="sidebar-bottom"><span className="snapshot-dot" /> Historical snapshot<p>October 2026 · 30 days</p><div className="profile"><span className="avatar">OP</span><div>Operations lead<small>Morning workspace</small></div></div></div>
    </aside>
    <main>
      <header className="topbar"><span>Workspace <span className="slash">/</span> <strong>Overview</strong></span><span className="snapshot-label"><span /> Local dataset</span></header>
      <div className="content">
        <div className="heading-row"><div><div className="eyebrow">YOUR MORNING CHECK-IN</div><h1>The service overview.</h1><p className="subtitle">A little clarity before the day gets busy.</p></div><div className="period"><span>▣</span><div>{dateLabel(data.range.from)} – {dateLabel(data.range.to)}, {data.range.to.slice(0, 4)}<small>{periodDays} {periodDays === 1 ? 'day' : 'days'} selected</small></div></div></div>
        <section className="filters" aria-label="Usage filters">
          <div className="filterbar"><div className="view-label"><span className="snapshot-dot" /> Usage & health</div><div className="service-filters"><label className="search-field" htmlFor="search">Search services<input id="search" type="search" placeholder="Search services…" value={query} onChange={e => setQuery(e.target.value)} /></label><label htmlFor="service">Service <select id="service" value={service} onChange={e => setService(e.target.value)}>{['', ...initial.services].map(s => <option key={s} value={s}>{s || 'All services'}</option>)}</select></label></div></div>
          <form className="date-filters" onSubmit={e => {
            e.preventDefault();
            if (!draftFrom || !draftTo || draftFrom > draftTo) { setDateError('Start date must be on or before end date.'); return; }
            setDateError(''); setRange({ from: draftFrom, to: draftTo });
          }}>
            <label htmlFor="from">From<input id="from" type="date" required min={initial.datasetRange.from} max={initial.datasetRange.to} value={draftFrom} onChange={e => setDraftFrom(e.target.value)} aria-describedby={dateError ? 'date-error' : undefined} /></label>
            <label htmlFor="to">To<input id="to" type="date" required min={initial.datasetRange.from} max={initial.datasetRange.to} value={draftTo} onChange={e => setDraftTo(e.target.value)} aria-describedby={dateError ? 'date-error' : undefined} /></label>
            <button className="apply-filters" type="submit">Apply dates</button><button className="reset-filters" type="button" onClick={resetFilters}>Reset filters</button><span className="date-hint">Compared with the preceding equal-length period</span>
          </form>
          {filterNotice && <p role="status" className="date-error">{filterNotice}</p>}
          {dateError && <p id="date-error" role="alert" className="date-error">{dateError}</p>}
        </section>
        <div role="status" className="sr-only">{loading ? 'Loading service usage' : `${data.table.length} services loaded`}</div>
        {error ? <div className="error" role="alert">{error} <button onClick={() => setAttempt(n => n + 1)}>Retry</button></div> : <div aria-busy={loading} className={loading ? 'dashboard loading' : 'dashboard'}>
          {loading && <div className="loading-label">Updating overview…</div>}
          {!data.records.length ? <div className="panel empty"><h2>No matching usage</h2><p>Try another service, search term, or date range.</p><button className="reset-filters" onClick={resetFilters}>Reset filters</button></div> : <>
            <section className="metrics" aria-label="Key metrics">
              <article className="metric"><div className="metric-label">Total requests <span>↗</span></div><div className="metric-value" title={number.format(data.summary.requests)}>{compact.format(data.summary.requests)}<span className="mini-bars">▂▃▂▄▅▄▆▅▇</span></div><Delta days={periodDays} current={data.summary.requests} previous={data.previous.requests} available={completePrevious && !missing} /></article>
              <article className="metric"><div className="metric-label">Error rate <span>◎</span></div><div className="metric-value">{data.summary.errorRate?.toFixed(2) ?? '—'}<span className="metric-unit">%</span></div><Delta days={periodDays} current={data.summary.errorRate ?? 0} previous={data.previous.errorRate} available={completePrevious && !missing} unit="pp" /></article>
              <article className="metric"><div className="metric-label">Recorded cost <span>$</span></div><div className="metric-value">{money.format(data.summary.cost)}</div>{data.summary.costIncomplete || missing ? <span className="caution-text">Incomplete · some usage or cost is unavailable</span> : <Delta days={periodDays} current={data.summary.cost} previous={data.previous.cost} available={completePrevious && !data.previous.costIncomplete} />}</article>
            </section>
            <section className="insight" aria-label="Latency trend signals"><span className="insight-icon">✧</span><div><div className="insight-label">ON YOUR RADAR <span>Trend signal</span></div>{data.alerts.length ? <><h2>{data.alerts[0].service} is slowing down</h2><p>Average daily p95 is <strong>{data.alerts[0].latencyChange!.toFixed(0)}% higher</strong> than the previous {periodDays} {periodDays === 1 ? 'day' : 'days'}.{data.alerts.length > 1 && ` ${data.alerts.length - 1} more service(s) also increased by at least 25%.`} A good place to start your review.</p></> : <><h2>No major latency increases</h2><p>No service with comparison data crossed the 25% increase threshold.</p></>}</div>{data.alerts.length > 0 && <button className="inspect" onClick={() => setService(data.alerts[0].service)}>Inspect service <span>↗</span></button>}</section>
            <section className="panel chart-panel"><div className="panel-heading"><div><h2>Latency over time <span className="tag">p95</span></h2><p>Daily service latency. Lower is better.</p></div><span className="chart-unit">MILLISECONDS</span></div><LatencyChart data={data} /><p className="chart-note">Each point is a daily p95; trend signals compare daily averages, not an overall percentile.</p></section>
            <section className="panel services-panel" id="services"><div className="panel-heading"><div><h2>Service breakdown <span className="count">{data.table.length}</span></h2><p>Your services, with rising latency first.</p></div><span className="table-hint">Select a service to focus ↗</span></div><div className="table-scroll"><table><thead><tr><th>Service</th><th>Requests</th><th>Error rate</th><th>Latest p95</th><th>Cost</th><th>Latency trend</th></tr></thead><tbody>{data.table.map(row => <tr key={row.service}><td><button className="service-button" onClick={() => setService(row.service)}><span className="service-icon" style={{ color: colors[data.services.indexOf(row.service) % colors.length] }}>▧</span>{row.service}</button><small>{row.coverage}/{row.expected} daily records</small></td><td>{compact.format(row.requests)}</td><td>{row.errorRate?.toFixed(2) ?? '—'}%</td><td title={row.latestP95Date ? `Last available: ${row.latestP95Date}` : 'Unavailable'}>{row.latestP95 == null ? '—' : `${number.format(row.latestP95)} ms`}</td><td>{money.format(row.cost)}{(row.costIncomplete || row.coverage < row.expected) && <span title="Incomplete cost" className="caution-text"> *</span>}</td><td>{row.latencyChange == null ? <span className="muted">Unavailable</span> : <span className={`trend ${row.latencyChange >= 25 ? 'rising' : row.latencyChange < 0 ? 'falling' : ''}`}>{row.latencyChange >= 0 ? '↗ +' : '↘ '}{row.latencyChange.toFixed(1)}%</span>}</td></tr>)}</tbody></table></div></section>
          </>}
        </div>}
        <details className="quality" id="data-quality"><summary><span>◇</span> A note on data quality <span className="quality-pill">{initial.quality.issues.length} adjustments</span><span className="details-caret">⌄</span></summary><div className="quality-body"><p>Dataset-wide adjustments are listed below. Missing values remain unavailable; excluded rows are not included in totals.</p><ul>{initial.quality.issues.map((issue, i) => <li key={i}><strong>{issue.date} · {issue.service}:</strong> {issue.message}</li>)}</ul><p>{missing > 0 ? `${missing} daily record(s) missing in this view. Totals are partial.` : 'All expected daily records are present in this view.'} Headline comparisons are hidden when either period has missing daily records.</p>{data.previousCoverage < data.expectedPrevious && <p>The previous period is missing {data.expectedPrevious - data.previousCoverage} daily record(s); headline comparisons are unavailable.</p>}<p>Latency trends use available daily measurements; missing latency is omitted from averages and left as a gap in the chart.</p></div></details>
        <footer><span>Service Pulse <span className="footer-dot">·</span> A calmer start to operations.</span><span>Snapshot ends {dateLabel(initial.datasetRange.to)}, {initial.datasetRange.to.slice(0, 4)}</span></footer>
      </div>
    </main>
  </div>;
}
