import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFilters, writeFilters } from './filters';
import { getUsage } from './usage';
const defaults = getUsage();
const options = { services: defaults.services, defaultRange: { from: defaults.range.from, to: defaults.range.to }, datasetRange: defaults.datasetRange };

test('a bookmark round-trips the service, applied dates, and encoded search', () => {
  const filters = { service: 'payments-api', q: ' PAY & API + /? ', from: '2026-10-08', to: '2026-10-22' };
  const encoded = writeFilters(new URLSearchParams(), filters).toString();
  assert.deepEqual(readFilters(new URLSearchParams(encoded), options), { filters, notice: '' });
});
test('an empty URL restores the latest seven days and no service or search', () => {
  assert.deepEqual(readFilters(new URLSearchParams(), options).filters, { service: '', q: '', ...options.defaultRange });
});
test('invalid bookmarked services and dates fall back safely with a notice', () => {
  for (const range of ['from=2026-02-30', 'to=bad', 'from=2026-10-30&to=2026-10-01', 'from=2026-09-01', 'to=2026-11-01']) {
    const { filters, notice } = readFilters(new URLSearchParams(`service=unknown&q=api&${range}`), options);
    assert.deepEqual(filters, { service: '', q: 'api', ...options.defaultRange });
    assert.match(notice, /Unknown service/);
    assert.match(notice, /Invalid date range/);
  }
});
test('reset removes service and search while preserving unrelated URL parameters', () => {
  const params = writeFilters(new URLSearchParams('service=search&q=slow&from=2026-10-01&tag=morning'), { service: '', q: '', ...options.defaultRange });
  assert.equal(params.get('service'), null);
  assert.equal(params.get('q'), null);
  assert.equal(params.get('tag'), 'morning');
  assert.equal(params.get('from'), '2026-10-24');
  assert.equal(params.get('to'), '2026-10-30');
});
test('opening a saved view produces the matching dataset immediately', () => {
  const { filters } = readFilters(new URLSearchParams('service=payments-api&q=PAY&from=2026-10-08&to=2026-10-10'), options);
  const usage = getUsage(filters);
  assert.equal(usage.records.length, 3);
  assert.equal(usage.table[0].service, 'payments-api');
  assert.equal(usage.range.from, '2026-10-08');
  assert.equal(usage.range.to, '2026-10-10');
});
