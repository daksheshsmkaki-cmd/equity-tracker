# Monitoring

## What runs
`runMonitoring(workspace, asOf)` evaluates every enabled rule, catalyst deadline and holding period and returns **new** alerts (deduplicated by a stable key: rule + result + periods; catalyst id + window; thesis + review date).

| Where | Trigger | Scope |
|---|---|---|
| Public demo | "Sync" button / first visit | Browser-local evaluation of synthetic data. Not a background service. |
| Server | `GET /api/cron/monitor` with `Authorization: Bearer $CRON_SECRET` | `workers/disclosure-monitor/monitor.ts` |
| CLI / container | `npm run worker:monitor` | same |

## Server monitor steps
1. Load active coverage (with SEC CIK).
2. Fetch SEC submissions; diff against processed accessions (first run records a baseline and does not alert on history).
3. New 10-K/10-Q/8-K → disclosure alert; for 10-K/10-Q extract quarterly observations (revenue, YoY growth, derived EBITDA margin, labour ratio, EPS) from XBRL facts of that accession.
4. Evaluate rules, catalysts and holding periods.
5. Persist alerts (deduplicated), observations, processed accessions and a sync record; failures become `sync_failure` alerts and the run is marked partial/failed.
6. A 10-minute lease prevents overlapping runs; state is written atomically.

## Frequency & limitations
- `vercel.json` schedules the endpoint daily at 13:00 UTC (Vercel Hobby allows daily crons). `supabase/migrations/…_storage_and_cron.sql` documents a `pg_cron` + `pg_net` schedule (every 6 hours) as an alternative.
- The bundled `FileStore` writes `.data/monitor-state.json`. On serverless hosts that filesystem is ephemeral, so a persistent store is required in production: map `MonitorState` to the Supabase tables (`alerts`, `seen_filings`, `financial_observations`, `sync_records`) with the service-role key. That adapter is **not yet implemented**.
- Market prices are only refreshed if a provider is configured. News, litigation and regulatory feeds are **not** monitored; regulatory catalysts require analyst verification.
- Email delivery is not implemented; delivery status is recorded as in-app only.
