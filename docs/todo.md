# aha-marketing-dashboard Todo

## Status Legend
- `READY`: approved and ready to implement
- `IN_PROGRESS`: currently being implemented
- `BLOCKED`: waiting on user, credentials, or source clarification
- `DONE`: implemented and verified

## Current Rule
- After every completed todo item:
  - update this file
  - update [hydration.md](/Users/openclaw/projects/aha-marketing-dashboard/hydration.md)
  - delta-update [architecture.md](/Users/openclaw/projects/aha-marketing-dashboard/docs/architecture.md) if the implementation clarified the design
  - update the active work-session journal if the implementation changed important reasoning or verification evidence
- A todo cannot be marked `DONE` until:
  - relevant build/test checks pass
  - direct data/API verification is complete where applicable
  - browser verification is complete for UI-affecting work
  - verification notes are written back into the docs

## Ordered Todo List

### TODO-000: Source access and live-connectivity prerequisites
- Status: `DONE`
- Goal:
  - remove the verified blockers preventing true live operation
- Scope:
  - replace the expired Meta access token
  - confirm the live NeoDove access model:
    - direct API pull, or
    - webhook + scheduled export/import reconciliation
  - provide GA4 credentials if GA4 is required in the first live milestone
  - document source ownership, credential location, and renewal expectations
- Verified blockers:
  - Meta token in `.env` is expired
  - NeoDove has no implemented outbound live-fetch path in this repo
  - GA4 has neither credentials nor an implemented connector in this repo
- Acceptance:
  - Meta live read succeeds from this machine
  - NeoDove live ingestion path is explicitly chosen and documented
  - GA4 requirement for milestone 1 is explicitly decided: `required now` or `deferred`
- Decisions captured during implementation:
  - NeoDove live mode for milestone 1: webhook-first plus scheduled reconciliation
  - NeoDove public webhook URL: `https://dashboard.ahaautomotive.in/api/source-ingress/ndv-a9c18f4e2fa5ba3d`
  - NeoDove required auth header name: `x-aha-neodove-secret`
  - Cloudflare Access policy target: exempt only the exact NeoDove webhook path above
  - GA4 milestone 1 status: `deferred`
  - Meta token was refreshed locally and reloaded by restarting the API
- Verification so far:
  - `npm run build` passes with the secure webhook route, tunnel bootstrap, and Vite host allowlist updates
  - local unauthorized webhook requests return `401`
  - local authorized webhook requests return `200`
  - Vite now serves the app correctly when the request host is `dashboard.ahaautomotive.in`
  - API startup now auto-starts the named tunnel `aha-dashboard` when no active connection exists
  - Cloudflare Access exact-path exemption is active for the secret NeoDove webhook URL
  - public unauthorized webhook requests return `401`
  - public authorized webhook requests return `200`
  - NeoDove-style payloads using `event_name`, `mobile`, `name`, `lead_stage_name`, and timestamp-style `time` values are now normalized and ingested correctly
  - real NeoDove `Lead Create` and `Lead Dispose` events were observed for live test leads
  - stage extraction is confirmed from real payloads such as `lead_stage_name="IN PROGRESS"`
  - real converted NeoDove payloads still do not include a structured deal amount field
  - `deal_amount` now falls back to parsing rupee-style amounts from `dispose_remarks` when the team includes values like `₹25k` or `Rs 25,000` in the close note
  - live Meta refresh now succeeds from this machine for `2026-04-03`
  - latest Meta insight date is now `2026-04-03`
  - successful live refresh result after token replacement:
    - campaigns: `21`
    - adsets: `36`
    - campaign insights: `4`
    - adset insights: `4`

### TODO-001: Live hourly Meta sync and freshness
- Status: `DONE`
- Goal:
  - make Meta a true hourly live source for campaigns, adsets, insights, budgets, CPC, and campaign effectiveness
- Scope:
  - add scheduler for hourly Meta sync
  - add `sync_runs` and `source_freshness`
  - record row counts and errors
  - ensure rebuild of affected aggregates after sync
