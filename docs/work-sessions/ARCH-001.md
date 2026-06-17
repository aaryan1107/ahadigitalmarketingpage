# ARCH-001: Live hourly optimization architecture for Meta + NeoDove

**Date:** 2026-04-03

**Type:** Architecture Change

**Severity:** High

**Reported:** Product-direction clarification during hydration and stabilization follow-up.

**Agent:** GPT-5 Codex

**Gitlab URL:** Not available in local hydration context. No git remote configured in this repo.

## 1. Symptom / Goal

**What was found:** The repo had working local reporting and connector scaffolding, but it was still effectively operating as an offline/local-cache dashboard. The user clarified that the actual goal is a live hourly marketing optimization system for Meta + NeoDove, with swimlane analytics, budget impact tracking, CAC, conversion percentages, ticket size, campaign effectiveness, and exact drop-off visibility across the full acquisition path.

**Why it matters:** An offline or manually refreshed dashboard cannot support budget optimization decisions reliably. The architectural center of gravity must shift from static reporting to freshness-aware hourly decision support.

**Goal:** Define the target live architecture, ordered implementation plan, and restart-safe documentation contract before implementation begins.

## 2. Investigation

- Reviewed the stabilized repo state after GAP-001.
- Confirmed the current app reads local SQLite state rather than operating as a guaranteed live hourly dashboard.
- Confirmed Meta and NeoDove connectors exist but no scheduler, freshness metadata, or budget history model exists.
- Aligned with the user on four explicit objectives:
  - live latest data is the priority
  - budget changes must be analyzable through the funnel
  - NeoDove provides ticket size / deal value
  - the dashboard exists for campaign optimization
- Additional clarification:
  - drop-off insight must cover not just website pages but also Meta-path and off-site path stages

## 3. Root cause / gap analysis

| # | Architecture says | Implementation does | Gap |
|---|---|---|---|
| G1 | The system should be live and updated hourly. | The app currently depends on local data state and manual refresh/reseed patterns. | No hourly live operating model exists. |
| G2 | Budget changes should be analyzable over time. | Current schema stores only the latest campaign budget fields. | No budget history or snapshot model exists. |
| G3 | Operators need trustworthy latest data. | There is no freshness contract or sync-run audit model. | The UI cannot show whether data is safe to act on. |
| G4 | The dashboard should optimize campaigns, not only report. | Current UI/API focus on static summaries. | Optimization workflow is under-specified and under-built. |

## 4. Architecture analysis

1. The updated architecture doc says the target system is a live hourly optimization dashboard for Meta + NeoDove with freshness tracking, budget history, and canonical metrics.
2. If that architecture were fully implemented, the current “offline cache” limitation would not remain.
3. The main gap is between the existing local-reporting substrate and the required live operating model.

## 5. Discussion Summary

- The user clarified that seeing the app run locally was not enough because the dashboard must be truly useful for ongoing budget optimization.
- The discussion moved from “is it live right now?” to “what architecture is required for this to become a dependable optimization loop?”
- The answer that emerged:
  - Meta must sync hourly
  - NeoDove must be live and reconciled
  - budget history must be preserved
  - optimization metrics must be canonical
  - docs must be good enough to restart implementation perfectly in a new session
- The user explicitly requested that architecture, hydration, and todo docs be prepared first and kept in sync after every todo item.

## 6. Design decisions

**D1. Move to hourly live-source architecture**
Meta becomes an hourly pull source; NeoDove becomes webhook-first with hourly reconciliation.

**D2. Add freshness as a first-class concern**
The system must store and display sync status and freshness, not assume freshness implicitly.

**D3. Preserve budget history explicitly**
Budget-impact analysis requires snapshots, not inference from the latest campaign row.

**D4. Make documentation restart-safe**
`hydration.md`, `docs/architecture.md`, and `docs/todo.md` form the operational restart contract and must be updated together.

**D5. Treat drop-off as an end-to-end path problem**
The system must model where traffic leaks across Meta delivery, on-site flow, off-site flow, and CRM progression rather than limiting analysis to website pages alone.

**D6. Use browser-backed verification before sign-off**
Because this is an operator dashboard, code and API checks are not enough on their own. UI-affecting work must be verified in a real browser before a todo is considered complete.

## 7. Documentation Changes

**Docs changed:**

1. `hydration.md`: rewritten to be restart-safe and operational.
2. `docs/architecture.md`: updated from local-reporting description to target live optimization architecture.
3. `docs/todo.md`: added ordered implementation plan with statuses and acceptance criteria.
4. `docs/work-sessions/ARCH-001.md`: created to capture the design reasoning and approved direction.

**Implementation status:**

- No live-architecture code implementation has started yet.
- Next implementation item is `TODO-001`.

## 8. Verbatim chat

Human:
- “So its all offline. we need live. so do this: first based on what we agree upon doing, update the final arch doc, then prepare a todo list, and hydration doc. after every todo, continue updating hydration doc so that it can be restarted in a new session, and arch+hydration+todo list should always restart in a 100% perfect way.”
- “1: the entire point of the dashboard is, to be able to see and analyze swimlanes, their performance, budgets, funnel, conversion percents, CAC, and get insights on the effectiveness of current campaigns. latest data is what's important. and i need live data, updated hourly.”
- “2: we keep tweaking the budget of individual campaigns. i need to be able to see effect of budget on leads through the pipeline.”
- “3. for ticket size per deal, neodove campaigns have the data.”
- “4. it is meant to be a marketing campaign optimization flow.”
- “propose what we should do, discuss with me and upon my approval, prepare the docs first, that i mentioned, then we'll start first todo item”
- “yes”
- “not just website drop offfs, even outside of that. can we have insights into meta path?”
- “yes do that. update all todos docs hydration etc”
- “ok. also can you connect to a browser and navigate?”
- “get yourself a browser before you start. you'll be looking at your own code.”
- “update hydration doc with the availablity of browser, and the method. also write other build rules etc. eg make sure to test each todo on browser before signing it off. ensure all docs are fully primed to retain consistency and hydration across sessions and agents. then ask for my permission to go ahead.”

Agent summary:
- Proposed the live hourly architecture and docs-first process, broadened the design from website-only drop-off analysis to full end-to-end path observability, established a browser-backed workflow, and updated the docs to require browser verification and cross-session consistency.

## 9. Result

**Commits:**
- Pending

**Files changed:**

| File | Change | Commit |
|------|--------|--------|
| `hydration.md` | Restart-safe operational hydration | Pending |
| `docs/architecture.md` | Live optimization architecture definition | Pending |
| `docs/todo.md` | Ordered implementation plan | Pending |
| `docs/work-sessions/ARCH-001.md` | Architecture discussion journal | Pending |

## 10. Deferred items

- Actual implementation of `TODO-001`
- Push to origin remains blocked until a git remote is configured
