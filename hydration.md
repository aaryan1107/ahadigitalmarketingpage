# aha-marketing-dashboard Hydration

## Read This First
- Read this file first.
- Then read [architecture.md](/Users/openclaw/projects/aha-marketing-dashboard/docs/architecture.md).
- Then read [todo.md](/Users/openclaw/projects/aha-marketing-dashboard/docs/todo.md).
- Then read the latest session journals in reverse order (most recent first):
  - [GAP-005.md](/Users/openclaw/projects/aha-marketing-dashboard/docs/work-sessions/GAP-005.md) ← most recent (swimlane resolution for first-party web events — UTM lookup + exact-join back-fill)
  - [FEATURE-013.md](/Users/openclaw/projects/aha-marketing-dashboard/docs/work-sessions/FEATURE-013.md) (web developer event ID bridge — 11 new stages, first-party tracking unblocked)
  - [FEATURE-012.md](/Users/openclaw/projects/aha-marketing-dashboard/docs/work-sessions/FEATURE-012.md) (TODO-007 Segments 1 & 3: TOFU Quality, Anomalies, CRM Outreach, Sales Efficiency)
  - [FEATURE-011.md](/Users/openclaw/projects/aha-marketing-dashboard/docs/work-sessions/FEATURE-011.md) (TODO-007 Segments 2 & 4: Naming/UTM compliance, UI wiring)
  - [FEATURE-010.md](/Users/openclaw/projects/aha-marketing-dashboard/docs/work-sessions/FEATURE-010.md) (TODO-007 core: GA4 pagePath, attribution stitching, Sanity View)
  - Older sessions in docs/work-sessions/ as needed

## Project Purpose
- This dashboard exists to optimize marketing campaigns, not just report on them.
- The core operator questions are:
  - How are swimlanes performing right now?
  - How are campaign budgets affecting lead flow through the funnel?
  - Which campaigns are effective on CPC, CPL, CAC, conversion rate, and deal value?
  - Exactly where does traffic drop along the full acquisition path?
  - What should be increased, reduced, paused, or investigated?

## Current State
- UI: React + Vite in `src/ui/`
- API: Hono + Node in `src/server/`
- Local DB: `data/dashboard.db`
- Default API port: `3200`
- Default UI port: `5173`
- Repo remote: not configured locally

## Browser Availability
- Google Chrome is available on this machine.
- Remote-debugging workflow has been validated.
- Current browser method:
  - launch Chrome against the local app
  - enable remote debugging on port `9222`
  - use browser-backed verification in addition to code/API checks
- Verified browser endpoint:
  - `http://127.0.0.1:9222/json/version`
- Browser-first rule:
  - every meaningful UI-affecting todo must be verified in the browser before sign-off

## Swimlane Taxonomy (Canonical — as of 2026-04-05)

### Meta Campaigns
| Campaign | Lane | Why |
|---|---|---|
| `Traffic campaign` | A (TOFU) | Cold audience to website |
| `Awareness campaign` | B (MOFU) | Pixel retargeting, impressions only, no CTA |
| `Custom Audience` | C (BOFU) | Pixelled leads + WhatsApp CTA |
| `Whatsapp Leads` | A (TOFU) | Cold audience direct to WhatsApp (bypasses website) |
| `AHA_TOFU_*` | A | AHA_ convention |
| `AHA_MOFU_*` | B | AHA_ convention |
| `AHA_BOFU_*` | C | AHA_ convention |
| `AHA_RESCUE_*` / `AHA_REACTIVATION_*` | D | AHA_ convention |

### NeoDove Pipelines
| Pipeline | Lane | Notes |
|---|---|---|
| `WA API incoming leads` (name = "AHA 3D INNOVATIONS PRIVATE LIMITED") | C (BOFU) | From Custom Audience; real name fetched on first call |
| `WA API incoming leads` (any other name) | A (TOFU) | Cold lead from Whatsapp Leads campaign |
| `nexcruise_*` (any) | B (MOFU) | aha.store website widget leads |
| `caros_*` (any) | B (MOFU) | ahacaros.com website widget leads |
| `ZOHO-campaign` | B (MOFU) | Chatbot leads not captured by other widgets |
| `Incoming Call` | C (BOFU) | Direct prospect calls, high intent |
| **All others** | **EXCLUDED** | swimlane=NULL, filtered from all analysis |

### Analysis Floor
- **Date: 2026-03-10** (first `nexcruise_reqCallbk` lead — new campaign architecture go-live)
- All NeoDove queries enforce `swimlane IS NOT NULL AND date >= 2026-03-10`
- GA4 sync also clamped to floor — `ANALYSIS_FLOOR` in `src/server/lib/analysis-config.ts`
- Meta sync filtered to `effective_status=ACTIVE` only (4 campaigns)
- Constants: `NEODOVE_ANALYSIS_FLOOR` + `ANALYSIS_FLOOR` in `src/server/lib/analysis-config.ts`
- Post-floor active leads (as of 2026-04-08 reimport): A=710, B=113, C=482

## What Is Already Done
- GAP-001: build stabilized, reseed path repaired, date filtering reliable.
- Meta: live hourly sync, budget snapshotting, freshness visibility — fully live.
- NeoDove: webhook-first ingestion + hourly reconciliation — fully live.
- GA4: connector live (FEATURE-008), hourly sync at `:15`, `web.session` + `web.product_view` populated from GA4 aggregates.
  - GA4 also fetches pagePath dimension — `ga4_pages` table populated, visitor-only (ecosystem paths filtered).
  - `ECOSYSTEM_PAGE_PREFIXES` constant in `ga4.ts`: `/super-admin`, `/influencer-admin`, `/merchant`, `/subscriber` excluded from all page queries.