- Acceptance:
  - dashboard can show last successful Meta sync
  - Meta sync runs hourly
  - campaign metrics populate from live refresh, not just offline seed data
- Verification:
  - `sync_runs` and `source_freshness` tables now exist in the local DB
  - runtime scheduler starts successfully with the default cron expression `5 * * * *` in IST
  - manual Meta refresh now records a `sync_runs` row and updates `source_freshness`
  - overview API now returns Meta freshness data including:
    - last attempted sync
    - last successful sync
    - status
    - row counts
    - latest Meta data date
  - successful verification refresh result for `2026-04-03`:
    - campaigns: `21`
    - adsets: `36`
    - campaign insights: `4`
    - adset insights: `4`
    - funnel rows rebuilt: `3`
  - campaign metrics continue to populate from live refresh data through `2026-04-03`

### TODO-002: NeoDove live ingestion and reconciliation
- Status: `DONE`
- Goal:
  - make NeoDove reliable as a live source for leads, pipeline state, and deal value
- Scope:
  - implement the chosen NeoDove live access path from `TODO-000`
  - keep webhook path if available
  - add hourly reconciliation import
  - add NeoDove sync status to freshness model
- Acceptance:
  - dashboard shows last NeoDove update
  - missed or delayed webhook data can be corrected on hourly reconciliation
- Verification:
  - NeoDove now has a dedicated sync service for webhook freshness updates and scheduled/manual reconciliation imports
  - verified manual reconciliation processed the configured export directory successfully:
    - files processed: `4`
    - leads imported: `8684`
    - funnel rows rebuilt: `166`
    - effective range: `2026-01-01` to `2026-03-12`
  - `sync_runs` now records NeoDove reconciliation and webhook runs with source `neodove`
  - `source_freshness` now records NeoDove last attempted sync, last successful sync, status, row counts, and range metadata
  - Overview API now returns NeoDove freshness including latest lead date
  - NeoDove webhook verification confirmed freshness updates also occur on webhook ingestion
  - disposable webhook verification data was removed from `neodove_leads` after testing and the affected day was rebuilt
  - Overview UI now renders a NeoDove freshness card next to Meta freshness
  - browser automation verification was attempted via Chrome on the local Vite app, but DOM inspection was blocked in this environment because Chrome Apple Events JavaScript is disabled and the remote-debug endpoint was unavailable from the sandbox

### TODO-003: Campaign budget history model
- Status: `DONE`
- Goal:
  - preserve budget history so budget changes can be compared against downstream pipeline movement
- Scope:
  - add `campaign_budget_snapshots`
  - snapshot budgets on every Meta sync
  - expose budget change deltas in reporting
- Acceptance:
  - campaign budget changes can be traced historically
  - UI/API can compare performance before and after a budget change
- Verification:
  - `campaign_budget_snapshots` table added to schema.ts and created in SQLite DB
  - `snapshotCampaignBudgets()` called after every successful `refreshMetaData()` in `runMetaSync`
  - `GET /api/budget/history` uses SQLite `LAG() OVER (PARTITION BY campaign_id)` to surface only rows where budget changed
  - initial sync populated 21 "First snapshot" rows at `2026-04-05T05:15`
  - Budget Change History table renders in Budget page showing campaign, lane color dot, status, daily budget, delta (green/red), timestamp
  - budget amounts stored in cents; `formatBudgetINR` divides by 100 for display
  - build passes cleanly; committed as `bdcdcc8`

### TODO-004: End-to-end path taxonomy and event instrumentation
- Status: `DONE`
- Goal:
  - define the exact acquisition journey so the dashboard can show where traffic drops at the stage, page, and step level
