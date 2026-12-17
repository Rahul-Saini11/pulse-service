import Dashboard from './dashboard';
import { getUsage } from '../lib/usage';
import { readFilters } from '../lib/filters';

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const defaults = getUsage();
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) params.set(key, first);
  }
  const defaultRange = { from: defaults.range.from, to: defaults.range.to };
  const { filters, notice } = readFilters(params, { services: defaults.services, defaultRange, datasetRange: defaults.datasetRange });
  return <Dashboard initial={getUsage(filters)} initialFilters={filters} defaultRange={defaultRange} initialNotice={notice} />;
}
