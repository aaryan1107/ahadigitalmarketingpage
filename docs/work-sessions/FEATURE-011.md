# FEATURE-011: TODO-007 Remaining — Segments 2 & 4

**Date:** 2026-04-05
**Status:** Segments 2 & 4 DONE — commit `1a83cc8`. Awaiting confirmation to proceed with Segment 3.

## Scope (This Session)

Resuming TODO-007. Implementing in order: 2 → 4 → 3 → 1.
This file covers Segments 2 and 4. Stop for confirmation after both are complete.

### Segment 2 — Naming & UTM Compliance (Sanity View section + website tracking doc fix)
- Add `namingCompliance` section to `GET /api/sanity`
  - % active Meta campaigns with AHA_ prefix naming
  - % GA4 sessions with resolved utm_campaign (not numeric Meta ID, not GA4 fallback values)
- Render in `Sanity.tsx` as section 10
- Fix auth inconsistency in `website-tracking-integration.md`
  - Events 1 & 2 said "No auth required" but the endpoint enforces `x-aha-track-key` when `TRACK_API_KEY` env is set
  - Update Events 1 & 2 code examples to include the key header for consistency

### Segment 4 — UI Wiring
- `Attribution.tsx`: Render `exactCoverage` per swimlane (API has been returning this since FEATURE-010, never rendered)
- `useApi.ts`: Add `useGA4Sources(range)` and `useGA4Pages(range)` hooks
- `PathDropoff.tsx`: Add GA4 Session Sources and GA4 Top Pages sections below existing content

## Key Facts from DB Verification (2026-04-05)

- `ga4_daily.bounce_rate` stored as 0.0–1.0 decimal — needs weighted avg when aggregating
- `ga4_daily.campaign` = numeric Meta campaign IDs → needs JOIN with `meta_campaigns` for names
- Active Meta campaigns: 4 total, 0 with AHA_ prefix (0% naming compliance)
- GA4 UTM resolution: 0% of sessions have a human-readable utm_campaign (all are numeric Meta IDs or GA4 fallback values)
- `neodove_leads.assigned_to`: 99.9% filled — CRM/Sales sections are buildable (not blocked)
- `neodove_leads.first_call_attempt`: 58.7% filled for 2026-01-01+ leads

## Files Changed

```
src/server/routes/sanity.ts           — namingCompliance section added
src/ui/pages/Sanity.tsx               — section 10: Naming & UTM Compliance
/Users/openclaw/Downloads/website-tracking-integration.md  — auth fix for Events 1 & 2
src/ui/hooks/useApi.ts                — useGA4Sources, useGA4Pages hooks
src/ui/pages/Attribution.tsx          — exactCoverage card below swimlane table
src/ui/pages/PathDropoff.tsx          — GA4 Sources + GA4 Top Pages sections
```

## Verification (all passed, 2026-04-05)

- [x] `npm run build` passes cleanly — committed as `1a83cc8`
- [x] `GET /api/sanity?range=30d` includes `namingCompliance`: 0/4 campaigns with AHA_ prefix; 0/7.6K Meta paid sessions with resolved utm_campaign; 43/13.4K all-source resolved (0.3%); note field populated
- [x] Sanity View §10 renders correctly (verified via page text extraction): Campaign Naming 0% red pill, 4 non-compliant campaign names listed; UTM Resolution 0% Meta paid red pill, correct session counts
- [x] Attribution tab shows exactCoverage section: 0-sessions helptext rendered (0 web sessions tracked, coverage will auto-populate once tracking snippet is live)
- [x] Path tab: GA4 Traffic Sources (13.4K sessions, 40 rows) and GA4 Top Pages (100 visitor paths) both rendering correctly
  - Bug caught and fixed: PathDropoff was checking `ga4Sources?.sources` and `ga4Sources.total` but API returns `ga4Sources?.rows` and `ga4Sources.totalSessions`. Fixed before commit.
- [x] website-tracking-integration.md Events 1 & 2 now include `x-aha-track-key` header, consistent with Events 3–5

## Findings Worth Noting

- GA4 `campaign` column for Meta paid sessions contains numeric Meta IDs (e.g. `120234929188820378`), not names → 0% UTM resolution for Meta paid traffic. The 43 "resolved" sessions are Google auto-tagged (cross-network/Shopping), not genuine Meta UTMs.
- `exactCoverage` was silently returning data from the API since FEATURE-010 but was never wired into the UI. Now visible.
- GA4 analytics endpoints (`/api/analytics/ga4-sources`, `/api/analytics/ga4-pages`) existed since FEATURE-010 but were never wired to the Path tab. Now visible.
- API response shape for analytics endpoints: `rows` (not `sources`/`pages`), `totalSessions` (not `total`) — future consumers should use those keys.