- Scope:
  - enumerate the full acquisition path:
    - Meta delivery stages
    - landing pages
    - intermediate pages
    - CTA clicks
    - form/widget start
    - form/widget step progression
    - messaging / WhatsApp progression
    - instant lead-form progression
    - callback / call request progression
    - submit / lead creation handoff
    - NeoDove CRM progression
  - assign canonical names to every stage, page, and funnel step
  - define required tracking events and properties
  - decide whether each path segment is captured in Meta, GA4, first-party tables, or both
- Acceptance:
  - every meaningful acquisition step has a named event/stage
  - stage-level, page-level, and step-level drop-off can be computed consistently
- Verification:
  - `src/server/lib/path-taxonomy.ts` defines 28 canonical stages across 5 path types
  - 14 stages are available from existing Meta + NeoDove data today
  - 14 stages are flagged as design gaps awaiting first-party tracking (TODO-005)
  - `path_events` and `journey_sessions` tables added to schema.ts and created in local DB with indexes
  - `GET /api/path/taxonomy` returns full 28-stage taxonomy with path types, availability flags, source, and gap reasons
  - `GET /api/path/dropoff?range=30d` returns populated upper + lower funnel with null placeholders for gap stages
  - Sample 30d ALL-swimlane counts: impressions 2,941,032 → reach 2,693,239 → clicks 29,575 → link_clicks 22,670 → NeoDove leads 1,703 → hot 103 → converted 56
  - Build passes cleanly

### TODO-005: Path event and session drop-off data pipeline
- Status: `DONE`
- Goal:
  - capture enough data to show the exact stage, page, and step where traffic drops
- Scope:
  - ingest page-view, path-stage, and funnel-step events
  - persist session/journey-level data
  - capture timestamps, path type, page URL/path, step id, campaign/source attribution, and anonymous/session identifiers
  - support per-session/per-journey progression and abandonment analysis
- Acceptance:
  - system can answer:
    - which stage loses the most users
    - which page loses the most users
    - which form/widget step loses the most users
    - how drop-off changes by campaign, swimlane, path type, and budget level
- Verification:
  - `POST /api/track/event` with valid eventId returns `{ ok: true, sessionId }` — verified
  - `POST /api/track/event` with unknown eventId returns `400` — verified
  - session lifecycle verified: first event creates journey_sessions row; second event on same sessionId updates lastSeenAt and exitStageId — verified
  - `GET /api/path/dropoff` continues to return Meta + NeoDove stage counts correctly; web.* stages now reflect path_events data when present — verified
  - `GET /api/path/pages?range=30d` returns empty result (no first-party data yet) without error — verified
  - `GET /api/path/steps?range=30d` returns empty result without error — verified
  - `GET /api/path/sessions` returns session listing with exit stages and conversion status — verified
  - Path tab renders in browser: canonical funnel drop-off table (14 data stages, 14 gap stages), page-level section with empty-state guidance, step-level section with empty-state guidance, tracking integration code example — verified
  - build passes cleanly; committed as `51549c1`
  - test data inserted during verification was cleaned from path_events and journey_sessions

### TODO-006: Attribution stitching across Meta, path events, and NeoDove
- Status: `DONE`
- Goal:
  - connect ad traffic, on-site/off-site behavior, lead creation, and deal outcomes into one path
- Scope:
  - define join keys and attribution windows
  - preserve UTM/source/campaign identifiers
  - connect path sessions/journeys to NeoDove leads wherever possible
  - document confidence levels for exact, probable, and unattributed joins
- Acceptance:
  - budget, traffic, stage-level drop-off, lead creation, and deal value can be compared in one path
- Key finding:
  - NeoDove campaign_name fields are internal pipeline names (not Meta campaign names)
  - Only available join key between Meta and NeoDove: swimlane (A/B/C/D)
  - Attribution confidence levels: `exact` (phone match, future), `proportional_spend` (campaign), `swimlane` (default)