- Website Events API: connector live (FEATURE-009), hourly sync at `:25`, 5 web.* stages now populated.
  - aha.store and ahacaros.com tracked independently; funnels MUST NOT be mixed.
  - See FEATURE-009 for site → NeoDove campaign map.
- Path taxonomy: 28 canonical stages; **21 now have data, 7 are design gaps**.
- Attribution: swimlane-level and campaign proportional allocation implemented. Exact phone-based join engine implemented (0% coverage until tracking snippet deployed).
- `/api/path/dropoff` accepts `?site=` (default `aha.store`, also `ahacaros.com`, `ALL`).
- NeoDove live mode: webhook-first plus scheduled reconciliation.
- Exact attribution join: `runExactAttributionJoin()` runs after every NeoDove webhook + reconciliation — matches `journey_sessions.contact_number = neodove_leads.contact_number`, sets `neodove_lead_id` + `attribution_confidence = 'exact'`.
- Bot filtering on `/api/track/event`: `x-aha-track-key` header required; snippet at `/api/track/snippet.js` bakes the key.
- **FEATURE-011 (2026-04-05) — Segments 2 & 4 of TODO-007:**
  - Sanity View §10 (Naming & UTM Compliance) live: Campaign Naming card (0/4 AHA_ compliant, non-compliant names listed) + UTM Resolution card (0% Meta paid, 0.3% all-source with warning note)
  - Attribution tab: `exactCoverage` per swimlane now rendered (sessions / exact matches / coverage %; 0-sessions helptext when no tracking data)
  - Path tab: GA4 Traffic Sources section (40 rows, 13.4K sessions with source/medium/campaign) and GA4 Top Pages section (100 visitor paths) live above the instrumentation guide
  - `useGA4Sources` + `useGA4Pages` hooks added to `useApi.ts`
  - `website-tracking-integration.md` Events 1 & 2 auth inconsistency fixed — now include `x-aha-track-key` header
  - API response shape note: `analyticsRoutes` returns `rows` (not `sources`/`pages`) and `totalSessions` (not `total`)
- **FEATURE-012 (2026-04-05) — TODO-007 DONE — Segments 1 & 3:**
  - Sanity View §11 (TOFU Quality Audit): per-campaign bounce%, duration, quality sessions, cost/quality session. Traffic campaign: 97.2% bounce ⚠, 4.8s ⚠, ₹26/quality session.
  - Sanity View §12 (Event Taxonomy Anomalies): detects funnel inversions. Live: widget_open (1.5K) >> cta_click (224) — 6.9× anomaly.
  - Sanity View §13 (CRM Outreach Health): 66% of leads never called since floor. Avg 11.4h to first call. Weekly breakdown live.
  - Sanity View §14 (Sales Person Efficiency): per-assignee leads/hot%/conv%/avg-hours-to-first-call. Sanwar: 7.4% hot rate, 10.2h avg.
  - TODO-007 fully complete.
- **FEATURE-013 (2026-04-07) — Web developer event ID bridge:**
  - Root problem: web developer chose descriptive `web.<action>` IDs; none existed in `STAGE_BY_ID`; all tracking events were returning 400.
  - 11 new stage IDs added to `path-taxonomy.ts`, all `available: true`
  - Path sequences updated: widget path now has 7 granular steps + 2 payment-split completions; callback path uses new direct IDs
  - `WEBSITE_EVENT_TO_STAGE` remapped so historical ncv2 data feeds new canonical stage IDs
  - `path.ts` dropoff updated with new counts + displayOrder
  - Old legacy stages (`web.widget_open`, `web.cta_click`, `web.callback_start`, `web.widget_step_1/2`, `web.callback_submit`) marked `available: false` but retained in taxonomy for compat
