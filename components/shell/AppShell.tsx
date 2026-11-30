"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Activity,
  AlarmClock,
  BarChart3,
  Bell,
  BookOpen,
  Briefcase,
  CalendarClock,
  Calculator,
  ChevronsLeft,
  ChevronsRight,
  FileSpreadsheet,
  FlaskConical,
  Gauge,
  History,
  LayoutGrid,
  LineChart,
  ListChecks,
  Moon,
  PanelRight,
  RefreshCw,
  Search,
  Sun,
  Upload,
  Users,
  ClipboardList,
  FileText,
  Plus,
} from "lucide-react";
import { useWorkspace } from "@/lib/store/workspace";
import { useAnalystContext } from "@/lib/store/context";
import { cx, toast, Toaster } from "@/components/ui";
import { CommandPalette } from "./CommandPalette";
import { RightPanel } from "./RightPanel";

const NAV: { group: string; items: { href: string; label: string; icon: ReactNode; match?: RegExp }[] }[] = [
  {
    group: "Research Terminal",
    items: [
      { href: "/", label: "Research Overview", icon: <LayoutGrid size={14} />, match: /^\/$/ },
      { href: "/coverage", label: "Coverage Universe", icon: <Users size={14} />, match: /^\/(coverage|company)/ },
      { href: "/charts", label: "Chart Builder", icon: <BarChart3 size={14} /> },
      { href: "/sources", label: "Sources & Notes", icon: <BookOpen size={14} /> },
      { href: "/utilities", label: "Analyst Utilities", icon: <Calculator size={14} /> },
    ],
  },
  {
    group: "Model Laboratory",
    items: [
      { href: "/lab", label: "Workbooks", icon: <FileSpreadsheet size={14} />, match: /^\/lab(\/(?!native)|$)/ },
      { href: "/lab/native", label: "Native Models", icon: <FlaskConical size={14} /> },
    ],
  },
  {
    group: "Thesis Monitor",
    items: [
      { href: "/thesis", label: "Investment Theses", icon: <Briefcase size={14} /> },
      { href: "/monitor", label: "Assumption Monitor", icon: <Gauge size={14} /> },
      { href: "/replay", label: "Historical Replay", icon: <History size={14} /> },
      { href: "/catalysts", label: "Catalysts & Holding", icon: <CalendarClock size={14} /> },
      { href: "/alerts", label: "Alert Center", icon: <Bell size={14} /> },
      { href: "/reviews", label: "Holdings Reviews", icon: <ClipboardList size={14} /> },
    ],
  },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const ws = useWorkspace();
  const { navCollapsed, toggleNav, setPalette, rightOpen, setRight } = useAnalystContext();
  const [syncing, setSyncing] = useState(false);
  const unread = ws.alerts.filter((a) => a.status === "unread").length;
  const theme = ws.settings.theme;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // First visit: run an initial local monitoring pass so the demo opens with evaluated rules.
  const hydrated = ws.hydrated;
  useEffect(() => {
    if (hydrated && useWorkspace.getState().syncs.length === 0) useWorkspace.getState().sync();
  }, [hydrated]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const typing = /input|textarea|select/i.test((e.target as HTMLElement)?.tagName ?? "");
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette(true);
      } else if (mod && e.key === ".") {
        e.preventDefault();
        const s = useAnalystContext.getState();
        s.setRight(!(s.rightOpen && s.rightTab === "claude"), "claude");
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        router.push("/lab");
      } else if (!typing && e.key === "/" && !mod) {
        e.preventDefault();
        setPalette(true);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [router, setPalette]);

  const lastSync = ws.syncs[0];
  const doSync = () => {
    setSyncing(true);
    setTimeout(() => {
      const r = ws.sync();
      setSyncing(false);
      toast(`Monitoring pass complete · ${r.created} new alert(s)`, "pos");
    }, 50);
  };

  const active = (item: (typeof NAV)[number]["items"][number]) => (item.match ? item.match.test(pathname) : pathname.startsWith(item.href));

  return (
    <div className="h-screen flex flex-col overflow-hidden">
      {/* Global toolbar */}
      <header className="h-10 shrink-0 bg-nav border-b border-border flex items-center gap-2 px-2">
        <button className="btn-ghost px-1.5" onClick={toggleNav} aria-label="Toggle navigation">
          {navCollapsed ? <ChevronsRight size={14} /> : <ChevronsLeft size={14} />}
        </button>
        <Link href="/" className="flex items-center gap-2 pr-2 mr-1 border-r border-border h-6">
          <span className="w-4 h-4 rounded-sm bg-accent/80 grid place-items-center text-[9px] font-bold text-bg">ET</span>
          <span className="text-md font-semibold tracking-tight hidden sm:inline">Equity Tracker</span>
        </Link>
        <button className="input flex items-center gap-2 w-[min(360px,40vw)] text-subtle" onClick={() => setPalette(true)} aria-label="Search tickers and commands">
          <Search size={13} />
          <span className="truncate">Ticker, company, metric or command</span>
          <kbd className="ml-auto font-mono text-2xs border border-border rounded px-1">⌘K</kbd>
        </button>
        <div className="flex items-center gap-1 ml-1">
          <button className="btn hidden md:inline-flex" onClick={() => router.push("/coverage?add=1")}>
            <Plus size={13} /> Add coverage
          </button>
          <button className="btn hidden md:inline-flex" onClick={() => router.push("/lab?upload=1")}>
            <Upload size={13} /> Upload model
          </button>
          <button className="btn" onClick={doSync} disabled={syncing} title="Run monitoring pass (demo: local evaluation)">
            <RefreshCw size={13} className={cx(syncing && "animate-spin")} /> <span className="hidden lg:inline">Sync</span>
          </button>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <select
            className="input h-7 hidden md:block"
            value={ws.mode}
            onChange={(e) => {
              if (e.target.value === "private") router.push("/login");
            }}
            aria-label="Workspace"
          >
            <option value="demo">Public demo workspace</option>
            <option value="private">Private workspace…</option>
          </select>
          <Link href="/alerts" className="btn-ghost relative" aria-label={`${unread} unread alerts`}>
            <Bell size={14} />
            {unread > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-neg text-[9px] leading-[14px] text-white text-center font-mono">{unread}</span>}
          </Link>
          <button className="btn-ghost" onClick={() => ws.setTheme(theme === "dark" ? "light" : "dark")} aria-label="Toggle theme">
            {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
          </button>
          <button className={cx("btn-ghost", rightOpen && "text-fg")} onClick={() => setRight(!rightOpen)} aria-label="Toggle right panel" title="Toggle Claude / inspector (⌘.)">
            <PanelRight size={14} />
          </button>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Left navigation */}
        <nav className={cx("shrink-0 bg-nav border-r border-border overflow-y-auto transition-[width] duration-150 hidden md:block", navCollapsed ? "w-11" : "w-52")} aria-label="Primary">
          {NAV.map((g) => (
            <div key={g.group} className="py-2">
              {!navCollapsed && <div className="px-3 pb-1 label">{g.group}</div>}
              {g.items.map((it) => (
                <Link
                  key={it.href}
                  href={it.href}
                  title={it.label}
                  className={cx(
                    "flex items-center gap-2 h-7 text-sm border-l-2",
                    navCollapsed ? "justify-center px-0" : "px-3",
                    active(it) ? "border-accent text-fg bg-elevated" : "border-transparent text-muted hover:text-fg hover:bg-elevated/60",
                  )}
                >
                  {it.icon}
                  {!navCollapsed && <span className="truncate">{it.label}</span>}
                </Link>
              ))}
            </div>
          ))}
          {!navCollapsed && (
            <div className="px-3 py-3 border-t border-border space-y-2">
              <div className="label">Watchlist</div>
              {ws.coverage
                .filter((c) => c.status !== "archived")
                .slice(0, 8)
                .map((c) => (
                  <Link key={c.ticker} href={`/company?t=${encodeURIComponent(c.ticker)}`} className={cx("flex items-center justify-between text-sm hover:text-fg", pathname.includes(encodeURIComponent(c.ticker)) ? "text-fg" : "text-muted")}>
                    <span className="font-mono text-xs">{c.ticker}</span>
                    <span className="text-2xs text-subtle truncate ml-2">{c.dataBasis === "synthetic" ? "synthetic" : "SEC"}</span>
                  </Link>
                ))}
              <Link href="/about" className="block text-2xs text-subtle hover:text-muted pt-2">
                About
              </Link>
            </div>
          )}
        </nav>

        <main className="flex-1 min-w-0 overflow-auto" id="main">
          {children}
        </main>

        <RightPanel />
      </div>

      {/* Status bar */}
      <footer className="h-6 shrink-0 bg-nav border-t border-border flex items-center gap-4 px-3 text-2xs text-subtle overflow-hidden">
        <span className="flex items-center gap-1">
          <Activity size={10} /> {ws.mode === "demo" ? "Public demo · isolated browser session" : "Private workspace"}
        </span>
        <span>Fictional companies: SYNTHETIC data · HCA/UHS/THC/CYH: SEC EDGAR XBRL</span>
        <span className="flex items-center gap-1">
          <AlarmClock size={10} /> Last monitoring pass: {lastSync ? new Date(lastSync.at).toLocaleString() : "never"}
        </span>
        <span className="hidden lg:inline">
          <LineChart size={10} className="inline" /> Market data: synthetic fixtures (no licensed provider configured)
        </span>
        <span className="ml-auto hidden md:inline">Equity Tracker · Developed by Dakshesh Kaki</span>
      </footer>
      <CommandPalette />
      <Toaster />
    </div>
  );
}

export function PageHeader({ title, sub, actions, badges }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; badges?: ReactNode }) {
  return (
    <div className="flex items-end gap-3 px-4 pt-3 pb-2 flex-wrap">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2 flex-wrap">
          {title}
          {badges}
        </h1>
        {sub && <div className="text-sm text-muted mt-0.5">{sub}</div>}
      </div>
      <div className="ml-auto flex items-center gap-1.5 flex-wrap">{actions}</div>
    </div>
  );
}

export function useHydrated() {
  const h = useWorkspace((s) => s.hydrated);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted && h;
}

export function useCompanyName() {
  const coverage = useWorkspace((s) => s.coverage);
  return useMemo(() => Object.fromEntries(coverage.map((c) => [c.ticker, c.name])), [coverage]);
}

export { ListChecks, FileText };