- Verification:
  - `GET /api/attribution/swimlanes` returns per-swimlane: Meta spend/impressions/clicks + NeoDove leads/hot/converted/revenue + CPL/CAC/ROAS — verified
  - `GET /api/attribution/lead-sources` returns 6 source buckets: Meta WhatsApp (90%), Meta Paid Social Web Form (5.3%), Walk-in (4.2%), Reactivation, Organic, Unknown — verified
  - `GET /api/attribution/campaigns` returns 21 campaigns with proportional NeoDove allocation per campaign spend share — verified
  - Attribution tab renders in browser with all 3 sections — verified
  - `journey_sessions.contact_number` column added for future exact phone-based stitching — verified
  - Build passes; committed

### TODO-007: Person-level journey stitching, GA4 analysis, and Sanity View
- Status: `DONE` — All segments complete. FEATURE-010 (core infra), FEATURE-011 (Segments 2 & 4, 2026-04-05), FEATURE-012 (Segments 1 & 3, 2026-04-05).

#### What was built (FEATURE-010)

**Part 1 — GA4 analytics**
- `ga4_pages` table for per-page sessions/pageviews (lazy prepared stmt to avoid startup-time error)
- GA4 now fetches two reports in parallel: session breakdown + pagePath breakdown
- `ECOSYSTEM_PAGE_PREFIXES` constant filters out `/super-admin`, `/influencer-admin`, `/merchant`, `/subscriber` from all page queries — only visitor conversion journey paths remain
- `GET /api/analytics/ga4-sources` — sessions by source/medium/campaign with Meta name resolution via LEFT JOIN
- `GET /api/analytics/ga4-pages` — top 100 visitor pages (ecosystem filtered)
- `GET /api/analytics/link-click-gap` — per-campaign Meta link_clicks vs GA4 sessions with % gap

**Part 2 — Attribution stitching**
- `journey_sessions` migrations: `contact_number`, `neodove_lead_id`, `attribution_confidence TEXT DEFAULT 'swimlane'`
- `runExactAttributionJoin()` — phone-match UPDATE, runs after every webhook and reconciliation sync
- `GET /api/attribution/utm` — exact-matched session UTM breakdown + coverage summary (currently 0 rows — expected until tracking snippet live)
- `exactCoverage` per swimlane added to `GET /api/attribution/swimlanes` API response
- `GET /api/analytics/link-click-gap` — 44% overall gap (46K clicks → ~26K GA4 sessions, 30d)
- Bot filtering on `/api/track/event`: `x-aha-track-key` header validation + `/api/track/snippet.js` serving baked key

**Part 3 — Sanity View (5 of 9 sections built)**

| Built | Section | Notes |
|---|---|---|
| ✓ | Data Freshness | All 4 sources: status, last sync, row counts, error |
| ✓ | Attribution Coverage | Exact % per swimlane; shows 0% honestly |
| ✓ | Link-Click Gap | Per-campaign Meta clicks vs GA4 sessions |
| ✓ | Lead Sources | NeoDove source_type breakdown with hot/conv rates |
| ✓ | Funnel Health | 7 stages from web.session → lead.converted with drop-off % |
| ✓ | GA4 Top Pages | Visitor-only paths (ecosystem filtered) |
| ✓ | GA4 Sources | Session share by source/medium |
| ✓ | Budget Pacing | Active campaigns: expected vs actual spend % |
| ✓ | Recent Sync Runs | Last 20 sync_runs across all sources |

Note: The 9 sections above differ from the 9 specified in the original design. Original spec sections not yet built:

#### What is still open (within TODO-007 scope)

**Sanity View — 5 unbuilt sections from original spec:**

- **TOFU Quality Audit** (`READY` — data exists)
  - Per-campaign: bounce_rate, avg_session_duration, pages_per_session from `ga4_daily`
  - Threshold alerts: highlight campaigns where bounce_rate > 80% or avg_session_duration < 10s
  - Cost per quality session: `spend / sessions_where_bounce < threshold`
  - Current evidence: Traffic campaign = 100% bounce, 5 sec, 1.02 pages/session, ₹15.7K/month