- **GAP-005 + Integration Test (2026-04-07) — Swimlane resolution + snippet fix:**
  - `track.ts` resolves UTM campaign name → swimlane at event time via `meta_campaigns` lookup
  - `runExactAttributionJoin()` back-fills swimlane from NeoDove phone match
  - **Integration test PASSED**: events → tunnel → server → `path_events.swimlane='A'` → dropoff shows counts
  - **Snippet bug fixed**: `sendBeacon` (can't send headers) replaced with `fetch+keepalive`; Cache-Control changed to `no-cache` on `/api/track/snippet.js`
  - Canonical stage ID for device step is `web.device_selection_clicked` (not `web.device_selection`)
- **Production Data Refresh (2026-04-08):**
  - Full DB scrub + reimport for production readiness
  - New NeoDove CSV imported (1,548 leads, Mar 9 – Apr 8)
  - New Meta token replaced; Meta sync filtered to ACTIVE campaigns only (4 campaigns)
  - GA4 pre-floor data dropped; GA4 sync clamped to `ANALYSIS_FLOOR`
  - 17 paused Meta campaigns removed from DB; `effective_status=ACTIVE` filter added to Meta API calls
  - Path page completely restructured: Sankey flow chart + 6 sectioned funnel tables (upper funnel, purchase widget, callback, engagement qualifiers, WhatsApp, CRM)
  - Fixed: path dropoff double-minus display bug (negative dropoffs now show green +N%)
  - Fixed: website event counts shadowed by sparse first-party data (now uses Math.max of both sources)
  - Fixed: By-Assignee table zero counts for hot/lost (SQL mismatch with pipeline query)
  - Meta `landing_page_view` extracted from actionsJson via `json_each` — no schema change needed
  - `web.product_view` removed from upper funnel (was just total GA4 pageviews, not a real event)
  - Overview: pie charts drill-down to Leads page with auto-applied filters
  - Overview: Traffic Quality card (paid vs organic bounce rate + avg duration)
  - Leads: assignee filter dropdown + URL param reading for drill-down
  - Leads: By Assignee table expanded — added won, revenue, velocity columns + total row; velocity card removed
  - Swimlanes: per-swimlane engagement metrics (bounce rate, avg duration) on selector cards
  - Date range filter: added Today + Custom date picker (From/To with Apply)
  - Website instrumentation guide replaced with "Remaining Data Gaps" (3 items left)
  - TODO-012 captured: purchase + CRM conversion unification (deferred, data-gated)

## Source Systems
- Meta Ads:
  - live connector exists in `src/server/connectors/meta.ts`
  - credentials come from `.env`
  - current live target is campaign/adset data plus hourly sync
- NeoDove:
  - webhook ingestion exists in `src/server/connectors/neodove.ts`
  - CSV import path exists for reconciliation/bootstrap
  - approved live target is webhook-first with hourly reconciliation
  - exact public webhook URL is `https://dashboard.ahaautomotive.in/api/source-ingress/ndv-a9c18f4e2fa5ba3d`
  - required auth header name is `x-aha-neodove-secret`
  - auth secret value lives in `.env` only
- GA4:
  - connector live (`src/server/connectors/ga4.ts`)
  - JWT-based service account auth — no external SDK, uses Node.js `crypto`
  - property `510953426`, service account `aha-dashboard-ga4@caros-79a55.iam.gserviceaccount.com`
  - key file: `data/ga4-service-account.json` (gitignored)
  - hourly sync at `:15`; env vars: `GA4_PROPERTY_ID`, `GA4_CREDENTIALS_PATH`
  - populates `web.session` and `web.product_view` in dropoff funnel
- Website Events API (ncv2.aha3d.in):
  - connector live (`src/server/connectors/website-events.ts`)
  - endpoint: `https://ncv2.aha3d.in/api/util/website-events/`
  - auth: `?key=<WEB_EVENTS_API_KEY>` query param; env var: `WEB_EVENTS_API_KEY`
  - hourly sync at `:25`; data stored in `website_events_daily`
  - fetches `aha.store` and `ahacaros.com` independently — NEVER mix their data
  - **FEATURE-013 mapping update**: `WEBSITE_EVENT_TO_STAGE` now maps ncv2 event types to the web developer's canonical stage IDs:
    - `check_compatibility_click` → `web.check_compatibility_click`
    - `insight_button_click` → `web.insight_button_click`
    - `connect_with_aha_dost_click` → `web.connect_with_aha_dost_click`
  - These now serve as the historical fallback until first-party events accumulate
  - NeoDove-inferred completions (still active for transition):
    - `web.widget_complete`: NeoDove `nexcruise_vehCompatEnquiry` / `caros_vehCompatEnquiry`
    - `web.callback_form_completion`: NeoDove `nexcruise_reqCallbk` (fallback)
- First-party event tracking (`/api/track/event`):
  - **FEATURE-013**: all 11 web developer event IDs now accepted (were returning 400 before)
  - Web developer sends `pathType: 'website_widget'` and `x-aha-track-key` header
  - Full widget funnel now instrumented: `insight_button_click → check_compatibility_click → device_selection → plan → dial → installation → billing → purchase_razorpay / purchase_bank`
  - Callback funnel: `connect_with_aha_dost_click → callback_form_completion`
  - Data lands in `path_events` + `journey_sessions`; will appear in dropoff funnel once live on production

## Live Architecture Decision
- Approved direction: convert the app from offline-cache reporting into a live hourly optimization dashboard for Meta + NeoDove.
- Required product outcomes:
  - latest data matters more than historical completeness
  - hourly refresh is mandatory
  - budget changes must be visible against downstream lead movement
  - NeoDove is the source for ticket size / deal size
  - the dashboard must support optimization decisions, not just observation
  - drop-off analysis must cover the full path, not just website pages
  - Meta-path visibility is required, not only website-path visibility

## Verified Source Connectivity Status
- Meta:
  - live connector exists
  - source access is verified from this machine
  - hourly scheduler and freshness persistence are implemented
  - latest successful live refresh result:
    - campaigns: `21`
    - adsets: `36`
    - campaign insights: `4`
    - adset insights: `4`
  - overview freshness now shows:
    - last attempted sync
    - last successful sync
    - sync status
    - row counts
    - latest Meta data date
- NeoDove:
  - live inbound webhook path is the approved live-access mode for milestone 1
  - no outbound live-fetch client is implemented in this repo
  - hourly reconciliation is now implemented from local exported CSV files
  - default reconciliation source directory is `/Users/openclaw/projects/openclaw-marketing-team/output/meta-ads/account-audit`
  - Cloudflare named tunnel `aha-dashboard` and public hostname `dashboard.ahaautomotive.in` are the chosen ingress path
  - Cloudflare Access now exempts only the exact NeoDove webhook path above; the rest of the host stays protected
  - local route hardening is implemented:
    - exact path is non-obvious
    - unauthorized requests return `401`
    - authorized requests return `200`
    - NeoDove webhook payload aliases are normalized:
      - `event_name`
      - `mobile`
      - `name`
      - `lead_stage_name`
      - epoch-style `time`
      - nested `other_properties`
      - nested `custom_contact_properties`
      - nested `customer_detail_form_response`
    - stage extraction is verified from real NeoDove dispose events
    - real NeoDove webhook payloads observed in this session did not include a structured deal amount field
    - `deal_amount` now falls back to rupee-style parsing from `dispose_remarks` for the agreed team workflow, for example `₹25k` or `Rs 25,000`
  - local API startup now auto-starts the named tunnel when no active connection exists
  - runtime scheduler and freshness persistence are now implemented:
    - webhook processing writes `sync_runs` and `source_freshness`
    - scheduled/manual reconciliation writes `sync_runs` and `source_freshness`
    - default NeoDove cron is `20 * * * *` in IST unless overridden
  - overview freshness now shows:
    - last attempted sync
    - last successful sync
    - sync status
    - row counts
    - latest NeoDove lead date
  - latest verified manual reconciliation result (GAP-002):
    - files processed: `1` (Unified Leads export)
    - leads imported: `6413`
    - funnel rows rebuilt: `764`
    - effective range: `2025-02-05` to `2026-04-05`
  - total leads in DB: `7913` (includes historical pre-pipeline leads)
  - disposable webhook verification used a temporary lead, confirmed freshness updates and remark-based deal fallback, then removed the test row and rebuilt `2026-04-04`
  - connector now handles two NeoDove export formats:
    - **Unified Leads (Contacts export)**: standard per-lead format, `creation_date` in DD-MM-YYYY, use this for full reseeds
    - **Lead Disposition Report**: per-call activity format, renamed columns, `date_disposed` in locale format — connector normalizes via `transformHeader` + `normalizeDateToIso()`
  - `onConflictDoUpdate` now updates `campaignName`, `swimlane`, `sourceType`, `sourceName` on re-import — campaign renames propagate correctly
  - funnel aggregator uses `COALESCE(creation_date, last_call_date)` to date leads missing `creation_date`
  - canonical NeoDove export path: **Contacts → Export → Unified Leads** (CSV, all fields)
- GA4: connector live — see FEATURE-008 and "What Is Already Done" above.
- Website Events API: connector live — see FEATURE-009 and "What Is Already Done" above.
- `TODO-000` through `TODO-006` are complete, plus FEATURE-007, FEATURE-008, and FEATURE-009.

## Docs Contract
- These three docs are the restart contract and must stay in sync:
  - `hydration.md`
  - `docs/architecture.md`
  - `docs/todo.md`
- After every completed todo item:
  - update `docs/todo.md` status and verification
  - update `hydration.md` with current state, what changed, and exact next step
  - delta-update `docs/architecture.md` if implementation clarified or changed the design
- If a work session adds or changes important implementation reasoning, update the active work-session journal too.
- A new session should be able to restart correctly from these docs alone without re-discovery.
- These docs must be strong enough that a different agent can continue the work without hidden context.

## Active Work Session
- Latest: [GAP-004.md](/Users/openclaw/projects/aha-marketing-dashboard/docs/work-sessions/GAP-004.md) — Swimlane taxonomy corrected, analysis floor set, UTM draft pending team publish (commits `4f09d56`, `1b91ffd`)
- Previous: [FEATURE-011.md](/Users/openclaw/projects/aha-marketing-dashboard/docs/work-sessions/FEATURE-011.md) — TODO-007 Segments 2 & 4 done; Segments 3 & 1 pending (commits `1a83cc8`, `420ee1e`)
- Previous: [FEATURE-010.md](/Users/openclaw/projects/aha-marketing-dashboard/docs/work-sessions/FEATURE-010.md) — TODO-007 partial: GA4 pagePath, exact attribution stitching, Sanity View (§1–9 built)
- Previous: [FEATURE-009.md](/Users/openclaw/projects/aha-marketing-dashboard/docs/work-sessions/FEATURE-009.md) — Website Events API connector, per-site funnel separation
- Previous: [FEATURE-008.md](/Users/openclaw/projects/aha-marketing-dashboard/docs/work-sessions/FEATURE-008.md) — GA4 connector, web.session + web.product_view live
- Previous: [FEATURE-007.md](/Users/openclaw/projects/aha-marketing-dashboard/docs/work-sessions/FEATURE-007.md) — ahaTrack.js snippet, CF Access exemption steps
- Previous: [FEATURE-006.md](/Users/openclaw/projects/aha-marketing-dashboard/docs/work-sessions/FEATURE-006.md) — Attribution stitching across Meta, path events, and NeoDove

## Current Objective
- **GAP-004 complete** (2026-04-05): Swimlane taxonomy corrected. Analysis floor 2026-03-10 enforced. UTM draft pending team publish in Meta Ads Manager.
- **TODO-007 is PARTIAL.** FEATURE-011 Segments 2 & 4 are done. Two segment groups remain (start FEATURE-012):
- **Segment 3 — CRM Outreach Health + Sales Person Efficiency (CONFIRMED BUILDABLE):**
  - `neodove_leads.assigned_to`: 99.9% filled (use as `agent_name`)
  - `neodove_leads.call_attempt_count`: 100% filled
  - `neodove_leads.first_call_attempt`: 58.7% filled for 2026-01-01+ leads (only 41% lack it — not 86% as stated in older architecture notes)
  - Build in Sanity View: CRM Outreach Health (% with call attempt by week, avg hours to first call) + Sales Person Efficiency (leads / hot rate / conv rate by assignee)
- **Segment 1 — TOFU Quality Audit + Event Taxonomy Anomalies (data all exists):**
  - TOFU: per-campaign bounce_rate, avg_session_duration, pages_per_session from `ga4_daily`; highlight where bounce > 80% or duration < 10s; cost per quality session
  - Taxonomy Anomalies: detect stages where count > previous stage; known: widget_open (1.4K) >> cta_click (189); product_view (17.9K) > session (13.4K)
- ✅ **CF Access exemption for `/api/track/*`**: LIVE (verified 2026-04-07 — returns 401 not 403).
- ✅ **UTM tags on Meta Traffic campaign ads**: LIVE (~2026-04-06 — GA4 shows named facebook/paid campaigns, zero numeric IDs).
- ✅ **FEATURE-013 done (2026-04-07):** Web developer event IDs bridged — all 11 events now accepted.
- ✅ **GAP-005 DONE + INTEGRATION TESTED (2026-04-07):** Swimlane resolution live. End-to-end verified: events fire → tunnel → server → `path_events.swimlane='A'` → dropoff funnel shows counts. Additional fix: `sendBeacon` replaced with `fetch+keepalive` in snippet (sendBeacon can't send auth headers).
- **Next: start next feature work** — integration test complete. Pipeline is live.

## Next Session: Integration Test Plan (AHA Website → Dashboard)

**Goal:** Confirm the full event pipeline is live — website fires events → dashboard receives them → swimlane is resolved → dropoff funnel shows web.* stage counts.

### Prerequisites (confirm before testing)
- Local dashboard server must be running: `npm run dev` (UI :5173, API :3200)
- Confirm tunnel is up: `https://dashboard.ahaautomotive.in` should resolve to the local server
- Confirm `TRACK_API_KEY` is set in `.env` (snippet at `/api/track/snippet.js` bakes it in)

### Test Sequence

**Step 1 — Verify snippet is served**
- GET `https://dashboard.ahaautomotive.in/api/track/snippet.js` → should return JS with `AHA_TRACK_KEY` and correct `AHA_TRACK_URL`

**Step 2 — Fire a test event from browser**
- Open `https://aha.store` in Chrome (with a Meta Traffic campaign UTM in the URL if possible, e.g. `?utm_source=facebook&utm_medium=paid&utm_campaign=Traffic+campaign`)
- Click the compatibility checker (fires `web.check_compatibility_click`)
- Click the insights button (fires `web.insight_button_click`)
- Proceed through widget steps if possible

**Step 3 — Verify events landed in DB**
```sql
SELECT event_id, session_id, swimlane, page_path, event_ts
FROM path_events
ORDER BY created_at DESC LIMIT 10;
```
- Expected: rows for `web.check_compatibility_click`, `web.insight_button_click`
- `swimlane` should be `'A'` if UTM params were present, `NULL` if not

**Step 4 — Verify journey_sessions swimlane**
```sql
SELECT session_id, swimlane, utm_source, utm_medium, utm_campaign, started_at
FROM journey_sessions
ORDER BY started_at DESC LIMIT 5;
```
- Expected: `swimlane = 'A'` for sessions arriving with Traffic campaign UTM

**Step 5 — Verify dropoff funnel**
- `GET http://localhost:3200/api/path/dropoff?swimlane=A&range=1d`
- `web.check_compatibility_click` and `web.insight_button_click` should have non-null counts

**Step 6 — Phone number → exact attribution (if user reaches billing)**
- If phone is entered: after NeoDove lead is created, `runExactAttributionJoin()` runs on next webhook
- Check: `SELECT session_id, swimlane, attribution_confidence, neodove_lead_id FROM journey_sessions WHERE attribution_confidence = 'exact' ORDER BY last_seen_at DESC LIMIT 5`

### What to flag if something is wrong
- Events arriving but `swimlane = NULL` → UTM params not making it into the request; check snippet `getUTM()` extraction
- No events in `path_events` at all → snippet not loaded on the website, or CF Access exemption reverted
- 401 on event POST → `x-aha-track-key` header mismatch; re-check snippet vs `.env` key
- Events present but `GET /api/path/dropoff?swimlane=A` shows zero → check `path_events.swimlane` column; may need a `pathEventSwimlaneFilter` fix in `path.ts`

## Strategic Context (From Discussion Session 2026-04-05)
- The 14-Day Turnaround Plan (2026-03-13) has been mostly executed: naming, destination isolation, budget rebalance are in place.
- Campaign Architecture section was added to `docs/architecture.md` — covers swimlane design, feed chain, active campaign roster, GA4 evidence, and known gaps.
- **Critical findings from data analysis session:**
  1. TOFU (Swimlane A) is spending ₹15.7K/month for 7,400 sessions with 100% bounce rate and 5-second visits.
  2. 43% of Meta link clicks never become GA4 sessions (22,676 → 12,904).
  3. Widget opens (1,397) are 7.5x CTA clicks (185) — taxonomy gap or widget auto-open.
  4. 86% of NeoDove leads never get a first call attempt — real operational issue, not data gap.
  5. Walk-in leads convert at 20% vs WA at 2.3% — intent quality varies dramatically by source.
  6. Revenue +652% while spend -15% — quality is improving even as volume drops.
  7. Web form leads are thin (~35/month) with lagged conversions (1-2 month close cycle).
  8. UTMs are NOT set on Meta ad destination URLs — person-level tracing is impossible until fixed.
  9. GA4 connector lacks pagePath dimension — cannot do page-level dropoff analysis.
- These findings must all be surfaced in the new **Sanity View** page (`/sanity` route).

## Next Todo To Start
Continue **TODO-007** as **FEATURE-012** — two segment groups remain. Recommended order per Aakash's confirmed sequence:

**Segment 3 first (CRM Outreach Health + Sales Person Efficiency):**
- `assigned_to` = agent name, 99.9% filled
- `call_attempt_count` = 100% filled
- `first_call_attempt` = 58.7% filled for 2026+ leads (41% lack it, not the 86% stated in older docs — that stat was stale)
- Add to Sanity View:
  - §11 CRM Outreach Health: % leads with ≥1 call by week; avg hours to first call; calls/day/agent
  - §12 Sales Person Efficiency: leads/hot%/conv% by assignee (`assigned_to`); time-to-first-contact distribution

**Then Segment 1 (TOFU Quality Audit + Event Taxonomy Anomalies):**
- Add to Sanity View:
  - §13 TOFU Quality Audit: per-campaign bounce_rate + avg_session_duration + pages_per_session from `ga4_daily`; flag campaigns with bounce > 80% or duration < 10s; cost per quality session
  - §14 Event Taxonomy Anomalies: detect negative drop-off; known: widget_open (1.4K) >> cta_click (189); product_view (17.9K) > session (13.4K)

## API Endpoints (FEATURE-010 + FEATURE-011)
- `GET /api/analytics/ga4-sources?range=X` — returns `{ totalSessions, rows: [...] }` (note: key is `rows`, not `sources`)
- `GET /api/analytics/ga4-pages?range=X` — returns `{ totalPageviews, rows: [...] }` (note: key is `rows`, not `pages`)
- `GET /api/analytics/link-click-gap?range=X` — per-campaign Meta clicks vs GA4 sessions, % gap
- `GET /api/attribution/utm?range=X` — exact-matched UTM breakdown + coverage (currently 0 rows)
- `GET /api/attribution/swimlanes` — includes `exactCoverage` per swimlane (now rendered in Attribution tab)
- `GET /api/sanity?range=X` — aggregated 10-section system health endpoint (§10 = Naming & UTM Compliance added in FEATURE-011)

## Runtime Commands
- Start API:
  ```bash
  node dist/server/index.js
  ```
- Start UI:
  ```bash
  npm run dev:ui -- --host 0.0.0.0
  ```
- Public hostname:
  ```bash
  https://dashboard.ahaautomotive.in
  ```
- NeoDove public webhook URL:
  ```bash
  https://dashboard.ahaautomotive.in/api/source-ingress/ndv-a9c18f4e2fa5ba3d
  ```
- Named tunnel:
  ```bash
  cloudflared tunnel run aha-dashboard
  ```
- Build:
  ```bash
  npm run build
  ```
- Local reseed from read-only exports into local DB only:
  ```bash
  npm run seed
  ```
- Launch Chrome with remote debugging against the UI:
  ```bash
  open -na 'Google Chrome' --args --remote-debugging-port=9222 --user-data-dir=/tmp/aha-marketing-dashboard-chrome http://localhost:5173/
  ```
- Verify Chrome remote debugging:
  ```bash
  curl -sS http://127.0.0.1:9222/json/version
  ```

## Build And Verification Rules
- Before starting a todo:
  - confirm the app builds
  - confirm the browser workflow is available
  - confirm the current todo and acceptance criteria in `docs/todo.md`
- During a todo:
  - keep implementation aligned to the acceptance criteria
  - update docs if scope or design changes materially
- Before marking a todo `DONE`:
  - run the relevant build/test commands
  - verify backend behavior with direct endpoint/data checks as needed
  - verify UI behavior in the browser if the todo affects UI, flows, or operator-facing output
  - record verification results in `docs/todo.md` and `hydration.md`
- Never sign off a todo based only on code inspection when browser verification is feasible.

## Environment Notes
- `.env` currently contains:
  - `META_ACCESS_TOKEN`
  - `META_AD_ACCOUNT_ID`
  - `PORT`
- `.env` must now also contain:
  - `NEODOVE_WEBHOOK_AUTH_SECRET`
  - `CLOUDFLARED_TUNNEL_NAME`
  - `CLOUDFLARED_TUNNEL_AUTOSTART`
  - `META_SYNC_CRON` optional override for hourly scheduling
  - `META_SYNC_ENABLED` optional scheduler toggle
  - `NEODOVE_SYNC_CRON` optional override for hourly reconciliation scheduling
  - `NEODOVE_SYNC_ENABLED` optional scheduler toggle
  - `NEODOVE_RECONCILIATION_DIR` optional override for the exported CSV directory
- `.env` must also contain: `GA4_PROPERTY_ID`, `GA4_CREDENTIALS_PATH`, `WEB_EVENTS_API_KEY`
- Do not print secrets into docs.

## Data Safety
- Source exports and live source systems are read-only inputs for this repo unless explicitly approved otherwise.
- Local repair/reseed operations must modify only `data/dashboard.db`.
- Create a local DB backup before destructive rebuilds.

## Known Gaps Before Live Operation
- Meta access token is still a personal user token (temporary) — permanent fix is System User token from Business Manager; blocked by post-security-lockout write restriction; steps documented in GAP-003. **Note: token expired 2026-04-05 05:00 PDT — needs renewal before next Meta sync.**
- **UTMs drafted but unpublished** — UTM string `utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&utm_content={{adset.name}}&utm_term={{ad.name}}` entered on both Traffic campaign ads (GAP-004, 2026-04-05). Saved as "Unpublished edits" in Meta Ads Manager. Blocked by account write restriction (GAP-003). Team member with full write access must open Ads Manager → Traffic campaign → Ads → Review and publish. Only Traffic campaign has a website URL destination — other 3 active campaigns use WhatsApp/impressions, UTMs don't apply.
- ~~**GA4 connector lacks pagePath dimension**~~ — **RESOLVED** (FEATURE-010). `ga4_pages` live, visitor-only.
- **Website completion events NOT deployed** — `web.widget_complete` + `web.callback_submit` with contactNumber + UTM fields; spec at `/Users/openclaw/Downloads/website-tracking-integration.md` (Events 1 & 2); website developer action required
- **Website engagement events NOT deployed** — `web.testimonials_viewed`, `web.testimonial_video_played`, `web.widget_step`; spec at same doc (Events 3, 4, 5); website developer action required
- `/api/track/*` must be exempted from Cloudflare Access so AHA website can POST tracking events without auth wall — still pending. Without this, Events 1–5 in website-tracking-integration.md will be blocked at the CF edge.
- Exact attribution coverage is 0% — join engine is live but `journey_sessions` is empty (tracking snippet not deployed + CF Access exemption pending)
- ~~`exactCoverage` in Attribution tab UI not yet rendered~~ — **RESOLVED** (FEATURE-011). Per-swimlane coverage table now live in Attribution tab.
- ~~GA4 source/page analytics endpoints not yet wired into Path tab UI~~ — **RESOLVED** (FEATURE-011). GA4 Traffic Sources + GA4 Top Pages now live in Path tab.
- 7 funnel stages still have no data:
  - `web.widget_step_1` through `web.widget_step_4` — require website team to fire `web.widget_step` events (spec written)
  - `web.form_start`, `web.form_submit` — require ahaTrack first-party events
  - `web.callback_submit` on ahacaros.com — no `caros_reqCallbk` NeoDove campaign observed
  - `meta.landing_page_view`, `meta.lead_form_open` — require extracting from Meta `actionsJson`
  - `wa.intent_expressed` — requires WhatsApp Business API or manual CRM tagging
- Sanity View: 2 sections from original spec not yet built: **TOFU Quality Audit** and **Event Taxonomy Anomalies** (Segment 1, next to do). CRM Outreach Health + Sales Person Efficiency are Segment 3, also next.
- ~~Naming & UTM Compliance section not yet in Sanity View~~ — **RESOLVED** (FEATURE-011, §10).
- No canonical campaign effectiveness metric layer (TODO-008)
- No optimization recommendation engine (TODO-010)

## Key Data Signals (from 2026-04-05 analysis session — documented in architecture.md)
- TOFU Traffic campaign: 7,400 sessions/month, 100% bounce, 5-sec duration, ₹15.7K/month spend
- Link click → GA4 session gap: 43% (22,676 → 12,904)
- Widget opens (1,397) > CTA clicks (189) — 7.5x anomaly, investigation note in website-tracking-integration.md
- CRM: **~41% of NeoDove leads (2026+) lack `first_call_attempt`** — older "86%" stat was stale. Still a real issue.
- Walk-in 20% conversion vs WA 2.3% — intent quality varies dramatically
- Revenue +652% while spend -15% — quality improving
- Web form leads thin (~35/month), 1-2 month close cycle
- GA4 campaign IDs are numeric Meta IDs — 0% resolved utm_campaign for Meta paid sessions (Sanity §10)
- 0/4 active Meta campaigns have AHA_ naming prefix (Sanity §10)
- Meta token expired 2026-04-05 05:00 PDT — Meta sync is failing; token renewal needed

## FEATURE-006 Verification (TODO-006: Attribution stitching)
- Key finding: NeoDove campaign_name = internal pipeline names (not Meta campaign names); only join key is swimlane
- Attribution confidence levels documented: `exact` (phone match, future), `proportional_spend` (per-campaign), `swimlane` (default)
- `GET /api/attribution/swimlanes` returns 4 swimlane rows with Meta + NeoDove + derived (CPL/CAC/ROAS) — verified
  - Notable: Swimlane A has ₹15.7K Meta spend, 1.6M impressions, 0 NeoDove leads in 30d (TOFU leads flow via other channels)
  - Swimlane B: CPL ₹33, CAC ₹370, ROAS 29.3x; Swimlane C: CPL ₹9, CAC ₹329, ROAS 27.3x
- `GET /api/attribution/lead-sources` returns 6 source buckets for 1703 leads: Meta WhatsApp 90%, Meta Paid Social Web Form 5.3%, Walk-in 4.2%
- `GET /api/attribution/campaigns` returns 21 campaigns with proportional NeoDove allocation per spend share
- Attribution tab renders in browser — all 3 sections verified via page text extraction
- `journey_sessions.contact_number` migration added; track endpoint accepts `contactNumber` for future exact stitching
- Build passes cleanly; committed

## FEATURE-005 Verification (TODO-005: Path event ingestion pipeline)
- `POST /api/track/event` with valid eventId (`web.widget_open`) returns `{ ok: true, sessionId }` — verified
- `POST /api/track/event` with unknown eventId returns HTTP 400 with error message — verified
- Journey session lifecycle verified: first event creates `journey_sessions` row with first_touch_source, landing_page, exit_stage_id; second event on same sessionId updates `last_seen_at` and `exit_stage_id` — verified
- `GET /api/path/dropoff` still returns correct Meta + NeoDove stage counts; web.* stages reflect `path_events` when present via `hasData` flag — verified
- `GET /api/path/pages?range=30d` returns `{ hasData: false, pages: [] }` when no first-party data exists — verified
- `GET /api/path/steps?range=30d` returns `{ hasData: false, steps: [] }` when no first-party data exists — verified
- `GET /api/path/sessions` returns journey session listing with exit stage and conversion status — verified
- Path tab renders in browser: stage drop-off table with 14 data stages + 14 gap stages (greyed, italic), page section with empty-state guidance, step section with empty-state guidance, tracking integration code example — verified via page text extraction
- Test events inserted during verification were cleaned from `path_events` and `journey_sessions` after verification
- Build passes cleanly; committed as `51549c1`
- Infrastructure note: `/api/track/*` must be exempted from Cloudflare Access (same pattern as NeoDove webhook) so the AHA website can POST tracking events without authentication

## FEATURE-004 Verification (TODO-004: Path taxonomy and event instrumentation)
- `src/server/lib/path-taxonomy.ts` defines 28 canonical stages across 5 path types (website_widget, website_callback, whatsapp, instant_form, offline)
- 14 stages available from existing Meta + NeoDove data; 14 are design gaps (web.* and wa.intent_expressed) awaiting TODO-005
- `path_events` and `journey_sessions` tables added to schema.ts and created in local DB via bootstrap.ts with indexes
- `GET /api/path/taxonomy` returns full 28-stage taxonomy with path types, availability flags, source system, and gap reasons
- `GET /api/path/dropoff?range=30d` returns stage drop-off with populated counts for 14 available stages and null placeholders for gap stages
- Sample 30d ALL-swimlane drop-off: impressions 2,941,032 → clicks 29,575 → link_clicks 22,670 → nd.lead_created 1,703 → nd.lead_hot 103 → nd.lead_converted 56
- Build passes cleanly; committed

## GAP-003 Verification (Token staleness + TODO-003)
- Meta personal token expired `2026-04-03 13:00 PDT` due to server-side API call IP mismatch detection (`error_subcode: 463`)
- Temporary fix: fresh personal token generated via Graph API Explorer, updated in `.env`
- Permanent fix (pending BM restriction lift): System User token — steps in GAP-003
- Meta sync after token refresh: 21 campaigns, 36 adsets, 121 insights, 94 funnel rows
- `campaign_budget_snapshots` table added to schema and created in local DB with indexes on `campaign_id` and `snapshotted_at`
- `snapshotCampaignBudgets(syncRunId)` snapshots all campaigns after every successful `refreshMetaData()` call
- `GET /api/budget/history` uses `LAG() OVER (PARTITION BY campaign_id)` to surface only changed or first-seen rows
- First sync populated 21 "First snapshot" rows at `2026-04-05T05:15`
- Budget Change History table renders in Budget page: campaign, swimlane color dot, status, daily budget, delta (green/red), timestamp
- Daily Breakdown table added at bottom of Overview page: date newest-first, spend, impressions, clicks, leads, hot leads, deals
- Build clean, committed `bdcdcc8`

## GAP-002 Verification (Data Correctness Session)
- NeoDove connector now handles disposition report format (renamed columns, locale date)
- NeoDove connector now handles Unified Leads format (DD-MM-YYYY creation_date)
- `onConflictDoUpdate` now propagates campaign name and swimlane on re-import
- Funnel aggregator uses COALESCE(creation_date, last_call_date) — no leads excluded due to null creation_date
- Swimlane classifier: `savingsCalc` → B, `ahaDostEnquiry` → B added
- Latest import: Unified Leads export Apr 5 2026 — 6413 leads, funnel 2025-02-05 to 2026-04-05
- Trend chart verified in browser: continuous data Mar 6 → Apr 5, no gap
- Canonical NeoDove import procedure: Contacts → Export → Unified Leads → import via `POST /api/admin/import/neodove` with `{"filePath": "..."}`

## Verification Baseline
- `npm run build` passes
- Live verification previously succeeded for:
  - `/api/health`
  - `/api/overview?range=30d`
  - `/api/leads/pipeline?range=30d`
  - `/api/leads?range=30d&page=1&pageSize=3&swimlane=C`
- New `TODO-000` verification evidence:
  - local secure webhook route rejects missing secret with `401`
  - local secure webhook route accepts the correct secret with `200`
  - `dashboard.ahaautomotive.in` is now accepted by Vite `allowedHosts`
  - API startup successfully re-created the named Cloudflare tunnel and registered active edge connections automatically
  - Cloudflare Access exact-path exemption is active for the secret NeoDove webhook URL
  - public secure webhook route rejects missing secret with `401`
  - public secure webhook route accepts the correct secret with `200`
  - public NeoDove-style `LEAD_CREATE` and `LEAD_DISPOSE` payloads were verified end to end using the saved URL/header contract, then removed from the local DB after verification
  - richer field extraction now maps live NeoDove payload data such as stage, tag, assignee, follow-up date, remarks, and source classification into `neodove_leads`
  - synthetic deal-amount verification confirmed that `deal_amount` is populated when a NeoDove-style payload includes a deal-like field, then the disposable test row was removed from the local DB
  - Meta token was replaced in `.env`, the API was restarted, and live Meta refresh succeeded for `2026-04-03`
  - successful Meta refresh counts:
    - campaigns: `21`
    - adsets: `36`
    - campaign insights: `4`
    - adset insights: `4`
  - latest `meta_daily_stats.date` is now `2026-04-03`
- New `TODO-001` verification evidence:
  - `sync_runs` and `source_freshness` now exist in the local DB
  - a verified manual Meta refresh created `sync_runs.id = 1` with status `success`
  - `source_freshness` now records the latest successful Meta sync metadata
  - overview API now exposes Meta freshness with sync timestamps, row counts, status, and latest data date
  - scheduler startup was verified in the runtime log with cron `5 * * * *` in `Asia/Kolkata`
- New `TODO-002` verification evidence:
  - verified manual NeoDove reconciliation created a successful `sync_runs` entry with range `2026-01-01` to `2026-03-12`
  - reconciliation processed `4` exported CSV files, imported `8684` leads, and rebuilt `166` funnel rows
  - NeoDove webhook processing now writes freshness and sync audit metadata
  - overview API now exposes NeoDove freshness with sync timestamps, row counts, status, range, and latest lead date
  - disposable webhook verification confirmed remark-based deal fallback (`sold for ₹25k` -> `deal_amount = 25000`) and the temporary lead was removed after testing
  - browser automation verification was attempted against the local Overview page, but Chrome Apple Events JavaScript is disabled and the remote-debug endpoint was unavailable from the sandbox during this session

## Restart Checklist
- Confirm working tree status.
- Read `hydration.md`, `docs/architecture.md`, `docs/todo.md`, and latest session doc.
- Confirm whether API/UI are already running.
- Confirm whether Chrome remote debugging is already running on `9222`.
- Confirm latest completed todo state in `docs/todo.md`.
- Confirm whether the named tunnel is active and whether the exact NeoDove path is exempted from Cloudflare Access.
- Confirm current local DB freshness and whether a reseed is needed.
- Continue from the first `IN_PROGRESS` or `READY` item in `docs/todo.md`.
