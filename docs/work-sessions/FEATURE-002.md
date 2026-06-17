# FEATURE-002: Hourly Meta sync and freshness visibility

**Date:** 2026-04-04

**Type:** New Feature

**Severity:** High

**Reported:** Chat-driven follow-on implementation after closing `TODO-000`.

**Agent:** GPT-5 Codex

**Gitlab URL:** Not available in local hydration context. No git remote configured in this repo.

## 1. Symptom / Goal

**What was found:** `TODO-001` requires the dashboard to become a true hourly Meta source with visible freshness. Investigation showed the repo has a manual Meta refresh endpoint at `src/server/routes/admin.ts`, a working live connector at `src/server/connectors/meta.ts`, and dashboard views backed by `funnel_daily`, but no hourly scheduler, no `sync_runs` / `source_freshness` tables, and no UI freshness signal on the main overview page.

**Why it matters:** The architecture explicitly says freshness matters and operators must know whether data is safe to act on. Without scheduled sync and visible freshness, the dashboard can show plausible metrics while silently drifting stale, which breaks the product goal of repeated optimization decisions on current campaign data.

**Goal:** Add hourly Meta sync orchestration, persist sync/freshness state, and surface Meta freshness on the main dashboard overview.

## 2. Investigation

- Reviewed `docs/todo.md` and confirmed `TODO-001` scope: hourly scheduler, `sync_runs`, `source_freshness`, row counts/errors, and aggregate rebuild after sync.
- Reviewed `docs/architecture.md` and confirmed the target state already requires hourly Meta refresh plus a general freshness contract for every source.
- Inspected `src/server/connectors/meta.ts` and confirmed live Meta pull exists for campaigns, adsets, and insights, but returns only raw refresh counts with no sync metadata persistence.
- Inspected `src/server/routes/admin.ts` and confirmed `POST /api/admin/refresh/meta` is manual-only and rebuilds `funnel_daily` directly after refresh.
- Inspected `src/server/index.ts` and confirmed there is no runtime scheduler startup.
- Searched the server codebase and confirmed `node-cron` is installed but unused, and there are no `sync_runs` or `source_freshness` schema objects.
- Inspected `src/server/db/schema.ts` and confirmed the freshness tables described by the architecture do not yet exist.
- Inspected `scripts/seed.ts` and confirmed schema bootstrap still happens by explicit `CREATE TABLE IF NOT EXISTS` statements rather than formal migrations.
- Inspected `src/server/routes/overview.ts` and `src/ui/pages/Overview.tsx` and confirmed the main dashboard currently presents KPI data with no freshness indicator.
- Inspected `src/ui/hooks/useApi.ts` and confirmed the overview API contract can be extended without creating a new client fetch layer.

## 3. Root cause / gap analysis

| # | Architecture says | Implementation does | Gap |
|---|---|---|---|
| G1 | Meta should refresh hourly. | Meta refresh exists only as a manual admin endpoint. | No scheduler makes Meta a true live source. |
| G2 | Every source must expose latest attempt/success, status, row counts, and error summary. | No persistence exists for sync attempts or freshness. | Operators and future sync logic have no canonical freshness state. |
| G3 | The UI must surface freshness so operators know whether to trust the dashboard. | Overview shows KPI values only. | The dashboard visually implies freshness without proving it. |
| G4 | Runtime should operate from restart-safe docs and current state. | `TODO-000` is done, but some hydration notes still describe Meta as blocked. | Restart guidance needs a delta update after implementation. |

## 4. Architecture analysis

1. `docs/architecture.md` says Meta is a pull source refreshed hourly, that every source must expose freshness metadata, and that the UI must surface freshness.
2. If the architecture were fully implemented as written, this issue would not still exist because Meta sync scheduling and freshness state would already be part of the runtime and UI.
3. The actual gaps are the missing scheduler, missing persistence for sync attempts/results, missing UI freshness display, and stale restart notes after `TODO-000` completion.

## 5. Discussion Summary

The work started immediately after `TODO-000` was closed. The human asked to treat `TODO-000` as done, update docs if needed, and then pick up `TODO-001`.

Investigation showed that the source connector itself was no longer the blocker. Meta access had already been repaired and verified, but the app still relied on a manual refresh endpoint and gave the operator no visibility into freshness state. That moved the problem from “can we connect?” to “can the app behave like a live optimization system?”

The core question became where freshness should surface first. The human answered that explicitly: the signal belongs on the main Overview page, not buried in an admin surface.

The main implementation tension was schema evolution. The repo still bootstraps schema from `scripts/seed.ts` rather than a migration stack, so adding freshness tables only to Drizzle schema would not make the live database usable. The chosen direction is to add the new tables to both the typed schema and the idempotent runtime/bootstrap path.

Rejected alternatives:
- Add only a backend scheduler and skip the UI: rejected because `TODO-001` explicitly requires the dashboard to show last successful Meta sync.
- Add freshness only to admin stats: rejected because the human explicitly chose the main Overview page.
- Rely on `MAX(meta_daily_stats.date)` as the freshness signal: rejected because data date alone does not show the last attempted sync, failure state, or error summary.