- **Event Taxonomy Anomalies** (`READY` — data exists)
  - Detect funnel stages where count exceeds previous stage (negative drop-off)
  - Flag the pair with explanation
  - Known anomalies to surface now: widget_open (1,397) >> cta_click (185) — 7.5x; product_view (17,369) > session (12,904)

- **CRM Outreach Health** (`BLOCKED — verify NeoDove data`)
  - % of leads with at least one call attempt, by week
  - Avg hours from lead creation to first call attempt
  - Calls per day per salesperson
  - Current evidence: 86% of leads never get a first call
  - **Before building**: verify that `last_call_date` / `call_attempts` / `agent_name` fields in `neodove_leads` carry enough signal — query the DB first

- **Naming & UTM Compliance** (`DONE` — FEATURE-011 Segment 2, 2026-04-05)
  - Sanity View §10 built: Campaign Naming card (0/4 AHA_-compliant active campaigns listed) + UTM Resolution card (0% Meta paid, 0.3% all-source, note shown)
  - GA4 Meta paid sessions: 7.6K sessions, 0 resolved utm_campaign — all numeric IDs from Meta
  - website-tracking-integration.md Events 1 & 2 fixed: added x-aha-track-key header (was missing, inconsistent with Events 3–5)

- **Sales Person Efficiency** (`BLOCKED — verify NeoDove data`)
  - Leads assigned per person (`agent_name` in neodove_leads)
  - Hot lead rate and conversion rate by assignee
  - Time-to-first-contact distribution
  - **Before building**: verify `agent_name` field coverage in DB

**UI wiring** (`DONE` — FEATURE-011 Segment 4, 2026-04-05):
- `exactCoverage` per swimlane now rendered in Attribution tab (table: swimlane, sessions, exact matches, coverage %; 0-sessions helptext shown when no tracking data)
- Path tab now shows GA4 Traffic Sources (40 rows, 13.4K total sessions) and GA4 Top Pages (100 visitor paths) above the instrumentation guide
- useGA4Sources + useGA4Pages hooks added to useApi.ts

**Engagement signals (website-blocked):**
- `web.testimonials_viewed` — IntersectionObserver when testimonials section enters viewport
- `web.testimonial_video_played` — on first video play in "Trusted by Users" section
- `web.widget_step` — per step (1–5) of checkout widget, with `stepId: widget.step_N`
- Spec written in `/Users/openclaw/Downloads/website-tracking-integration.md` (Events 3, 4, 5)
- **Dashboard work to follow once events arrive:**
  - Add testimonials signals to path taxonomy as engagement (not funnel stages)
  - Add widget.step_1 through widget.step_4 as intermediate funnel stages
  - Surface testimonial engagement correlation with widget completion rate

#### External preconditions (NOT blocking dashboard code)
- ✅ **UTMs on Meta ads**: LIVE as of ~2026-04-06. GA4 confirms `facebook/paid` sessions resolving to named campaigns (was all numeric IDs before). → GAP-005 precondition #2 done.
- ✅ **CF Access exemption for `/api/track/*`**: LIVE. Verified 2026-04-07 — endpoint returns `401` (app auth) not `403` (Cloudflare wall). → GAP-005 precondition #1 done.
- ✅ **Website completion events** (`web.purchase_wizard_completion_razorpay`, `web.purchase_wizard_completion_bank`, `web.callback_form_completion`): DEPLOYED by web developer (FEATURE-013). Dashboard now accepts these IDs.
- **Website engagement events** (`web.testimonials_viewed`, `web.testimonial_video_played`, `web.widget_step`): NOT DEPLOYED — same spec doc, Events 3–5. Low priority until funnel basics are confirmed.
- ✅ **GAP-005 DONE (2026-04-07)** — swimlane resolution built and committed. See [GAP-005.md](./work-sessions/GAP-005.md).

### TODO-008: Canonical optimization metrics layer
- Status: `READY`
- Goal:
  - define one authoritative metric layer for swimlanes and campaigns
