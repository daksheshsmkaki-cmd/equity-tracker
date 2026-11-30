-- Equity Tracker — initial schema (Supabase / PostgreSQL 15+)
-- Every row belongs to a workspace; row-level security restricts access to workspace members.
-- Financial reporting periods (period_start/period_end) are stored separately from publication dates (filed_at),
-- so "as of" queries can reconstruct what was known on any date.

-- gen_random_uuid() is built into PostgreSQL 13+ (no extension required).

-- ---------------------------------------------------------------- users & workspaces
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references auth.users (id) on delete cascade,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'analyst' check (role in ('owner', 'analyst', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create or replace function public.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = auth.uid());
$$;

-- ---------------------------------------------------------------- companies & coverage
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  ticker text not null,
  name text not null,
  cik integer,
  sector text,
  industry text,
  fiscal_year_end text,
  is_fictional boolean not null default false,
  created_at timestamptz not null default now(),
  unique (ticker)
);

create table public.coverage_records (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  ticker text not null,
  company_name text not null,
  status text not null check (status in ('screening', 'research', 'monitoring', 'active', 'under_review', 'archived', 'exited')),
  position_status text not null default 'none' check (position_status in ('none', 'active', 'exited')),
  data_basis text not null default 'sec' check (data_basis in ('sec', 'synthetic', 'manual')),
  cik integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, ticker)
);

create table public.positions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  ticker text not null,
  thesis_id text,
  entry_date date not null,
  entry_price numeric,
  horizon_months integer not null,
  original_review_date date not null,
  current_review_date date not null,
  exit_date date,
  exit_price numeric,
  exit_reasoning text,
  extensions jsonb not null default '[]',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- financial data
create table public.financial_metrics (
  id text primary key,
  label text not null,
  statement text check (statement in ('income', 'balance', 'cashflow', 'kpi', 'derived')),
  unit text not null,
  xbrl_concepts text[] not null default '{}'
);

create table public.source_documents (
  id text not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  ticker text,
  title text not null,
  publisher text,
  document_type text not null,
  url text,
  accession_number text,
  published_at date,
  retrieved_at timestamptz not null default now(),
  storage_path text,
  untrusted boolean not null default true,
  primary key (workspace_id, id)
);

create table public.source_excerpts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  source_id text not null,
  text text not null,
  page integer,
  foreign key (workspace_id, source_id) references public.source_documents (workspace_id, id) on delete cascade
);

create table public.financial_observations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces (id) on delete cascade, -- null = shared public SEC data
  ticker text not null,
  metric_id text not null,
  concept text,
  unit text not null,
  period_start date,
  period_end date not null,
  period_type text not null check (period_type in ('FY', 'Q', 'YTD', 'I')),
  fiscal_year integer,
  fiscal_period text,
  value numeric not null,
  form text,
  accession_number text,
  filed_at date not null,
  source_url text,
  basis text not null check (basis in ('reported', 'derived', 'company_adjusted', 'manual', 'synthetic')),
  derivation text,
  verification text not null default 'verified' check (verification in ('verified', 'unverified', 'requires_verification')),
  created_at timestamptz not null default now(),
  unique nulls not distinct (workspace_id, ticker, metric_id, period_start, period_end, accession_number)
);
create index financial_observations_asof on public.financial_observations (ticker, metric_id, period_end, filed_at);

create table public.market_prices (
  ticker text not null,
  trade_date date not null,
  open numeric, high numeric, low numeric,
  close numeric not null,
  adj_close numeric,
  volume bigint,
  dividend numeric,
  provider text not null,
  adjustment text not null,
  retrieved_at timestamptz not null default now(),
  primary key (ticker, trade_date, provider)
);

create table public.research_notes (
  id text not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  ticker text,
  title text not null,
  body text not null default '',
  kind text not null default 'note',
  tags text[] not null default '{}',
  done boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (workspace_id, id)
);

-- ---------------------------------------------------------------- workbooks & models
create table public.workbooks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  sha256 text not null,
  file_name text not null,
  storage_path text not null,
  size_bytes integer not null check (size_bytes <= 26214400),
  ticker text,
  compatibility jsonb,
  uploaded_at timestamptz not null default now(),
  unique (workspace_id, sha256)
);

