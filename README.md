# Service Pulse

A small Next.js dashboard and API for the supplied usage data.

```sh
npm install
npm run dev
```

Open http://localhost:3000. Run `npm test` for data tests and `npm run build` for a production check.

API: `/api/usage?service=search&from=2026-10-24&to=2026-10-30` (all filters optional; `q=api` searches service names).

Use From/To and Apply dates to change the period; search and service filters update automatically. Reset restores the latest seven days. Filters are saved in the URL for bookmarking and refresh.

Data notes:
- Defaults to the dataset’s latest seven days, compared with the preceding equal-length period.
- Removes one exact duplicate and quarantines the ambiguous `Payments-API` row.
- Leaves missing latency as gaps; excludes negative cost and marks affected totals incomplete.
- Error rate is request-weighted. Latency trends compare averages of daily p95s, not overall percentiles; a 25% increase triggers a signal.