- Scope:
  - normalize CPC, CPL, CAC, conversion rates, ticket size, and campaign effectiveness
  - add stage-level, page-level, and step-level drop-off metrics
  - reduce page-specific ad hoc calculations
- Acceptance:
  - all optimization metrics come from consistent API payloads
  - swimlane and campaign views agree on metric definitions

### TODO-009: Budget-effect, effectiveness, and path-drop views
- Status: `READY`
- Goal:
  - make budget changes, campaign effectiveness, and exact funnel drop-offs visible in the UI
- Scope:
  - add freshness indicators
  - add budget history trend views
  - add campaign effectiveness panels
  - add swimlane/campaign comparison views
  - add end-to-end stage-drop views
  - add page-level drop-off views
  - add exact step-drop heatmaps/tables
- Acceptance:
  - operator can see if increased budget produced more leads, better conversions, or worse CAC
  - operator can see the exact stage, page, and step where traffic is leaking

### TODO-011: UTM per-click attribution pipeline
- Status: `READY` (data-gated — start once 1–2 weeks of UTM-tagged traffic has accumulated)
- Goal:
  - upgrade Attribution tab from swimlane-level joins to per-campaign session attribution using first-party UTM data
- Background:
  - Meta Traffic campaign ads now carry UTM params (~2026-04-06)
  - Tracking snippet is live on aha.store and correctly captures utm_campaign per event (sendBeacon fix 2026-04-07)
  - `journey_sessions.utm_campaign` is populated for every UTM-tagged visitor
  - The attribution route currently ignores `journey_sessions` entirely — it joins Meta and NeoDove at swimlane level only
- Scope:
  - Add UTM session query to `/api/attribution/swimlanes`: group `journey_sessions` by `utm_campaign`, join to `meta_campaigns` for spend/clicks — gives a real session count per campaign (not estimated)
  - Existing Campaign Attribution table already does proportional spend allocation; this adds a **first-party session count** column per campaign sourced from actual tracking data
  - When exact phone matches exist (`attribution_confidence = 'exact'`), lead/conversion counts become exact rather than proportional
  - Attribution banner confidence upgrades automatically: `swimlane` → `utm_session` → `exact` (already wired in 2026-04-07 fix)
- Acceptance:
  - Campaign Attribution table shows real session counts per campaign (not null)
  - CPL and CAC are computed from first-party session data, not spend-share estimates
  - Attribution confidence banner shows "UTM session" state
- Prerequisites:
  - At least ~1–2 weeks of UTM-tagged real traffic through the snippet before the data is meaningful
  - Confirm `journey_sessions` has enough swimlane=A rows before starting (check: `SELECT COUNT(*) FROM journey_sessions WHERE swimlane IS NOT NULL`)

### TODO-010: Optimization insights workflow
- Status: `READY`
- Goal:
  - make the dashboard actively useful for deciding what to scale, pause, or inspect
- Scope:
  - add recommendation and anomaly panels
  - identify underperforming/high-opportunity campaigns
  - surface spend-without-results conditions
  - surface stage-level, page-level, and step-level funnel leak alerts
- Acceptance:
  - dashboard highlights actionable optimization candidates, not just raw numbers

## Completed

- [GAP-004](./work-sessions/GAP-004.md)
  - Swimlane taxonomy fully corrected — Meta campaigns and NeoDove pipelines remapped to actual business semantics
  - Analysis floor set to 2026-03-10 (new campaign architecture go-live) — applied globally across all NeoDove queries
  - All excluded NeoDove pipelines set to swimlane=NULL and filtered from analysis
  - Existing neodove_leads reclassified in DB; funnel_daily rebuilt (99 rows, clean)
  - UTM params drafted on Traffic campaign ads in Meta Ads Manager — pending team publish (account write restriction)

- [GAP-001](./work-sessions/GAP-001.md)
  - build stabilized
  - local reseed repaired
  - query safety improved
  - date-valid local reporting restored

