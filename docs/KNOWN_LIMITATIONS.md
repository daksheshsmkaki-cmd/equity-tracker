# Known limitations

**Not verified**
- Live Claude API calls (no key in the development environment). The integration follows the SDK documentation; run `npm run test:claude-live` with a key.
- Supabase against a real project: migrations, RLS and triggers are tested on PGlite with stubbed `auth`/`storage` schemas; the browser persistence code (`lib/persistence/supabase.ts`) has not run against Supabase.
- Docker images and Compose; any deployment.
- Market-data provider adapters against live keys.

**Not implemented**
- Supabase-backed store for the server disclosure monitor (the file store is ephemeral on serverless hosts).
- Full private-workspace sync: only coverage, theses/versions, rules and notes are pushed; scenarios, alerts, catalysts and evidence stay in browser storage.
- Email notifications (configuration only).
- PDF text extraction (text uploads and manual excerpts only).
- Native editable Excel chart objects in exports (data is exported; charts are PNG/SVG).
- Formula editing in the viewer; LibreOffice-based recalculation; see EXCEL_COMPATIBILITY.md for unsupported Excel features.
- Intraday (1D) price data; real-company prices without a configured provider.
- News, litigation and regulatory monitoring.
- Claude-assisted assumption classification uses the chat panel rather than a dedicated structured-output pass; heuristic detection is the primary mapper.

**Behavioural notes**
- Demo data is per-browser (localStorage + IndexedDB) and is cleared by "Reset".
- "Today" for monitoring is UTC.
- The in-memory rate limiter and token budget are per server instance.
- Healthcare KPIs disclosed only in MD&A text (e.g. HCA equivalent admissions) are left unavailable rather than estimated.
