"use client";
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { WorkspaceData } from "@/lib/store/types";

/**
 * Private-workspace persistence (Supabase Postgres + RLS + Storage).
 * Only active when NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY are set.
 * NOTE: verified against the schema with PGlite in tests; not verified against a live Supabase project.
 */
let client: SupabaseClient | null = null;

export function supabaseConfigured() {
  return !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

export function supabase(): SupabaseClient | null {
  if (!supabaseConfigured()) return null;
  client ??= createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  return client;
}

export async function signInWithEmail(email: string) {
  const sb = supabase();
  if (!sb) throw new Error("Supabase is not configured on this deployment");
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: `${location.origin}/login` } });
  if (error) throw error;
}

export async function currentWorkspaceId(): Promise<string | null> {
  const sb = supabase();
  if (!sb) return null;
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return null;
  const { data } = await sb.from("workspace_members").select("workspace_id").eq("user_id", u.user.id).limit(1).maybeSingle();
  if (data?.workspace_id) return data.workspace_id as string;
  const { data: ws, error } = await sb.from("workspaces").insert({ name: "My research workspace", owner_id: u.user.id }).select("id").single();
  if (error) throw error;
  await sb.from("workspace_members").insert({ workspace_id: ws.id, user_id: u.user.id, role: "owner" });
  return ws.id as string;
}

/** Push core research entities to normalised tables (upsert by id). */
export async function pushWorkspace(data: WorkspaceData) {
  const sb = supabase();
  const wsId = await currentWorkspaceId();
  if (!sb || !wsId) throw new Error("Not signed in");
  const up = async (table: string, rows: Record<string, unknown>[]) => {
    if (!rows.length) return;
    const { error } = await sb.from(table).upsert(rows.map((r) => ({ ...r, workspace_id: wsId })));
    if (error) throw new Error(`${table}: ${error.message}`);
  };
  await up("coverage_records", data.coverage.map((c) => ({ ticker: c.ticker, company_name: c.name, status: c.status, position_status: c.positionStatus, data_basis: c.dataBasis, cik: c.cik ?? null })));
  await up("investment_theses", data.theses.map((t) => ({ id: t.id, ticker: t.ticker, status: t.status, title: t.draft.title, current_price_target: t.currentPriceTarget, content: t.draft, position: t.position })));
  await up("thesis_versions", data.theses.flatMap((t) => t.versions.map((v) => ({ thesis_id: t.id, version: v.version, reason: v.reason, content: v.content, price_target: v.currentPriceTarget, created_at: v.at }))));
  await up("monitoring_rules", data.rules.map((r) => ({ id: r.id, ticker: r.companyId, thesis_id: r.thesisId ?? null, name: r.name, condition: r.condition, action: r.action, severity: r.severity, enabled: r.enabled })));
  await up("research_notes", data.notes.map((n) => ({ id: n.id, ticker: n.ticker ?? null, title: n.title, body: n.body, kind: n.kind, tags: n.tags })));
}

/** Upload an original workbook to the private bucket (path: workspace/sha256.xlsx). */
export async function uploadWorkbook(bytes: Uint8Array, sha256: string, name: string) {
  const sb = supabase();
  const wsId = await currentWorkspaceId();
  if (!sb || !wsId) throw new Error("Not signed in");
  const path = `${wsId}/${sha256}.xlsx`;
  const { error } = await sb.storage.from("workbooks").upload(path, bytes, { contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", upsert: false });
  if (error && !/exists/i.test(error.message)) throw error;
  await sb.from("workbooks").upsert({ workspace_id: wsId, sha256, file_name: name, storage_path: path, size_bytes: bytes.byteLength });
  const { data } = await sb.storage.from("workbooks").createSignedUrl(path, 300);
  return data?.signedUrl ?? null;
}
