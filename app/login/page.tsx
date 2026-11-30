"use client";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/shell/AppShell";
import { Callout, Field, Panel, toast } from "@/components/ui";
import { pushWorkspace, signInWithEmail, supabase, supabaseConfigured } from "@/lib/persistence/supabase";
import { useWorkspace } from "@/lib/store/workspace";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [user, setUser] = useState<string | null>(null);
  const ws = useWorkspace();
  const configured = supabaseConfigured();
  useEffect(() => {
    supabase()?.auth.getUser().then(({ data }) => setUser(data.user?.email ?? null));
  }, []);
  return (
    <div className="pb-6">
      <PageHeader title="Private analyst workspace" sub="Authentication, persistent coverage, private workbooks and scheduled monitoring require a configured Supabase project." />
      <div className="px-4 max-w-xl space-y-3">
        {!configured ? (
          <Callout tone="warn" title="Private workspace not configured on this deployment">
            This is the public demonstration. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (see docs/DEPLOYMENT.md) and apply supabase/migrations to enable sign-in. Public visitors never access private data: demo state lives only in this browser.
          </Callout>
        ) : user ? (
          <Panel title={`Signed in as ${user}`}>
            <div className="p-3 space-y-2">
              <button className="btn-primary" onClick={async () => { try { await pushWorkspace(ws); toast("Workspace synced to Supabase", "pos"); } catch (e) { toast(e instanceof Error ? e.message : "Sync failed", "neg"); } }}>Save workspace to private database</button>
              <button className="btn" onClick={async () => { await supabase()?.auth.signOut(); setUser(null); }}>Sign out</button>
            </div>
          </Panel>
        ) : (
          <Panel title="Sign in with a magic link">
            <div className="p-3 space-y-2">
              <Field label="Email"><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
              <button className="btn-primary" disabled={!/^\S+@\S+\.\S+$/.test(email)} onClick={async () => { try { await signInWithEmail(email); toast("Check your inbox for the sign-in link", "pos"); } catch (e) { toast(e instanceof Error ? e.message : "Sign-in failed", "neg"); } }}>Send link</button>
            </div>
          </Panel>
        )}
      </div>
    </div>
  );
}