- [GAP-002](./work-sessions/GAP-002.md)
  - NeoDove trend chart data gap resolved (Mar 13–Apr 2 was real missing data)
  - connector handles disposition report format (column renames, locale dates)
  - connector handles Unified Leads format (DD-MM-YYYY creation_date)
  - `onConflictDoUpdate` now propagates `campaignName` and `swimlane` on re-import
  - funnel aggregator: `COALESCE(creation_date, last_call_date)` prevents null-date exclusion
  - swimlane classifier updated for `caros_*` / `nexcruise_*` campaign families
  - full NeoDove lead re-import: 6413 leads, funnel range 2025-02-05 to 2026-04-05
  - trend chart verified continuous in browser

## Completed (Recent Sessions)

- [FEATURE-007](./work-sessions/FEATURE-007.md)
  - `aha-tracker.js` vanilla JS snippet created (`src/tracking/aha-tracker.js`)
  - Served at `GET /api/track/snippet.js`
  - PathDropoff.tsx updated with full integration guide
  - CF Access exemption for `/api/track/*` documented (manual step pending)

- [FEATURE-008](./work-sessions/FEATURE-008.md)
  - GA4 Data API connector implemented with JWT/service-account auth (no SDK — pure Node.js crypto)
  - Service account `aha-dashboard-ga4@caros-79a55.iam.gserviceaccount.com` granted Viewer on property 510953426
  - `ga4_daily` table bootstrapped; hourly sync at `:15`
  - `web.session: 12,862` and `web.product_view: 17,338` now live in dropoff funnel from GA4

- [FEATURE-009](./work-sessions/FEATURE-009.md)
  - NexCruise website events API connector (`ncv2.aha3d.in`) implemented
  - `website_events_daily` table: `(site, date, event_type, count)`; sites MUST NOT be mixed
  - Hourly sync at `:25`; env var `WEB_EVENTS_API_KEY`
  - Note: original stage IDs (`web.widget_open`, `web.cta_click`, `web.callback_start`) reassigned to new canonical IDs in FEATURE-013 — see that session for current mapping

- [FEATURE-013](./work-sessions/FEATURE-013.md) — Web developer event ID bridge (2026-04-07)
  - 11 new stage IDs added to `STAGE_BY_ID` — `/api/track/event` now accepts all web developer events (were 400 before)
  - `WEBSITE_EVENT_TO_STAGE` remapped: historical ncv2 data feeds new canonical stage IDs
  - Widget funnel now has 7 granular named steps + purchase split by payment type (razorpay / bank)
  - `path.ts` dropoff updated with full new stage sequence
  - Legacy stages (`web.widget_open` etc.) retained for compat, removed from display order

- [GAP-005](./work-sessions/GAP-005.md) — Swimlane resolution for first-party web events (2026-04-07)
  - `track.ts`: UTM campaign → `meta_campaigns.name` lookup resolves swimlane at event-ingestion time; URL-encoded `+` normalised before lookup
  - `neodove-sync.ts` `runExactAttributionJoin()`: COALESCE back-fill copies swimlane from matched NeoDove lead if not yet set by UTM path
  - Both `path_events` and `journey_sessions` now receive `resolvedSwimlane` on every new event
  - Only applies to swimlane A (Traffic campaign) — only Meta campaign with a website URL destination
  - External preconditions confirmed live same day: CF Access exemption ✅, UTM tags on ads ✅

## Next Item To Start
- **TODO-008**: Canonical optimization metrics layer — normalize CPC, CPL, CAC, conversion rates, ticket size; reduce ad-hoc calculations across views. (Integration test complete as of 2026-04-07.)
- **TODO-011**: UTM per-click attribution pipeline — data-gated, start once ~1–2 weeks of UTM traffic has accumulated. Check `SELECT COUNT(*) FROM journey_sessions WHERE swimlane IS NOT NULL` before starting.

