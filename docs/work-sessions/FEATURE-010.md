# FEATURE-010: TODO-007 — Person-level Journey Stitching, GA4 Analysis & Sanity View

**Date:** 2026-04-05
**Status:** Complete

## Summary

Implemented TODO-007 in full across three parts: GA4 pagePath analytics, exact phone-based attribution stitching, and the Sanity View system health page.

---

## Part 1: GA4 pagePath + Analytics Endpoints

### Changes
- **`src/server/db/bootstrap.ts`**: Added `ga4_pages` table + indexes, plus migration columns for `journey_sessions`:
  - `contact_number TEXT`
  - `neodove_lead_id INTEGER`
  - `attribution_confidence TEXT DEFAULT 'swimlane'`
- **`src/server/connectors/ga4.ts`**:
  - Added `fetchGA4PageReport()` — second GA4 API call with `pagePath` dimension (50K row limit)
  - Added `getUpsertPageStmt()` — lazy function (NOT module-level) to avoid startup-time table-missing error
  - Updated `refreshGA4Data()` to run both reports in parallel via `Promise.all()`, then one transaction for both upserts
  - Added `queryGA4Sources()` — JOINs `meta_campaigns` on numeric campaign ID for name resolution
  - Added `queryGA4Pages()` — top 100 pages by pageviews
- **`src/server/routes/analytics.ts`** (new):
  - `GET /api/analytics/ga4-sources?range=X` — sessions by source/medium/campaign with Meta name resolution
  - `GET /api/analytics/ga4-pages?range=X` — top 100 pages
  - `GET /api/analytics/link-click-gap?range=X` — per-campaign Meta link_clicks vs GA4 sessions gap analysis

### Key design note
`getUpsertPageStmt()` must be a function call, not a module-level `const`, because `ensureRuntimeSchema()` creates the table at server startup and the prepared statement would otherwise fail before the table exists.

---

## Part 2: Exact Attribution Stitching Engine

### How it works
- **Join key:** `journey_sessions.contact_number = neodove_leads.contact_number` (phone number match)
- **Write:** Sets `neodove_lead_id` (FK to neodove_leads.id) + `attribution_confidence = 'exact'`
- **Trigger:** Runs after every NeoDove ingestion — both webhook (`runNeodoveWebhookSync`) and reconciliation (`runNeodoveReconciliation`)
- Sessions that don't match remain at default `attribution_confidence = 'swimlane'`

### Changes
- **`src/server/lib/neodove-sync.ts`**:
  - Added `runExactAttributionJoin()` — UPDATE query matching on contact_number, exported for direct invocation
  - Called at end of `runNeodoveWebhookSync()` (after successful ingestion)
  - Called at end of `runNeodoveReconciliation()` (after successful ingestion)
- **`src/server/routes/attribution.ts`**:
  - Added `GET /api/attribution/utm?range=X` — coverage summary (exact vs swimlane) + UTM breakdown for exact-matched sessions. Returns empty rows + explanatory note until UTM snippet is deployed on site.
  - Added `exactCoverage` field to each swimlane in `GET /api/attribution/swimlanes` — shows `{totalSessions, exactSessions, exactCoveragePct}` per swimlane.

### Current state
- `journey_sessions` table has 0 rows (tracking snippet not yet deployed on production site)
- UTM attribution endpoint responds correctly with 0 exact sessions and an explanatory note
- Once tracking snippet is live and NeoDove webhooks fire, joins will populate automatically

---

## Part 3: Sanity View

### Backend: `src/server/routes/sanity.ts` (new)
Single aggregated endpoint `GET /api/sanity?range=X` returning all 9 sections in one response:

| Section | Source | Key metric |
|---------|--------|------------|
| 1. Data Freshness | `source_freshness` table | Status + last sync per source |
| 2. Attribution Coverage | `journey_sessions` | Exact % per swimlane |
| 3. Link-Click Gap | `meta_daily_stats` + `ga4_daily` | 44% overall gap (30d) |
| 4. GA4 Top Pages | `ga4_pages` | Flagged paths: `/super-admin`, `/merchant`, etc. |
| 5. GA4 Sources | `ga4_daily` | Sessions by source/medium |
| 6. NeoDove Lead Sources | `neodove_leads.source_type` | Count, hot%, conv% |
| 7. Funnel Health | `funnel_daily` | Drop-off % across 7 stages |
| 8. Budget Pacing | `meta_campaigns` + `meta_daily_stats` | Actual vs expected spend % |
| 9. Recent Sync Runs | `sync_runs` | Last 20 runs across all sources |

Flagged paths (suspicious admin routes getting real GA4 traffic): `/super-admin`, `/merchant`, `/admin`, `/wp-admin`, `/phpmyadmin`.

### Frontend: `src/ui/pages/Sanity.tsx` (new)
- 9 card-based sections with color-coded status indicators
- Pacing status: under (<70%), on-track (70–120%), over (>120%)
- Flagged paths highlighted in red with ⚠ indicator
- StatusDot component: green/amber-pulse/red for success/running/failed

### Wiring
- `src/server/index.ts`: Added `sanityRoutes` import and `app.route('/api/sanity', sanityRoutes)`
- `src/ui/hooks/useApi.ts`: Added `useSanity()` hook
- `src/ui/App.tsx`: Added `Sanity` import, tab entry, and route

---

## Observations from live data (30d range)

- **Link-click gap**: 44% overall — 46K Meta link clicks → ~26K GA4 sessions tracked. Matches prior pattern.
- **Flagged pages**: 4 suspicious paths getting real GA4 traffic (admin/merchant routes). Worth investigating origin.
- **Meta freshness**: Shows last error "Meta API error 400" from an older sync attempt — current status is `success`.
- **Budget pacing**: 4 active campaigns tracked.
- **Funnel**: 7 stages from `web.session` through `lead.converted` with drop-off %.
- **Attribution coverage**: 0% exact — expected, as tracking snippet not yet deployed on prod.

---

## Files Changed

```
src/server/db/bootstrap.ts            — ga4_pages table + journey_sessions migrations
src/server/connectors/ga4.ts          — fetchGA4PageReport, queryGA4Sources, queryGA4Pages
src/server/routes/analytics.ts        — NEW: ga4-sources, ga4-pages, link-click-gap
src/server/routes/attribution.ts      — utm endpoint, exactCoverage in swimlanes
src/server/routes/sanity.ts           — NEW: aggregated sanity endpoint
src/server/lib/neodove-sync.ts        — runExactAttributionJoin(), called post-ingestion
src/server/index.ts                   — registered analyticsRoutes, sanityRoutes
src/ui/pages/Sanity.tsx               — NEW: Sanity View page
src/ui/hooks/useApi.ts                — useSanity() hook
src/ui/App.tsx                        — Sanity tab + route
```
