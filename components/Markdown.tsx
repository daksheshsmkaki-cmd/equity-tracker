"use client";
import { Fragment, type ReactNode } from "react";

/** Minimal, safe markdown renderer (no HTML injection): headings, bold, italics, code, links, lists, tables, quotes. */
export function Markdown({ text, onCellRef }: { text: string; onCellRef?: (ref: string) => void }) {
  const lines = text.split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\|.*\|$/.test(line.trim()) && /^\|[\s:|-]+\|$/.test(lines[i + 1]?.trim() ?? "")) {
      const head = cells(line);
      const align = cells(lines[i + 1]).map((c) => (c.endsWith(":") ? "right" : "left"));
      const body: string[][] = [];
      i += 2;
      while (i < lines.length && /^\|.*\|$/.test(lines[i].trim())) body.push(cells(lines[i++]));
      out.push(
        <div key={i} className="overflow-x-auto my-2">
          <table className="tbl text-xs">
            <thead>
              <tr>{head.map((h, j) => <th key={j} className={align[j] === "right" ? "text-right" : ""}>{inline(h, onCellRef)}</th>)}</tr>
            </thead>
            <tbody>
              {body.map((r, k) => (
                <tr key={k}>{r.map((c, j) => <td key={j} className={align[j] === "right" ? "td-num" : ""}>{inline(c, onCellRef)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*[-*] /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*] /.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*] /, ""));
      out.push(<ul key={i} className="list-disc pl-4 my-1 space-y-0.5">{items.map((t, k) => <li key={k}>{inline(t, onCellRef)}</li>)}</ul>);
      continue;
    }
    if (/^\s*\d+\. /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\. /.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+\. /, ""));
      out.push(<ol key={i} className="list-decimal pl-4 my-1 space-y-0.5">{items.map((t, k) => <li key={k}>{inline(t, onCellRef)}</li>)}</ol>);
      continue;
    }
    if (/^> /.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^> /.test(lines[i])) q.push(lines[i++].slice(2));
      out.push(<blockquote key={i} className="border-l-2 border-warn/60 pl-2 my-1 text-muted text-xs">{inline(q.join(" "), onCellRef)}</blockquote>);
      continue;
    }
    const h = /^(#{1,4}) (.*)$/.exec(line);
    if (h) {
      out.push(<div key={i} className="font-semibold text-fg mt-2 mb-1">{inline(h[2], onCellRef)}</div>);
      i++;
      continue;
    }
    if (line.trim() === "") {
      out.push(<div key={i} className="h-1.5" />);
      i++;
      continue;
    }
    out.push(<p key={i} className="my-0.5">{inline(line, onCellRef)}</p>);
    i++;
  }
  return <div className="text-sm leading-[19px] break-words">{out}</div>;
}

const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

function inline(s: string, onCellRef?: (ref: string) => void): ReactNode {
  const parts: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s)]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(s))) {
    if (m.index > last) parts.push(<Fragment key={k++}>{s.slice(last, m.index)}</Fragment>);
    const t = m[0];
    if (t.startsWith("**")) parts.push(<strong key={k++} className="text-fg font-semibold">{t.slice(2, -2)}</strong>);
    else if (t.startsWith("`")) {
      const code = t.slice(1, -1);
      if (onCellRef && /^[^`]+![A-Z]{1,3}\d+$/.test(code))
        parts.push(<button key={k++} className="font-mono text-xs text-chart hover:underline" onClick={() => onCellRef(code)} title="Inspect cell">{code}</button>);
      else parts.push(<code key={k++} className="font-mono text-xs bg-elevated px-1 rounded">{code}</code>);
    } else if (t.startsWith("[")) {
      const mm = /^\[([^\]]+)\]\((.+)\)$/.exec(t)!;
      parts.push(<a key={k++} href={mm[2]} target="_blank" rel="noreferrer noopener" className="text-chart hover:underline">{mm[1]}</a>);
    } else if (t.startsWith("http")) parts.push(<a key={k++} href={t} target="_blank" rel="noreferrer noopener" className="text-chart hover:underline break-all">{t}</a>);
    else parts.push(<em key={k++}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < s.length) parts.push(<Fragment key={k++}>{s.slice(last)}</Fragment>);
  return parts;
}