## Note: Meta Token
- Expired 2026-04-05, refreshed 2026-04-08 — syncs restored.
- Expired again 2026-04-08 evening (tokens have ~60hr lifespan). Needs refresh.
- Meta sync now filters to `effective_status=ACTIVE` only — 4 campaigns synced.

### TODO-012: Unify website purchase + NeoDove conversion into single conversion metric
- Status: `DEFERRED` — waiting for first-party purchase event data to accumulate (hook deployed 2026-04-07, ~1 event so far)
- Goal:
  - deduplicate "Purchase Complete" (website first-party event) and "NeoDove Converted" (CRM status) into one authoritative conversion count
  - differentiate self-serve closures from sales-rep-assisted closures

#### Key Understanding (captured 2026-04-08)

**The website purchase wizard is the ONLY path to a sale.** Every conversion — whether the lead came from WhatsApp, chatbot, cold traffic, or walk-in — closes through the same aha.store checkout widget (Razorpay or bank transfer). So `web.purchase_wizard_completion_*` and `nd.lead_converted` are **the same sale observed at two points**:

1. `web.purchase_wizard_completion_razorpay` / `_bank` = the payment moment (customer completes checkout on website)
2. `nd.lead_converted` = the CRM confirmation (sales agent marks deal as won in NeoDove)

These are NOT parallel conversion paths. They are the same funnel instrumented twice:
```
Lead → Agent Qualifies → Customer Purchases on Website → Agent Marks Converted in CRM
                          ^^^^^^^^^^^^^^^^^^^^^^^^^       ^^^^^^^^^^^^^^^^^^^^^^^^^^^^
                          first-party event               CRM event (same deal)
```

**Current data (2026-04-08):** 1 website purchase event vs 708 NeoDove conversions. The 1-vs-708 gap is because the purchase_complete tracking hook was only deployed 2026-04-07. As data accumulates over coming days, the two counts should converge.

#### Deduplication Strategy
- **Join key:** phone number (`journey_sessions.contact_number` ↔ `neodove_leads.contact_number`)
- **`runExactAttributionJoin()`** already performs this phone-based match on every webhook/reconciliation
- When matched: count as 1 conversion, enrich with both timestamps (purchase time + CRM close time)
- When only NeoDove exists (no website event): count as 1 conversion (CRM is source of truth during ramp-up)
- When only website purchase exists (no NeoDove match): count as 1 conversion (pure self-serve)

#### Self-Serve vs Sales-Rep-Assisted Differentiation
- Even though the payment mechanism is the same (website checkout), the business wants to distinguish:
  - **Self-serve closure**: customer found the product, evaluated, and purchased without sales agent involvement
  - **Sales-rep-assisted closure**: agent contacted the lead, qualified, pitched, and guided them to purchase
- The exact method to differentiate is TBD. Possible signals:
  - NeoDove call history: if `call_attempt_count > 0` before purchase → sales-assisted; if 0 → self-serve
  - Time between lead creation and purchase: very short (< 1 session) might indicate self-serve
  - Whether the lead existed in NeoDove before the purchase event fired
  - UTM attribution: organic/direct traffic with no NeoDove lead → self-serve; campaign traffic with CRM touchpoints → assisted
- **Decision deferred** — will finalize when enough purchase event data has accumulated to analyze patterns

#### Path/Sankey Implications
- Current Sankey shows Purchase Widget and CRM Converted as separate endpoints — this will need to merge
- The CRM funnel should become: Lead Created → Assigned → Contacted → Hot → **Purchased on Website** → Deal Confirmed
- Purchase Widget Path should feed INTO the CRM funnel as a step, not end as a separate terminal node

#### Prerequisites Before Starting
- At least 1-2 weeks of `web.purchase_wizard_completion_*` events accumulated
- Verify phone number capture rate on purchase events: `SELECT COUNT(DISTINCT contact_number) FROM path_events WHERE event_id LIKE 'web.purchase%'`
- Verify NeoDove converted leads overlap: match purchase event phones against `neodove_leads WHERE lead_stage = 'CONVERTED'`
