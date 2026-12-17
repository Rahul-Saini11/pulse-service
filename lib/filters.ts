/** URL helpers stay independent of the dataset so the client does not bundle it. */
export type Filters = { service: string; q: string; from: string; to: string };
export type DateRange = { from: string; to: string };
export type FilterOptions = { services: string[]; defaultRange: DateRange; datasetRange: DateRange };
const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export function readFilters(params: URLSearchParams, options: FilterOptions) {
  const filters: Filters = {
    service: params.get('service') || '', q: params.get('q') || '',
    from: params.get('from') || options.defaultRange.from,
    to: params.get('to') || options.defaultRange.to,
  };
  const notices: string[] = [];
  if (filters.service && !options.services.includes(filters.service)) {
    filters.service = ''; notices.push('Unknown service in the URL; showing all services.');
  }
  if (!validDate(filters.from) || !validDate(filters.to) || filters.from > filters.to
    || filters.from < options.datasetRange.from || filters.to > options.datasetRange.to) {
    filters.from = options.defaultRange.from; filters.to = options.defaultRange.to;
    notices.push('Invalid date range in the URL; showing the latest seven days.');
  }
  return { filters, notice: notices.join(' ') };
}

export function writeFilters(params: URLSearchParams, filters: Filters) {
  const result = new URLSearchParams(params);
  for (const key of ['service', 'q', 'from', 'to'] as const) {
    if (filters[key]) result.set(key, filters[key]);
    else result.delete(key);
  }
  return result;
}
