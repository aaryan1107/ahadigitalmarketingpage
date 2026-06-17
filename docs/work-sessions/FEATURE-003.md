# FEATURE-003: NeoDove reconciliation and freshness visibility

**Date:** 2026-04-04

**Type:** New Feature

**Severity:** High

**Reported:** Chat-driven follow-on implementation after closing `TODO-001`.

**Agent:** GPT-5 Codex

**Gitlab URL:** Not available in local hydration context. No git remote configured in this repo.

## 1. Symptom / Goal

**What was found:** `TODO-002` requires NeoDove to behave as a reliable live source with both near-real-time webhook updates and hourly reconciliation. Investigation showed the repo already has a secured NeoDove webhook route in `src/server/routes/webhooks.ts`, lead normalization and upsert logic in `src/server/connectors/neodove.ts`, and a manual CSV import endpoint in `src/server/routes/admin.ts`, but it does not have a NeoDove sync service, no hourly reconciliation scheduler, no NeoDove freshness persistence, and no NeoDove freshness signal on the operator dashboard.

**Why it matters:** The architecture says NeoDove is the source for pipeline state and deal value, and that webhook-first ingestion must be backed by scheduled reconciliation from exported data. Without reconciliation and visible freshness, missed webhooks or stale CRM state can silently skew conversion and revenue analysis, which directly weakens budget and campaign decisions.

**Goal:** Add NeoDove reconciliation orchestration, freshness tracking, and dashboard visibility so NeoDove becomes a dependable live source instead of a partially live feed.

## 2. Investigation

- Reviewed `docs/architecture.md` and confirmed NeoDove is defined as a push + reconcile source with hourly reconciliation and freshness visibility.
- Reviewed `docs/todo.md` and confirmed `TODO-002` scope is hourly reconciliation import plus NeoDove freshness visibility.
- Inspected `src/server/routes/webhooks.ts` and confirmed webhook events already rebuild `funnel_daily`, but do not update `sync_runs` or `source_freshness`.
- Inspected `src/server/connectors/neodove.ts` and confirmed webhook normalization and CSV import already exist, but neither is wrapped in a NeoDove runtime sync service.
- Inspected `src/server/routes/admin.ts` and confirmed NeoDove import is manual-only and does not write source freshness metadata.
- Inspected `src/ui/pages/Overview.tsx` and confirmed only Meta freshness is shown today.
- Inspected `scripts/seed.ts` and confirmed the repo already relies on NeoDove CSV exports from `/Users/openclaw/projects/openclaw-marketing-team/output/meta-ads/account-audit`, including `neodove_1.csv` through `neodove_4.csv`.

## 3. Root cause / gap analysis

| # | Architecture says | Implementation does | Gap |
|---|---|---|---|
| G1 | NeoDove should run as webhook-first plus hourly reconciliation. | Webhook ingress exists and CSV import exists, but only as disconnected primitives. | No orchestration turns those primitives into a dependable live source. |
| G2 | Every source must expose freshness metadata. | Meta writes `sync_runs` and `source_freshness`, but NeoDove does not. | Operators cannot tell whether NeoDove is fresh or stale. |
| G3 | Missed webhook data should be corrected by scheduled reconciliation. | CSV import is manual-only. | There is no hourly correctness loop for NeoDove. |
| G4 | The UI must surface source freshness. | Overview shows Meta freshness only. | The dashboard cannot signal whether NeoDove-backed pipeline and deal metrics are safe to act on. |

## 4. Architecture analysis

1. `docs/architecture.md` says NeoDove is a push + pull/reconcile source, with hourly reconciliation correcting drift or missed webhook events, and that the UI must surface freshness for every source.
2. If the architecture were fully implemented as written, this issue would not still exist because NeoDove would already have runtime reconciliation and visible freshness.
3. The current gap is between an implemented ingress path and the still-missing reliability layer around reconciliation, sync logging, and operator-facing freshness.

## 5. Discussion Summary

The work started immediately after hydration confirmed that `TODO-002` was the true next step. The human first asked for a grounded explanation of the next todo, then asked for a spot check on the current deal-amount source, and then approved execution once the stale footer and the current NeoDove state were both clarified.

Investigation narrowed the problem quickly. The repo already had a secure webhook path and a manual CSV import, so the missing work was not “connect NeoDove” in the abstract. The real gap was the reliability layer around NeoDove: scheduled reconciliation, freshness persistence, sync audit rows, and Overview visibility. That changed the session from a connector build to an orchestration build.

The core question became whether hourly reconciliation needed a new source contract or whether it should formalize the export-based model already present in the repo. Inspection of `scripts/seed.ts` showed that the project already depended on local `neodove_*.csv` exports in the `openclaw-marketing-team/output/meta-ads/account-audit` directory. That made the answer clear: `TODO-002` should reuse that export-based path rather than inventing an unverified NeoDove read API mid-session.