Deferred decisions:
- `campaign_budget_snapshots` remains under `TODO-003`
- NeoDove freshness/reconciliation remains under `TODO-002`

## 6. Design decisions

**D1. Create a dedicated Meta sync service around the existing connector**
The existing pull logic remains in `src/server/connectors/meta.ts`, but a higher-level service will own sync-run logging, freshness updates, aggregate rebuilds, and scheduler invocation.

**D2. Persist freshness in two layers**
`sync_runs` will record every attempt, while `source_freshness` will store the latest operator-facing state for each source.

**D3. Start the Meta scheduler in the API runtime**
The local API process will start an hourly scheduler using `node-cron`. The default schedule will run five minutes past each hour in IST to avoid exact top-of-hour collision patterns while staying predictable.

**D4. Surface freshness on the Overview page**
The main dashboard overview will render the Meta freshness state so operators can see whether current KPIs are backed by a recent successful sync.

**D5. Keep schema changes restart-safe without introducing a migration system mid-session**
The new freshness tables will be added to both the typed schema and the existing idempotent table-creation paths used by this repo today.

## 7. Documentation Changes

Update Architectural doc (delta update only)

**Code changes:**

1. `src/server/db/schema.ts` edit: add typed freshness tables.
2. `scripts/seed.ts` edit: add freshness table creation for bootstrap/reseed flows.
3. `src/server/db/bootstrap.ts` new: ensure runtime schema includes the new freshness tables on existing DBs.
4. `src/server/lib/meta-sync.ts` new: wrap Meta refresh with sync logging, freshness upsert, rebuild, and scheduler startup.
5. `src/server/routes/admin.ts` edit: use the Meta sync service instead of calling raw refresh directly; expose freshness in stats.
6. `src/server/routes/overview.ts` edit: include Meta freshness in the overview response.
7. `src/server/index.ts` edit: ensure runtime schema and start the hourly Meta scheduler at API startup.
8. `src/ui/pages/Overview.tsx` edit: display the Meta freshness signal on the main overview page.

**Tests:**

- Build: `npm run build`
- Integration: trigger manual Meta refresh and verify `sync_runs` + `source_freshness`
- Integration: verify `overview` response includes Meta freshness
- Browser/UI: verify freshness appears on the main Overview page

## 8. Verbatim chat

Human:
- “ok, good enough for now. let's connect the fb too”
- “for a quick spot check on 000 - list out the current meta campaigns and their current budget”
- “no need. we're good to go. let's call it done (update docs if havent) and pick up 001.”
- “on the main overview. yes”

Agent summary:
- Verified Meta token refresh and closed `TODO-000`, then investigated `TODO-001`, traced the manual-only Meta refresh path, confirmed the missing scheduler/freshness tables/UI signal, and aligned with the human that freshness must appear on the main Overview page.

## 9. Result

**Commits:**
- `5cdaaa9` — Add Meta sync freshness tracking and scheduler

**Files changed:**

| File | Change | Commit |
|------|--------|--------|
| `docs/work-sessions/FEATURE-002.md` | Work-session journal for hourly Meta sync and freshness visibility | `5cdaaa9` |
| `docs/architecture.md` | Marked Meta source access verified and noted remaining live-operation requirement is freshness/runtime scheduling | `5cdaaa9` |
| `docs/todo.md` | Marked `TODO-001` done and recorded verification evidence | `5cdaaa9` |
| `hydration.md` | Updated restart contract for completed `TODO-000` and `TODO-001`, plus next-step focus | `5cdaaa9` |
| `scripts/seed.ts` | Added `sync_runs` and `source_freshness` bootstrap tables | `5cdaaa9` |
| `src/server/db/schema.ts` | Added typed freshness tables | `5cdaaa9` |
| `src/server/db/bootstrap.ts` | Added runtime schema bootstrap for freshness tables on existing DBs | `5cdaaa9` |
| `src/server/lib/meta-sync.ts` | Added Meta sync orchestration, row-count logging, freshness upsert, and hourly scheduler startup | `5cdaaa9` |
| `src/server/index.ts` | Ensures runtime schema and starts the Meta scheduler at API startup | `5cdaaa9` |
| `src/server/routes/admin.ts` | Manual Meta refresh now writes sync/freshness state and stats can expose freshness | `5cdaaa9` |
| `src/server/routes/overview.ts` | Overview response now includes Meta freshness | `5cdaaa9` |
| `src/ui/pages/Overview.tsx` | Added Meta freshness panel on the main overview page | `5cdaaa9` |

## 10. Deferred items

- Budget snapshot history remains under `TODO-003`
- NeoDove freshness and hourly reconciliation remain under `TODO-002`
- Browser-side DOM inspection through Chrome automation was partially blocked in this session because AppleScript JavaScript execution was disabled and the remote-debugging endpoint was not consistently available on demand; API/UI runtime behavior was still verified through the live overview payload and local Vite launch.
