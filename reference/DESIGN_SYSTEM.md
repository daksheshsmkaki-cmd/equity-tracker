# Design system

Original design inspired by institutional terminals (information density, compact navigation) and Capital IQ-style statement layouts. No third-party branding or assets are used.

## Tokens (`app/globals.css`, RGB triplets → Tailwind colours)
| Token | Dark | Use |
|---|---|---|
| bg | #0D1117 | page |
| nav | #11161D | toolbar, left nav, status bar |
| panel | #151C25 | panels |
| elevated | #1B232E | headers, hover |
| border | #2B3542 | 1px borders |
| fg / muted / subtle | #E6EDF3 / #9BA8B7 / #64748B | text hierarchy |
| accent | #D8A15D | active nav, primary actions, analyst edits — used sparingly |
| pos / neg | #3EAF83 / #D76B6B | only for favourable / unfavourable outcomes |
| chart | #719BC5 | data series, links |
| warn | #C9A45C | stale, unresolved, synthetic labels |
| input / link | blue / green | Excel input and cross-sheet conventions in the grid |

A full light theme redefines every token (`[data-theme="light"]`).

## Type
Inter (UI) and IBM Plex Mono (numbers, tickers, cells, timestamps) with tabular numerals. Sizes: page title 20px, section 14px, table 12–13px, metadata 10–11px, key metrics 20–24px. Numeric columns right-aligned; negatives in parentheses.

## Components (`components/ui.tsx`)
Panel (thin border, 3px radius, 32px header), Badge/BasisBadge (data provenance), Tabs, Segmented control, Metric, DataTable (filter, sort, column chooser, copy TSV, CSV, XLSX), Modal, Toast, Callout, Field.

## Layout
Global toolbar (search ⌘K, add coverage, upload model, sync, workspace, alerts, theme, right panel) · collapsible left nav · main workspace · right panel (Claude / Inspector) · status bar (data basis, last monitoring pass, market-data status). Optimised for 1440–1920px; the right panel hides below 1024px and the nav below 768px.

## Avoided
Gradients, glassmorphism, glow, large rounded cards, decorative illustrations, marketing copy, fake loaders.

## Shortcuts
⌘/Ctrl+K command palette (companies, metrics, pages, commands, Ask Claude) · `/` search · ⌘/Ctrl+. toggle Claude · ⌘/Ctrl+Shift+M model lab · grid: arrows/Tab/Enter navigate, type to edit confirmed inputs, ⌘Z / ⌘⇧Z undo/redo, ⌘C copy cell.
