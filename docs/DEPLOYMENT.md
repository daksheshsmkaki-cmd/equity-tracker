# Deployment

## 0. GitHub Pages (live demo, deployed)
https://daksheshsmkaki-cmd.github.io/equity-tracker/ — built by `.github/workflows/pages.yml` (`npm run build:pages`: static export with base path `/<repo>`, server routes excluded, SEC snapshots copied to `public/data/sec`). Smoke-test any build with:

```bash
npx tsx scripts/smoke-static.ts https://daksheshsmkaki-cmd.github.io/equity-tracker
```

The steps below are for the full app with server routes (not deployed).

## 1. Demo-only (no database)
1. Push the repository to GitHub.
2. Import it in Vercel (framework: Next.js). Set `DEMO_MODE=true` and `SEC_USER_AGENT="Your Name you@example.com"`. Optionally set `ANTHROPIC_API_KEY` plus conservative `CLAUDE_DEMO_REQUESTS_PER_10MIN` / `CLAUDE_DAILY_TOKEN_BUDGET`.
3. Deploy. The public demo needs nothing else: demo state lives in each visitor's browser.

## 2. Private workspace (Supabase)
1. Create a Supabase project. Install the CLI, then link the project and push the migrations:

```bash
supabase link --project-ref <ref>
```

```bash
supabase db push
```

2. Load the seed data:

```bash
psql "$SUPABASE_DB_URL" -f supabase/seed/seed.sql
```

3. Enable email (magic link) auth and add your site URL to the redirect allowlist.
4. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` (server only) in Vercel.
5. Optional scheduling via `pg_cron`: run the commented block in `supabase/migrations/20261129000100_storage_and_cron.sql`.

## 3. Scheduled monitoring
Set `CRON_SECRET` in Vercel; `vercel.json` already declares the cron. Persistence for the server monitor on serverless hosts requires the Supabase-backed store (see MONITORING.md).

## 4. Workbook worker (optional)
Build and run the worker image, then set `WORKBOOK_WORKER_URL` and `WORKBOOK_WORKER_SECRET` on the web app:

```bash
docker build --target worker -t equity-tracker-worker .
```

```bash
docker run -p 8787:8787 -e WORKBOOK_WORKER_SECRET=... --memory 1g --cpus 1 --read-only equity-tracker-worker
```

Or run everything locally with Compose:

```bash
docker compose up --build
```

## Environment validation
`npm run check:env` lists configured integrations without printing secrets. `GET /api/status` reports the same booleans.

## CI
`.github/workflows/ci.yml` runs lint, typecheck, unit/integration tests, production build and Playwright on every push and pull request.

**Status:** the Dockerfile and Compose file have not been built in this environment (Docker unavailable). No deployment has been performed.
