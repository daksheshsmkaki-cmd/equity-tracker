import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Applies the Supabase migrations to an in-process Postgres (PGlite) with minimal stubs for the
 * Supabase-provided `auth` and `storage` schemas, then checks RLS isolation and baseline immutability.
 */
const ROOT = path.resolve(import.meta.dirname, "../..");
const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";

let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key);
    create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create or replace function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
    insert into auth.users values ('${A}'), ('${B}');
  `);
  for (const f of fs.readdirSync(path.join(ROOT, "supabase/migrations")).sort()) await db.exec(fs.readFileSync(path.join(ROOT, "supabase/migrations", f), "utf8"));
  await db.exec(fs.readFileSync(path.join(ROOT, "supabase/seed/seed.sql"), "utf8"));
  await db.exec(`grant usage on schema public, auth to authenticated; grant all on all tables in schema public to authenticated; grant select on auth.users to authenticated;`);
});

async function as<T>(user: string, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${user}', true);`);
    return (await tx.query<T>(sql, params)).rows;
  });
}

describe("database schema", () => {
  it("creates every required table", async () => {
    const r = await db.query<{ table_name: string }>(`select table_name from information_schema.tables where table_schema = 'public'`);
    const names = r.rows.map((x) => x.table_name);
    for (const t of ["workspaces", "coverage_records", "positions", "financial_observations", "market_prices", "source_documents", "source_excerpts", "workbooks", "workbook_versions", "workbook_mappings", "calculation_jobs", "model_assumptions", "scenarios", "scenario_edits", "valuation_models", "valuation_versions", "investment_theses", "thesis_versions", "thesis_pillars", "monitoring_rules", "rule_evaluations", "catalysts", "earnings_events", "earnings_reviews", "evidence_items", "alerts", "sync_records", "notification_history", "claude_sessions", "claude_tool_calls", "ai_usage_records", "research_reports", "investment_postmortems", "audit_logs"])
      expect(names).toContain(t);
  });

  it("isolates workspaces with row-level security", async () => {
    const [wa] = await as<{ id: string }>(A, `insert into public.workspaces (name, owner_id) values ('A', '${A}') returning id`);
    await as(A, `insert into public.workspace_members (workspace_id, user_id, role) values ($1, '${A}', 'owner')`, [wa.id]);
    await as(A, `insert into public.research_notes (id, workspace_id, title) values ('n1', $1, 'private note')`, [wa.id]);
    expect(await as(A, `select * from public.research_notes`)).toHaveLength(1);
    expect(await as(B, `select * from public.research_notes`)).toHaveLength(0);
    await expect(as(B, `insert into public.research_notes (id, workspace_id, title) values ('n2', $1, 'intrusion')`, [wa.id])).rejects.toThrow();
  });

  it("keeps the approved thesis baseline immutable", async () => {
    const [w] = await db.query<{ id: string }>(`insert into public.workspaces (name, owner_id) values ('T', '${A}') returning id`).then((r) => r.rows);
    await db.query(`insert into public.investment_theses (id, workspace_id, ticker, status, title, content) values ('t1', $1, 'HCA', 'approved', 't', '{}')`, [w.id]);
    await db.query(`insert into public.thesis_versions (workspace_id, thesis_id, version, reason, content) values ($1, 't1', 1, 'approval', '{}'), ($1, 't1', 2, 'revision', '{}')`, [w.id]);
    await expect(db.query(`update public.thesis_versions set reason = 'edited' where version = 1`)).rejects.toThrow(/immutable/);
    await db.query(`update public.thesis_versions set reason = 'edited' where version = 2`);
  });

  it("deduplicates alerts per workspace and supports as-of observation queries", async () => {
    const [w] = await db.query<{ id: string }>(`insert into public.workspaces (name, owner_id) values ('D', '${A}') returning id`).then((r) => r.rows);
    const ins = `insert into public.alerts (id, workspace_id, dedupe_key, ticker, severity, category, title, explanation, suggested_action) values ($1, $2, 'k1', 'X', 'high', 'assumption_breach', 't', 'e', 'a')`;
    await db.query(ins, ["a1", w.id]);
    await expect(db.query(ins, ["a2", w.id])).rejects.toThrow();
    await db.query(`insert into public.financial_observations (ticker, metric_id, unit, period_end, period_type, value, filed_at, basis, accession_number) values
      ('HCA','revenue','USD','2023-12-31','FY',64968000000,'2024-02-16','reported','a1'),
      ('HCA','revenue','USD','2023-12-31','FY',64900000000,'2025-02-14','reported','a2')`);
    const r = await db.query<{ value: string }>(`select value from public.financial_observations where ticker='HCA' and metric_id='revenue' and period_end='2023-12-31' and filed_at <= '2024-12-31' order by filed_at desc limit 1`);
    expect(Number(r.rows[0].value)).toBe(64968000000);
  });
});
