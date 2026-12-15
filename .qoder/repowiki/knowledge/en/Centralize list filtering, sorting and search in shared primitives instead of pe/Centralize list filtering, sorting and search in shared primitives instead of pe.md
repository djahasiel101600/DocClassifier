---
kind: design
name: Centralize list filtering, sorting and search in shared primitives instead of per-view logic
source: session
category: adr
---

# Centralize list filtering, sorting and search in shared primitives instead of per-view logic

_Source: coding plans from commit period 5780141 → f0fd893 — records intent at planning time; the implementation may lag or differ._

**Status:** accepted

## Context
Every list view (registry, circulation/overdue ledger, audits, locations, categories, QR labels, reports, engine schemas, quick find, scan staging queue) had its own inline search/sort/filter code, causing duplicated debounce, compare functions, sort-header styling and inconsistent behavior. The server also needed a whitelist-driven sort for binders and optional search/sort for circulation.

## Decision drivers
- single source of truth for sortable columns
- avoid duplication across ~10 views
- keep server whitelist safe from raw query interpolation
- preserve existing API contracts (optional params, no payload change)
- minimize regression risk on selection/printing/commit paths

## Considered options
- **Shared pure modules + ListControls components (chosen)** — pros: One `matchesSearch`/`sortRows` plus `BINDER_SORT_COLUMNS`/`CIRCULATION_SORT_COLUMNS` drive both client UI and server ORDER BY; `ListToolbar`/`SortableTh`/`SortSelect`/`FilterSelect` centralize markup and ARIA; diffs stay small and readable.; cons: Requires wiring every view to the new primitives; adds a build step (`server.js` regeneration).
- **Single ad-hoc helper only, per-view inline logic** _(rejected)_ — pros: Smallest diff.; cons: Duplicated debounce/compare/sort-header styling across 10 views; server whitelist and UI options drift apart.
- **Generic table framework** _(rejected)_ — pros: Unified abstraction.; cons: Too much abstraction for a handful of small views; higher complexity than needed.
- **Server-side paging + index migration + slim payloads + X-Total-Count** _(rejected)_ — pros: Scales to large datasets.; cons: Adds DB migration/boilerplate and changes `allBinders`-dependent architecture; overkill for current volume and higher regression risk.

## Decision
Introduce `src/lib/listQuery.ts` (pure `matchesSearch`, `sortRows`) and `src/lib/listSort.ts` (shared `BINDER_SORT_COLUMNS`/`CIRCULATION_SORT_COLUMNS` descriptors), plus `src/components/ListControls.tsx` (`ListToolbar`, `SortableTh`, `SortSelect`, `FilterSelect`). Views derive filtered/sorted lists via memoized selectors while keeping selection/commit/print paths bound to full arrays. Server `GET /api/binders` and `GET /api/circulation` accept optional `search`/`sortBy`/`sortDir` resolved against the same column maps with fallbacks that keep output byte-identical when unused.

## Consequences
Consistent search/sort UX across all list surfaces; server whitelist prevents arbitrary SQL injection; multi-column location sort fixed by per-column direction; case-insensitive text sort via `COLLATE NOCASE`. Follow-ups: keep filter state local where it touches IndexedDB writes (e.g. BatchScannerView), preserve positional invariants (QrLabels reservedPool, scanner queue), and add a latest-request guard for debounced registry loads. Deferred performance work (paging/indexes) remains separate.