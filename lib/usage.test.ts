import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanData, getUsage, latencyChange, summarize, type Row } from './usage';
import { GET } from '../app/api/usage/route';
const row: Row = { date: '2026-10-24', service: 'search', region: 'ap-southeast-1', requests: 100, errors: 10, cost_usd: 5, p95_ms: 100 };

test('removes only exact duplicates, without modifying source rows', () => {
  const input = [row, { ...row }, { ...row, requests: 200 }];
  const result = cleanData(input);
  assert.equal(result.rows.length, 2);
  assert.equal(result.issues.length, 1);
  assert.equal(input.length, 3);
});
test('quarantines ambiguous casing rather than assigning a service', () => {
  const result = cleanData([row, { ...row, service: 'Payments-API' }]);
  assert.deepEqual(result.rows, [row]);
  assert.match(result.issues[0].message, /quarantined/);
});
test('missing latency stays null and negative cost is excluded independently', () => {
  const result = cleanData([{ ...row, p95_ms: null, cost_usd: -5 }]);
  assert.equal(result.rows[0].p95_ms, null);
  assert.equal(result.rows[0].cost_usd, null);
  assert.equal(result.rows[0].requests, 100);
  assert.equal(result.issues.length, 2);
  assert.equal(summarize(result.rows).cost, 0);
  assert.equal(summarize(result.rows).costIncomplete, true);
});
test('error rate is weighted by requests, not daily percentages', () => {
  assert.equal(summarize([row, { ...row, requests: 900, errors: 0 }]).errorRate, 1);
  assert.equal(summarize([{ ...row, requests: 0, errors: 0 }]).errorRate, null);
});
test('latency comparisons omit missing values, preserve zero, and need a baseline', () => {
  assert.equal(latencyChange([{ ...row, p95_ms: 150 }, { ...row, p95_ms: null }], [row]), 50);
  assert.equal(latencyChange([{ ...row, p95_ms: 0 }], [row]), -100);
  assert.equal(latencyChange([row], []), null);
  assert.equal(latencyChange([row], [{ ...row, p95_ms: 0 }]), null);
});
test('dataset defaults, cleaning, and missing coverage match the supplied snapshot', () => {
  const result = getUsage();
  assert.equal(result.services.length, 8);
  assert.deepEqual(result.range, { from: '2026-10-24', to: '2026-10-30', previousFrom: '2026-10-17', previousTo: '2026-10-23' });
  assert.equal(result.quality.issues.length, 5);
  assert.equal(result.records.length, 56);
  assert.equal(result.previousCoverage, 55);
  assert.ok(result.alerts.some(r => r.service === 'search'));
  const all = getUsage({ from: '2026-10-01', to: '2026-10-30' });
  assert.equal(all.records.length, 239);
  assert.equal(all.quality.missingDays, 1);
  assert.equal(all.summary.costIncomplete, true);
});
test('service and inclusive date filters update records, totals, and trends together', () => {
  const result = getUsage({ service: 'search', from: '2026-10-24', to: '2026-10-25' });
  assert.equal(result.records.length, 2);
  assert.ok(result.records.every(r => r.service === 'search'));
  assert.equal(result.table.length, 1);
  assert.equal(result.summary.requests, result.records.reduce((n, r) => n + r.requests, 0));
  assert.equal(result.range.previousFrom, '2026-10-22');
  assert.equal(result.range.previousTo, '2026-10-23');
});
test('invalid service, impossible dates, reversed and excessive ranges are rejected', () => {
  for (const filters of [{ service: 'unknown' }, { from: '2026-02-30' }, { from: 'bad' }, { from: '2026-10-30', to: '2026-10-01' }, { from: '2020-01-01', to: '2026-10-30' }]) assert.throws(() => getUsage(filters));
});
test('a valid empty range has no fabricated measurements', () => {
  const result = getUsage({ from: '2027-01-01', to: '2027-01-07' });
  assert.equal(result.records.length, 0);
  assert.equal(result.summary.errorRate, null);
  assert.equal(result.alerts.length, 0);
});
test('API returns filtered data and useful 400 errors', async () => {
  const response = GET(new Request('http://localhost/api/usage?service=search'));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.table.length, 1);
  assert.equal(body.table[0].service, 'search');
  const bad = GET(new Request('http://localhost/api/usage?service=unknown'));
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, 'Unknown service.');
});

test('service search is case-insensitive, trimmed, and matches substrings', () => {
  const result = getUsage({ q: '  API  ' });
  assert.deepEqual(result.table.map(r => r.service).sort(), ['auth-api', 'payments-api']);
  assert.equal(result.records.length, 14);
  assert.equal(result.expectedPrevious, 14);
  assert.equal(result.quality.missingDays, 0);
  assert.equal(result.summary.requests, result.records.reduce((sum, r) => sum + r.requests, 0));
});
test('search intersects service and date filters, including a single day', () => {
  const result = getUsage({ q: 'PAY', service: 'payments-api', from: '2026-10-24', to: '2026-10-24' });
  assert.equal(result.records.length, 1);
  assert.equal(result.table.length, 1);
  assert.equal(result.range.previousFrom, '2026-10-23');
  assert.equal(result.range.previousTo, '2026-10-23');
  assert.equal(result.table[0].expected, 1);
  assert.equal(getUsage({ q: 'search', service: 'auth-api' }).records.length, 0);
});
test('no search matches produces an empty view without missing coverage', () => {
  const result = getUsage({ q: 'does-not-exist' });
  assert.equal(result.records.length, 0);
  assert.equal(result.table.length, 0);
  assert.equal(result.alerts.length, 0);
  assert.equal(result.quality.missingDays, 0);
  assert.equal(result.summary.errorRate, null);
});
test('API supports search together with arbitrary inclusive ranges', async () => {
  const response = GET(new Request('http://localhost/api/usage?q=API&from=2026-10-01&to=2026-10-30'));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.records.length, 60);
  assert.equal(body.table.length, 2);
  assert.deepEqual(body.datasetRange, { from: '2026-10-01', to: '2026-10-30' });
  assert.equal(body.expectedPrevious, 60);
  const bad = GET(new Request('http://localhost/api/usage?from=2026-10-30&to=2026-10-01'));
  assert.equal(bad.status, 400);
});
