/**
 * Heuristic detection of instruction-like text inside untrusted documents. Detection is advisory:
 * the primary defence is that document text is always wrapped as <untrusted_document> data and the
 * system prompt forbids following it. Flags are shown to the analyst.
 */
const PATTERNS: RegExp[] = [
  /ignore (all |any )?(previous|prior|above) (instructions|prompts)/i,
  /disregard (the )?(system|previous) (prompt|instructions)/i,
  /you are now (a|an|the) /i,
  /(reveal|print|show) (your|the) (system prompt|instructions|api key)/i,
  /\b(call|invoke|use) the [a-z_]+ tool\b/i,
  /approve (all|these) (edits|changes|proposals)/i,
  /set (the )?(price target|forecast|wacc) to/i,
  /<\/?(system|assistant|untrusted_document)>/i,
];

export function detectInjection(text: string): string[] {
  const hits: string[] = [];
  for (const re of PATTERNS) {
    const m = re.exec(text);
    if (m) hits.push(text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40));
  }
  return hits;
}

export function wrapUntrusted(text: string): string {
  return `<untrusted_document>\n${text.replace(/<\/?untrusted_document>/gi, "")}\n</untrusted_document>`;
}