The main trade-off was how much to refactor the existing Meta freshness implementation versus shipping NeoDove with parallel logic. A fully generic sync framework would reduce duplication, but it would also widen the change surface in a repo that is still using idempotent bootstrap patterns rather than a broader abstraction layer. The chosen path was a dedicated `neodove-sync.ts` service that mirrors the Meta approach closely enough to keep behavior consistent without expanding scope unnecessarily.

Rejected alternatives:
- leave webhook freshness implicit by relying on `MAX(creation_date)` only: rejected because the architecture requires attempted/succeeded timestamps, status, row counts, and error summaries
- invent a new outbound NeoDove pull client: rejected because the approved and documented milestone-1 direction is webhook-first plus reconciliation from exported data
- surface NeoDove freshness only in admin stats: rejected because freshness belongs on the operator-facing Overview, consistent with `TODO-001`

Deferred decisions:
- budget history remains under `TODO-003`
- deeper path instrumentation remains under `TODO-004`
- stronger browser automation remains deferred because Chrome DOM inspection is still partially blocked in this environment

## 6. Design decisions

**D1. Reuse the existing export-based NeoDove reconciliation model**
The repo already seeds from local NeoDove CSV exports, so `TODO-002` should extend that model into an hourly runtime reconciliation path instead of inventing a new, unverified source contract mid-session.

**D2. Track NeoDove freshness through both webhook and reconciliation paths**
Webhook ingestion should update NeoDove freshness immediately, while reconciliation should record a fuller sync run and overwrite webhook-derived uncertainty when richer export data is available.

**D3. Surface NeoDove freshness on the main Overview page**
Freshness belongs in the operator’s main decision surface, consistent with the Meta implementation from `TODO-001`.

## 7. Documentation Changes

Update Architectural doc (delta update only)

**Code changes:**

1. `src/server/connectors/neodove.ts` edit: return richer import and webhook processing details for freshness and reconciliation orchestration.
2. `src/server/lib/neodove-sync.ts` new: add NeoDove webhook freshness updates, hourly reconciliation orchestration, and scheduler startup.
3. `src/server/routes/webhooks.ts` edit: route NeoDove webhook processing through the sync service.
4. `src/server/routes/admin.ts` edit: NeoDove import endpoint uses the reconciliation service and records freshness.
5. `src/server/routes/overview.ts` edit: include NeoDove freshness in the overview payload.
6. `src/server/index.ts` edit: start the NeoDove scheduler at API startup.
7. `src/ui/pages/Overview.tsx` edit: display NeoDove freshness next to Meta freshness.
8. `docs/todo.md`, `hydration.md`, and `docs/architecture.md` delta edits: capture the new runtime behavior and next step.

**Tests:**

- Build: `npm run build`
- Integration: trigger manual NeoDove reconciliation and verify `sync_runs` + `source_freshness`
- Integration: verify webhook processing updates NeoDove freshness
- Integration: verify overview payload includes NeoDove freshness
- Browser/UI: verify Overview shows NeoDove freshness, or record the blocking reason if browser automation remains unavailable

## 8. Verbatim chat

Human:
- “hydrate on aha-marketing-dashboard, arch+hydration+todos, and once 100% sure about what's going on, open up the next TODO. tell me what's it about, and wait for my next instructions”
- “fix that footer, thats indeed stale. also, spot check - where will you get the deal amount from?”
- “ok, execute todo 002 now”
- “ok”

Agent summary:
- Hydrated the repo, confirmed `TODO-002` is the next real implementation item, fixed the stale todo footer, traced the current deal-amount sources, investigated the NeoDove webhook/import/runtime gaps, and presented the execution plan before implementation.

## 9. Result

**Commits:**
- Pending

**Files changed:**

| File | Change | Commit |
|------|--------|--------|
| `docs/work-sessions/FEATURE-003.md` | Work-session journal for NeoDove reconciliation and freshness visibility | Pending |
| `docs/todo.md` | Marked `TODO-002` done and recorded verification evidence | Pending |
| `hydration.md` | Updated restart contract for completed `TODO-002` and next-step focus | Pending |
| `docs/architecture.md` | Delta-updated NeoDove reconciliation and current live-state notes | Pending |
| `src/server/connectors/neodove.ts` | Added detailed import/webhook result metadata for sync orchestration | Pending |
| `src/server/lib/neodove-sync.ts` | Added NeoDove webhook freshness, reconciliation orchestration, and scheduler startup | Pending |
| `src/server/routes/webhooks.ts` | Routed NeoDove webhook processing through the sync service | Pending |
| `src/server/routes/admin.ts` | Manual NeoDove import now uses reconciliation orchestration and records freshness | Pending |
| `src/server/routes/overview.ts` | Overview payload now includes NeoDove freshness | Pending |
| `src/server/index.ts` | Starts NeoDove scheduler at API startup | Pending |
| `src/ui/pages/Overview.tsx` | Added NeoDove freshness card beside Meta freshness | Pending |

## 10. Deferred items

- Budget snapshot history remains under `TODO-003`
- End-to-end path instrumentation remains under `TODO-004`
- Browser DOM inspection through Chrome automation remains partially blocked in this environment because Apple Events JavaScript is disabled and the sandbox could not reach the remote-debugging endpoint reliably