create table public.workbook_versions (
  id uuid primary key default gen_random_uuid(),
  workbook_id uuid not null references public.workbooks (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('original', 'modified_export', 'scenario_export')),
  storage_path text,
  edits jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table public.workbook_mappings (
  workbook_id uuid primary key references public.workbooks (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  outputs text[] not null default '{}',
  series text[] not null default '{}',
  confirmed_at timestamptz,
  confirmed_by uuid references auth.users (id)
);

create table public.model_assumptions (
  id uuid primary key default gen_random_uuid(),
  workbook_id uuid not null references public.workbooks (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  cell_ref text not null,
  label text not null,
  period text,
  category text,
  value_type text not null,
  original_value numeric not null,
  min_value numeric, max_value numeric, step numeric,
  confirmed boolean not null default false,
  source text not null default 'heuristic' check (source in ('heuristic', 'claude', 'analyst')),
  unique (workbook_id, cell_ref)
);

create table public.calculation_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  workbook_id uuid references public.workbooks (id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed')),
  request jsonb not null,
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table public.scenarios (
  id text not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  workbook_id uuid references public.workbooks (id) on delete cascade,
  name text not null,
  kind text not null,
  outputs jsonb not null default '{}',
  reasoning text,
  claude_suggestion text,
  status text not null default 'draft' check (status in ('draft', 'approved', 'rejected')),
  parent_id text,
  calculated_at timestamptz not null default now(),
  exports jsonb not null default '[]',
  primary key (workspace_id, id)
);

create table public.scenario_edits (
  workspace_id uuid not null,
  scenario_id text not null,
  cell_ref text not null,
  original_value numeric,
  revised_value numeric not null,
  primary key (workspace_id, scenario_id, cell_ref),
  foreign key (workspace_id, scenario_id) references public.scenarios (workspace_id, id) on delete cascade
);

create table public.valuation_models (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  ticker text not null,
  method text not null,
  inputs jsonb not null,
  created_at timestamptz not null default now()
);

create table public.valuation_versions (
  id uuid primary key default gen_random_uuid(),
  valuation_model_id uuid not null references public.valuation_models (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  outputs jsonb not null,
  price_target numeric,
  reason text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- theses & monitoring
create table public.investment_theses (
  id text not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  ticker text not null,
  status text not null check (status in ('draft', 'approved', 'under_review', 'closed')),
  title text not null,
  content jsonb not null,
  position jsonb,
  current_price_target numeric,
  created_at timestamptz not null default now(),
  primary key (workspace_id, id)
);

create table public.thesis_versions (
  workspace_id uuid not null,
  thesis_id text not null,
  version integer not null check (version >= 1),
  reason text not null,
  content jsonb not null,
  price_target numeric,
  created_at timestamptz not null default now(),
  primary key (workspace_id, thesis_id, version),
  foreign key (workspace_id, thesis_id) references public.investment_theses (workspace_id, id) on delete cascade
);

-- The approved baseline (version 1) is immutable.
create or replace function public.protect_baseline() returns trigger language plpgsql as $$
begin
  if old.version = 1 then
    raise exception 'thesis baseline (version 1) is immutable';
  end if;
  return new;
end $$;
create trigger thesis_versions_immutable before update or delete on public.thesis_versions
  for each row execute function public.protect_baseline();

create table public.thesis_pillars (
  id text not null,
  workspace_id uuid not null,
  thesis_id text not null,
  claim text not null,
  linked_metric text,
  linked_cell text,
  target_period text,
  detail jsonb not null default '{}',
  primary key (workspace_id, id),
  foreign key (workspace_id, thesis_id) references public.investment_theses (workspace_id, id) on delete cascade
);

create table public.forecasts (
  id text not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  thesis_id text not null,
  metric_id text not null,
  label text not null,
  original_value numeric not null,
  current_value numeric not null,
  minimum_value numeric,
  unit text not null,
  linked_cell text,
  revisions jsonb not null default '[]',
  primary key (workspace_id, id)
);

create table public.monitoring_rules (
  id text not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  ticker text not null,
  thesis_id text,
  assumption_id text,
  name text not null,
  condition jsonb not null,
  action text not null,
  severity text not null check (severity in ('info', 'low', 'medium', 'high')),
  enabled boolean not null default true,
  primary key (workspace_id, id)
);

create table public.rule_evaluations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  rule_id text not null,
  as_of date not null,
  result text not null check (result in ('true', 'false', 'unknown')),
  evidence jsonb not null,
  dedupe_key text not null,
  evaluated_at timestamptz not null default now()
);

create table public.catalysts (
  id text not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  ticker text not null,
  thesis_id text,
  name text not null,
  type text not null,
  expected_start date,
  expected_end date,
  status text not null,
  event_occurred_at date,
  impact_observed_at date,
  market_recognition text not null default 'not_assessed',
  detail jsonb not null default '{}',
  primary key (workspace_id, id)
);

create table public.earnings_events (
  id text not null,
  workspace_id uuid references public.workspaces (id) on delete cascade,
  ticker text not null,
  period text not null,
  report_date date,
  filed_at date not null,
  accession_number text,
  source_url text,
  guidance jsonb,
  primary key (id)
);

create table public.earnings_reviews (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  earnings_event_id text references public.earnings_events (id),
  ticker text not null,
  comparison jsonb not null,
  commentary text,
  created_at timestamptz not null default now()
);

create table public.evidence_items (
  id text not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  ticker text not null,
  source_id text,
  summary text not null,
  classification text not null check (classification in ('supporting', 'contradictory', 'neutral', 'inconclusive')),
  link_type text not null,
  link_id text not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, id)
);

create table public.alerts (
  id text not null,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  dedupe_key text not null,
  ticker text not null,
  severity text not null,
  category text not null,
  title text not null,
  explanation text not null,
  expected text, actual text, period text, source text,
  assumption_id text, rule_id text, thesis_id text,
  suggested_action text not null,
  status text not null default 'unread' check (status in ('unread', 'read', 'acknowledged', 'resolved', 'snoozed')),
  snoozed_until date,
  created_at timestamptz not null default now(),
  primary key (workspace_id, id),
  unique (workspace_id, dedupe_key)
);

create table public.sync_records (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('manual', 'scheduled', 'demo_local')),
  status text not null check (status in ('running', 'success', 'partial', 'failed')),
  details jsonb not null default '[]',
  new_disclosures integer not null default 0,
  alerts_created integer not null default 0,
  lease_until timestamptz,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create table public.seen_filings (
  ticker text not null,
  accession_number text not null,
  form text not null,
  filed_at date not null,
  processed_at timestamptz not null default now(),
  primary key (ticker, accession_number)
);

create table public.notification_history (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  alert_id text not null,
  channel text not null check (channel in ('in_app', 'email')),
  status text not null check (status in ('delivered', 'not_configured', 'failed')),
  error text,
  sent_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- Claude usage & audit
create table public.claude_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid references auth.users (id),
  context jsonb,
  model text,
  created_at timestamptz not null default now()
);

create table public.claude_tool_calls (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.claude_sessions (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  tool_name text not null,
  input jsonb not null,
  ok boolean not null,
  error text,
  duration_ms integer,
  created_at timestamptz not null default now()
);

create table public.ai_usage_records (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces (id) on delete cascade,
  model text not null,
  input_tokens integer not null,
  output_tokens integer not null,
  cache_read_tokens integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.research_reports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  ticker text not null,
  kind text not null check (kind in ('holdings_review', 'earnings_reaction', 'thesis_challenge', 'postmortem')),
  markdown text not null,
  created_at timestamptz not null default now()
);

create table public.investment_postmortems (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  thesis_id text not null,
  forecast_errors jsonb not null default '[]',
  body text not null,
  created_at timestamptz not null default now()
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  workspace_id uuid references public.workspaces (id) on delete cascade,
  user_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  detail jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- row-level security
do $$
declare t text;
begin
  foreach t in array array[
    'coverage_records','positions','source_documents','source_excerpts','research_notes','workbooks','workbook_versions',
    'workbook_mappings','model_assumptions','calculation_jobs','scenarios','scenario_edits','valuation_models','valuation_versions',
    'investment_theses','thesis_versions','thesis_pillars','forecasts','monitoring_rules','rule_evaluations','catalysts',
    'earnings_reviews','evidence_items','alerts','notification_history','claude_sessions','claude_tool_calls','research_reports',
    'investment_postmortems'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for all using (public.is_member(workspace_id)) with check (public.is_member(workspace_id))', t || '_member_access', t);
  end loop;
end $$;

alter table public.workspaces enable row level security;
create policy workspaces_member_read on public.workspaces for select using (public.is_member(id) or owner_id = auth.uid());
create policy workspaces_owner_write on public.workspaces for insert with check (owner_id = auth.uid());
create policy workspaces_owner_update on public.workspaces for update using (owner_id = auth.uid());
create policy workspaces_owner_delete on public.workspaces for delete using (owner_id = auth.uid());

alter table public.workspace_members enable row level security;
create policy members_self_read on public.workspace_members for select using (user_id = auth.uid() or public.is_member(workspace_id));
create policy members_owner_insert on public.workspace_members for insert with check (
  exists (select 1 from public.workspaces w where w.id = workspace_id and w.owner_id = auth.uid())
);

alter table public.profiles enable row level security;
create policy profiles_self on public.profiles for all using (id = auth.uid()) with check (id = auth.uid());

-- Shared public data: SEC observations (workspace_id null), companies, metrics, market prices, earnings events are readable by signed-in users;
-- writes happen through the service role (monitor worker), which bypasses RLS.
alter table public.financial_observations enable row level security;
create policy observations_read on public.financial_observations for select using (workspace_id is null or public.is_member(workspace_id));
create policy observations_write on public.financial_observations for insert with check (workspace_id is not null and public.is_member(workspace_id));
alter table public.companies enable row level security;
create policy companies_read on public.companies for select using (auth.uid() is not null);
alter table public.financial_metrics enable row level security;
create policy metrics_read on public.financial_metrics for select using (true);
alter table public.market_prices enable row level security;
create policy prices_read on public.market_prices for select using (auth.uid() is not null);
alter table public.earnings_events enable row level security;
create policy earnings_read on public.earnings_events for select using (workspace_id is null or public.is_member(workspace_id));
alter table public.ai_usage_records enable row level security;
create policy usage_read on public.ai_usage_records for select using (workspace_id is not null and public.is_member(workspace_id));
alter table public.sync_records enable row level security;
create policy sync_read on public.sync_records for select using (workspace_id is null or public.is_member(workspace_id));
alter table public.audit_logs enable row level security;
create policy audit_read on public.audit_logs for select using (workspace_id is not null and public.is_member(workspace_id));
alter table public.seen_filings enable row level security;
