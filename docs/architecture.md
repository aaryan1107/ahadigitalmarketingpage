# aha-marketing-dashboard Architecture

## Mission
- This system is a marketing campaign optimization dashboard.
- It must help an operator analyze swimlanes, budgets, funnel performance, conversion rates, CAC, ticket size, and campaign effectiveness using the latest available Meta + NeoDove data.
- Freshness matters: the target operating mode is hourly-updated live data.

## Product Objectives
1. Show current swimlane performance, budget allocation, funnel progress, conversion percentages, CAC, and campaign effectiveness.
2. Make budget changes observable over time at both campaign and swimlane levels.
3. Use NeoDove deal/ticket-size data to connect spend to outcome quality.
4. Show the exact stage where traffic drops across the full acquisition path, including Meta delivery, website steps, off-site handoffs, and CRM progression.
5. Support a repeated optimization loop: observe, compare, adjust budgets, monitor downstream effect, and decide next action.

## Current State Vs Target State

### Current State
- The app serves a local SQLite-backed dashboard with hourly live data from 4 source connectors.
- Meta, NeoDove, GA4, and Website Events API all have hourly schedulers and freshness tracking.
- The full canonical path taxonomy is defined in `src/server/lib/path-taxonomy.ts` — 39 stages across 5 path types (11 new stages added in FEATURE-013).
- **First-party tracking unblocked (FEATURE-013)**: all 11 web developer event IDs now accepted by `/api/track/event`. Website widget funnel instrumented with 7 granular steps + 2 payment-type completion events. Callback funnel uses direct event IDs.
- Legacy stages (`web.widget_open`, `web.cta_click`, `web.callback_start` etc.) retained in taxonomy with `available: false`; their historical ncv2 data now feeds the new canonical stage IDs via `WEBSITE_EVENT_TO_STAGE` remapping.
- `GET /api/path/dropoff` accepts `?site=` (default `aha.store`) — aha.store and ahacaros.com tracked separately, never mixed.
- Attribution stitching: swimlane-level (`/api/attribution/*`) — FEATURE-006. Exact phone-based join engine implemented — FEATURE-010. 0% exact coverage until real users flow through (tracking live as of GAP-005 preconditions confirmed 2026-04-07).
- `journey_sessions`: `contact_number`, `neodove_lead_id`, `attribution_confidence` fields all present. Default confidence = `swimlane`; upgraded to `exact` after phone match.
- **Swimlane resolution active (GAP-005, 2026-04-07)**: `track.ts` resolves `utm_campaign` → `meta_campaigns.name` lookup at event-ingestion time and writes `swimlane` to both `path_events` and `journey_sessions`. `runExactAttributionJoin()` also COALESCE back-fills swimlane from matched NeoDove lead. Both CF Access exemption and UTM tags on Traffic campaign ads are confirmed live — pipeline is now end-to-end for swimlane A. Integration test pending (first real-user event flow).
- GA4 pagePath dimension now live — `ga4_pages` table populated. Ecosystem paths excluded via `ECOSYSTEM_PAGE_PREFIXES` constant in `src/server/connectors/ga4.ts`.
- Sanity View at `/sanity` — single aggregated health endpoint `GET /api/sanity`. 10 sections live (§1–9 from FEATURE-010, §10 Naming & UTM Compliance from FEATURE-011). Pending: §11 CRM Outreach Health, §12 Sales Person Efficiency (Segment 3), §13 TOFU Quality Audit, §14 Event Taxonomy Anomalies (Segment 1).
- Attribution tab: `exactCoverage` per swimlane now rendered (FEATURE-011 Segment 4). 0% with helptext until tracking snippet is live on production website.
- Path tab: GA4 Traffic Sources (40 source rows, 13.4K sessions) and GA4 Top Pages (100 visitor paths) now rendered (FEATURE-011 Segment 4).

### Target State
- Meta data is refreshed hourly into local raw tables.
- NeoDove data is ingested via live webhooks and reconciled hourly.
- Budget changes are snapshotted historically so budget-effect analysis is possible.
- The full acquisition path is tracked through stage-, page-, and step-level events.
- The system can identify the exact stage where users drop out, whether on-site or off-site.
- Metrics are computed from canonical fact tables, not scattered page-level logic.
- The UI clearly shows both performance and data freshness.

## Source Of Truth Model

### Raw Source Tables
- Meta raw:
  - `meta_campaigns`
  - `meta_adsets`
  - `meta_daily_stats`
- NeoDove raw:
  - `neodove_leads`
  - `webhook_log`
- GA4 aggregate:
  - `ga4_daily` — sessions, pageviews, users by (date, source, medium, campaign); populates `web.session` and `web.product_view`
  - `ga4_pages` — sessions, pageviews by (date, page_path); visitor paths only (ecosystem filtered via `ECOSYSTEM_PAGE_PREFIXES`)
- Website Events API aggregate:
  - `website_events_daily` — (site, date, event_type, count); **site column is mandatory** — aha.store and ahacaros.com rows must never be mixed in funnel queries
  - `WEBSITE_EVENT_TO_STAGE` maps raw ncv2 event types to canonical stage IDs (updated FEATURE-013):
    - `check_compatibility_click` → `web.check_compatibility_click`
    - `insight_button_click` → `web.insight_button_click`
    - `connect_with_aha_dost_click` → `web.connect_with_aha_dost_click`
  - Inferred from NeoDove per site: `web.widget_complete` (vehCompatEnquiry), `web.callback_form_completion` (reqCallbk fallback)
- First-party (active — web developer tracking deployed):
  - `path_events` and `journey_sessions` — events now accepted for all 11 web developer IDs
  - Dropoff funnel: prefers first-party data, falls back to ncv2 historical, then NeoDove-inferred

### Derived Tables
- `funnel_daily` remains the main cross-source daily reporting table.

### New Required Tables
- `sync_runs`
  - one row per sync attempt
  - source, start time, end time, success/failure, error summary, row counts
- `source_freshness`
  - one row per source with latest successful sync metadata
- `campaign_budget_snapshots`
  - campaign id, campaign name, swimlane, effective status, snapshot timestamp, daily budget, lifetime budget
- `path_events`
  - journey/session id, timestamp, path type, page path/url if present, event name, stage id, step id, source/utm fields, campaign identifiers
- `journey_sessions`
  - journey/session id, first touch attribution, last touch attribution, landing page, exit point, path type, session timestamps
- optional later:
  - `campaign_effectiveness_daily`
  - if precomputed performance facts become necessary for speed or auditability

## Freshness Architecture

### Meta
- Pull source
- Hourly scheduled sync
- Pull campaigns, adsets, and insights
- Snapshot campaign budgets on every successful sync
- Rebuild affected reporting tables after sync

### NeoDove
- Push + pull/reconcile source
- Webhooks provide near-real-time lead updates
- Hourly reconciliation import corrects drift or missed webhook events
- Reconciliation reads exported NeoDove CSV files from a configured local directory
- Rebuild affected reporting tables after webhook batches and reconciliation runs
- Both webhook ingestion and reconciliation must update `sync_runs` and `source_freshness`

### NeoDove Live Ingress Contract
- Approved live mode for the first milestone:
  - webhook-first ingestion plus scheduled reconciliation
- Exact public webhook URL:
  - `https://dashboard.ahaautomotive.in/api/source-ingress/ndv-a9c18f4e2fa5ba3d`
- Expected request method:
  - `POST`
- Expected content type:
  - `application/json`
- Required custom auth header:
  - `x-aha-neodove-secret`
- The header secret value must be stored locally in `.env` and must never be written into docs.
- Cloudflare Access stays enabled for the dashboard host generally, but the exact NeoDove webhook path above must be exempted so NeoDove can deliver events without the human login wall.
- The exact path is intentionally non-obvious to reduce accidental discovery, but the app-layer secret header remains mandatory because path secrecy alone is insufficient.
- Local API startup is responsible for ensuring the named Cloudflare tunnel is running so the public hostname is available whenever the local dashboard server starts.
- NeoDove payload normalization requirements:
  - `event_name` aliases must be normalized into canonical event types such as `lead_create` and `lead_dispose`
  - `mobile`, `name`, `agent_name`, `lead_tag_name`, `lead_stage_name`, `lead_status_name`, `follow_up_date`, and `dispose_remarks` must map into the local lead model
  - nested `other_properties`, `custom_contact_properties`, and `customer_detail_form_response` values must be scanned for usable lead fields
  - `deal_amount` must be populated whenever NeoDove sends an explicit deal/ticket amount field
  - if NeoDove does not send a structured deal field but the dispose remark contains a currency-like amount such as `₹25k`, `Rs 25,000`, or `INR 25000`, the app may infer `deal_amount` from that remark for closed/converted leads
  - inferred remark amounts are a local fallback contract for the AHA team workflow, not a first-class NeoDove webhook field, so reconciliation should still overwrite them if a more authoritative source becomes available

### Freshness Contract
- Every source must expose:
  - last successful sync
  - last attempted sync
  - current status
  - affected row counts
  - last error summary
- UI must surface freshness so operators know whether the dashboard is safe to act on.

## Source Access Preconditions
- Meta requires a valid non-expired access token and account access.
- NeoDove requires an explicit live access strategy:
  - direct API pull if available, or
  - webhook-first plus scheduled reconciliation from exported data
- GA4 requires both credentials and an implementation decision.
- The system cannot be considered truly live until these source preconditions are satisfied.
- Current milestone-1 decisions:
  - NeoDove: webhook-first plus scheduled reconciliation from exported CSV data is implemented
  - GA4: connector live (FEATURE-008) — property 510953426, service account aha-dashboard-ga4@caros-79a55, hourly sync, web.session + web.product_view now populated from GA4 aggregates
  - Meta: source access, hourly scheduler, and freshness persistence are implemented

## Campaign Architecture

### Origin
This campaign architecture was formalized in the 14-Day Turnaround Plan (2026-03-13) which shifted the marketing objective from "max lead count" to "max qualified intent per rupee." The plan identified that cold WhatsApp lead ads are a volume magnet but low quality, while website-widget routes produce fewer but stronger-intent leads. The turnaround plan has been mostly executed: naming, destination isolation, and budget rebalance are largely in place as of 2026-04-05.

### Swimlane Design (Target State — Largely Implemented)

**Swimlane A — Discovery (TOFU)**
- Input: Awareness + broad Traffic campaigns
- Audience: cold, broad, category-relevant
- Desired output: quality website sessions (not WhatsApp chats)
- Primary KPI: quality visit rate, widget start rate
- Feed mechanism: Meta pixel fires on aha.store → user enters retargeting audience → feeds Swimlane B

**Swimlane B — Consideration (MOFU)**
- Input: Retargeted Traffic + Custom Audience + proof creatives
- Audience: **pixel-based site engagers** (anyone who visited aha.store via Swimlane A), video viewers, ad engagers
- Desired output: widget completion, callback requests, compatibility checks
- Primary KPI: widget lead rate, cost per widget lead
- NeoDove campaigns: `nexcruise_vehCompatEnquiry`, `nexcruise_reqCallbk`, `caros_vehCompatEnquiry`, `caros_savingsCalc`, `ahaDostEnquiry`, `Aha Home`, `ZOHO-campaign`

**Swimlane C — Conversion (BOFU)**
- Input: Warm retargeting + WA reactivation ads + high-intent website leads
- Audience: prior engagers, partial form users, prior chatters
- Desired output: qualified conversations and conversions
- Primary KPI: cost per qualified lead, conversion-to-sale proxy
- NeoDove campaigns: `WA API incoming leads` (dominant), `Incoming Call`
- Walk-in leads (`WALK_IN_LEAD` source type) also classified here — these include ZOHO form submissions, inbound phone calls, and manually entered leads

**Swimlane D — Rescue / Reactivation**
- Input: WA API old leads + paused prospects + no-contact outcomes
- Audience: stale leads grouped by reason
- Desired output: recovered qualified opportunities
- Primary KPI: reactivation rate, requalified rate
- NeoDove: `MOVE_LEAD` source type

### Active Meta Campaign Roster (as of 2026-04-05)

| Meta Campaign ID | Name | Lane | Objective | Daily Budget (₹) | Status |
|---|---|---|---|---|---|
| 120234929188820378 | Traffic campaign | A | TRAFFIC | 350 | ACTIVE |
| 120238137879620378 | Awareness campaign | A | AWARENESS | 320 | ACTIVE |
| 120234927559500378 | Custom Audience | B | SALES | 230 | ACTIVE |
| 120234925172400378 | Whatsapp Leads | C | LEADS | 350 | ACTIVE |

17 additional campaigns are PAUSED. Total active daily budget: ₹1,250/day (~₹37,500/month).

### TOFU → MOFU → BOFU Feed Chain

```
Swimlane A (₹670/day — 54% of active budget)
  Traffic + Awareness → drive cold users to aha.store
  → Meta pixel fires → user enters retargeting audience pool
        ↓ (pixel-based Custom Audience)
Swimlane B (₹230/day — 18%)
  Custom Audience → show ads to pixeled aha.store visitors
  → website form / widget / callback → NeoDove lead (MOFU campaigns)
        ↓ (NeoDove pipeline progression)
Swimlane C (₹350/day — 28%)
  WhatsApp Leads → drive WA conversations with warm/high-intent pools
  → WA API → NeoDove lead → sales team works lead
```

**Critical dependency**: Swimlane B's retargeting pool is ONLY as good as Swimlane A's pixel data quality. If TOFU traffic bounces in 5 seconds without triggering the pixel deeply, the retargeting audience is low-quality.

### Campaign Naming Convention

The turnaround plan proposed `AHA_[FUNNEL]_[DEST]_[AUD]_[ANGLE]_[DATE]`. Implementation followed the spirit but not the exact format. Current Meta campaign names are descriptive (e.g., "Traffic campaign", "Awareness campaign", "Custom Audience", "Whatsapp Leads"). NeoDove campaign names are functionally descriptive (e.g., `nexcruise_vehCompatEnquiry`, `WA API incoming leads`).

The swimlane classifier in `src/server/lib/swimlane-classifier.ts` maps both Meta campaigns and NeoDove campaigns to swimlanes using name patterns and objective fallback. This is the source of truth for lane assignment — not the campaign name itself.

**TODO**: Confirm with operator whether strict `AHA_[FUNNEL]_...` naming should still be enforced in Meta Ads Manager, or whether the current descriptive naming + classifier is sufficient.

### Data Pollution Controls (From Turnaround Plan — Status)

| Control | Status | Notes |
|---|---|---|
| Destination isolation (web-only vs WA-only ad sets) | Mostly done | Operator confirmed |
| Naming hygiene | Mostly done | Spirit followed, not strict AHA_ format |
| NeoDove source harmonization | Partial | Classifier handles known campaigns; new sources need manual mapping |
| Lead stage discipline (Contacted/Hot/Lost mandatory) | Unknown | Need to verify with sales team |
| Return-lead flagging (first-time vs returning in WA) | Not implemented | No infrastructure for this yet |

### GA4 Engagement Evidence (Critical Finding — 2026-04-05)

GA4 data reveals severe quality problems with TOFU traffic:

| Source | Campaign | Sessions | Bounce | Avg Duration | Pages/Session |
|---|---|---|---|---|---|
| ig\|paid | Traffic (Lane A) | 5,995 | 100% | 5 sec | 1.02 |
| fb\|paid | Traffic (Lane A) | 1,413 | 100% | 7 sec | 1.02 |
| ig\|paid | Awareness (Lane A) | 107 | 90% | 13 sec | 1.00 |
| (direct) | — | 1,790 | 50% | 6.6 min | 2.44 |
| google\|organic | — | 1,513 | 40% | 3.8 min | 1.73 |
| youtube\|referral | — | 479 | 40% | 3.7 min | 1.75 |

**Swimlane A's Traffic campaign drives 7,400 sessions/month with 100% bounce and 5-second visits.** These are single-page instant-exit sessions. ₹15.7K/month for traffic that generates near-zero engagement. The retargeting pool fed to Swimlane B is built from these low-quality sessions.

Compare: organic Google and YouTube referral traffic stays 3-4 minutes with 1.7+ pages/session — these are genuinely engaged visitors.

### Known Campaign-Level Gaps

1. ~~**UTMs not set**~~ — **RESOLVED 2026-04-06**: UTM tags published on Traffic campaign ads. GA4 confirms `facebook/paid` sessions resolving to named campaigns. `track.ts` now resolves `utm_campaign` to swimlane at event-ingestion time (GAP-005).
2. **TOFU → MOFU feed-through is untraceable**: Cannot prove Swimlane A pixel sessions become Swimlane B leads without a UTM-traced journey end-to-end.
3. ~~**GA4 has no pagePath dimension**~~ — **RESOLVED in FEATURE-010**: `ga4_pages` table now populated. Visitor-facing pages only (ecosystem paths filtered). Homepage dominates at ~11.7K sessions/30d.
4. **Widget opens (1,397) vs CTA clicks (185) anomaly**: 7.5x ratio — widget accessible via paths that don't fire `insight_button_click`. Investigation note in `website-tracking-integration.md`. Not yet resolved.
5. **CRM outreach gap (field-verified 2026-04-05)**: `assigned_to` 99.9% filled, `call_attempt_count` 100% filled, `first_call_attempt` 58.7% filled for 2026+ leads — so ~41% of 2026 leads lack a first call attempt (not 86%; older stat was stale/pre-NeoDove-reimport). Still a real operational issue. CRM Outreach Health + Sales Person Efficiency are next to build in Sanity View (Segment 3 of FEATURE-011). Fields to use: `assigned_to` (agent name), `call_attempt_count`, `first_call_attempt`, `creation_date`.
6. **Walk-in lead classification is noisy**: `WALK_IN_LEAD` source type is a catch-all (ZOHO, phone, manual). The 20% conversion rate may be inflated.
7. **Web form leads volume is thin**: ~35 `nexcruise_vehCompatEnquiry` leads/month. 6.6% conversion rate is from lagged closures. Too small for statistical confidence.
8. **Testimonial and widget step interactions not tracked**: Conversion journey is entirely on homepage — 5-step checkout widget runs as in-page JS, no page navigations. Events 3–5 in `website-tracking-integration.md` specify what the website team needs to fire. Dashboard will absorb these once they arrive (no code needed in advance).
9. **GA4 ecosystem traffic was polluting page analytics**: Fixed in FEATURE-010 — `/super-admin`, `/influencer-admin`, `/merchant`, `/subscriber` paths now excluded from all page queries.

## Budget Impact Analysis
- Budget changes must be preserved historically, not inferred from current campaign rows alone.
- The key architecture decision is to snapshot campaign budgets on every Meta sync.
- This enables:
  - before/after budget comparison
  - budget vs lead volume
  - budget vs qualified lead volume
  - budget vs conversion rate
  - budget vs CAC
  - budget vs deal value / revenue

## End-To-End Path Observability

### Requirement
- The operator must be able to see:
  - the exact stage where traffic drops
  - the exact page where traffic drops if the leak occurs on-site
  - the exact step inside a form/widget/journey where traffic drops
  - how those drop-offs vary by campaign, swimlane, source, path type, and budget level

### Architectural Need
- Aggregated traffic counts alone are insufficient.
- The system needs event-level path instrumentation with consistent stage, page, and step taxonomy.

### Path Taxonomy (Implemented — FEATURE-004, extended FEATURE-013)
- Canonical stage IDs and path types are defined in `src/server/lib/path-taxonomy.ts`.
- **39 stages** across 5 path types: `website_widget`, `website_callback`, `whatsapp`, `instant_form`, `offline` (11 new stages added FEATURE-013 for web developer event IDs).
- Stage IDs must never be renamed once assigned — drop-off calculations depend on stable identifiers.
- Legacy stages (`web.widget_open`, `web.cta_click`, `web.callback_start` etc.) retained with `available: false`; historical ncv2 data feeds new canonical IDs via `WEBSITE_EVENT_TO_STAGE`.
- **Remaining design gaps**: `meta.landing_page_view`, `wa.intent_expressed` (no instrumentation path yet).
- Available via `GET /api/path/taxonomy` and `GET /api/path/dropoff`.
- Stage ID convention: `{source}.{event_name}` — e.g., `meta.impression`, `nd.lead_hot`, `web.widget_complete`.

### Path Types
- Website form/widget path
- Website CTA-to-offsite path
- WhatsApp / messaging path
- Instant lead-form path
- Call / callback path
- Offline-assisted path where attribution can be preserved

### Exact Drop-Off Computation
- Stage-level drop-off:
  - compare entrants vs progressions between each adjacent canonical stage
- Page-level drop-off:
  - compare arrivals vs progressions from one page to the next meaningful event
- Step-level drop-off:
  - compare entrants vs completions for each explicit step
- Attribution slicing:
  - campaign
  - swimlane
  - path type
  - placement / device where available
  - source/medium/utm
  - budget period before/after changes

### Meta Path Visibility
- Meta itself must be treated as part of the path, not a separate silo.
- Important upper-funnel path stages available from Meta can include:
  - spend
  - impressions
  - reach
  - clicks
  - link clicks
  - CTR
  - CPC
  - CPM
  - frequency
  - messaging conversation starts where available
  - lead-form metrics where available
  - landing page views where available

## Canonical Metrics

### Swimlane Metrics
- spend
- impressions
- clicks
- CPC
- CPL
- qualified leads
- CAC / cost per sale
- conversion rates between funnel stages
- deal value / revenue where available

### Campaign Metrics
- budget
- spend
- impressions
- clicks
- CTR
- CPC
- leads
- qualified leads
- conversions
- CAC
- budget change delta
- downstream pipeline effect
- stage-level drop-off rate
- page-level drop-off rate where applicable
- step-level drop-off rate where applicable

### Deal Value / Ticket Size
- NeoDove is the source of ticket size / deal amount.
- Campaign and swimlane performance must support both volume efficiency and deal-quality analysis.

## Optimization Workflow
- The dashboard should support this operator loop:
  1. Check freshness
  2. Review swimlane and campaign performance
  3. Review end-to-end path drop-off by stage
  4. Review page-level and step-level leaks where applicable
  5. Detect budget changes and their downstream effect
  6. Identify ineffective or high-opportunity campaigns
  7. Adjust budgets or pause campaigns
  8. Re-evaluate on the next hourly cycle

## API / UI Responsibilities

### API
- Owns ingestion, reconciliation, freshness metadata, and canonical metric aggregation.
- Returns consistent performance and freshness payloads.

### UI
- Owns visualization and optimization workflows.
- Must show:
  - source freshness
  - swimlane and campaign performance
  - budget change impact
  - CAC and conversion analysis
  - exact stage-level drop-off across the full path
  - exact page-level and step-level drop-off where applicable
  - actionable insights / recommendations

## Scheduling
- Hourly scheduler is mandatory for the live architecture.
- Scheduler responsibilities:
  - run Meta sync (`:05`)
  - run GA4 sync (`:15`)
  - run NeoDove reconciliation (`:20`)
  - run Website Events sync (`:25`)
  - snapshot budgets (after every Meta sync)
  - rebuild affected aggregates
  - record sync results and freshness

## Non-Goals For The First Live Milestone
- Full GA4 integration if page/step tracking can be delivered through first-party instrumentation earlier
- Advanced ML-style recommendations
- Deep auth/permissions redesign

## Restart-Safe Documentation Contract
- `hydration.md` = current operational truth and exact next step
- `docs/architecture.md` = target design and source-of-truth rules
- `docs/todo.md` = ordered implementation checklist with status and verification
- After every completed todo item, all three docs must be reviewed and updated together.
- If implementation meaningfully changes the reasoning trail, update the active work-session journal too.
- The documentation set must be sufficient for a new session or a different agent to resume work without hidden context.

## Verification Contract
- Browser-backed verification is part of the architecture workflow, not an optional extra.
- If a todo changes operator-facing behavior, flows, or visualization:
  - verify it in the browser before sign-off
  - then update docs with the observed verification result

## Attribution Architecture

### Attribution Join Keys
- **Only reliable join between Meta and NeoDove: swimlane (A/B/C/D).**
- NeoDove `campaign_name` = internal pipeline names (e.g. "WA API incoming leads", "nexcruise_vehCompatEnquiry") — NOT Meta campaign names.
- No per-click or per-impression IDs are available from Meta (daily aggregates only).

### Attribution Confidence Levels
| Confidence | Description | When |
|---|---|---|
| `exact` | Phone number match: journey_session.contact_number = neodove_leads.contact_number | Future — requires web forms to send phone via track API |
| `proportional_spend` | Per-campaign: NeoDove swimlane totals allocated by campaign spend share | Available now (see `/api/attribution/campaigns`) |
| `swimlane` | Swimlane-level join, same date range | Default (see `/api/attribution/swimlanes`) |

### Attribution APIs
- `GET /api/attribution/swimlanes` — swimlane-level: Meta spend/clicks + NeoDove leads/hot/converted/revenue + CPL/CAC/ROAS
- `GET /api/attribution/lead-sources` — lead source classification breakdown (meta_paid, meta_whatsapp, walk_in, reactivation, etc.)
- `GET /api/attribution/campaigns` — campaign-level with proportionally allocated NeoDove metrics

### Lead Source Classification
- `CUSTOM_INTEGRATION` + swimlane A/B → `meta_paid` (web form from Meta traffic)
- WA API / WHATSAPP_API + swimlane C → `meta_whatsapp`
- `WALK_IN_LEAD` → `walk_in`
- `MOVE_LEAD` → `reactivation`
- Fluent Forms / Zoho / website → `organic_web`
- `NEODOVE_DIAL_PAD` / Incoming Call → `phone_in`

## Work Sessions
- [GAP-001](./work-sessions/GAP-001.md): Stabilize build, date filtering, query safety, and local data rebuild path.
- [ARCH-001](./work-sessions/ARCH-001.md): Define the live hourly optimization architecture for Meta + NeoDove.
- [FEATURE-004](./work-sessions/FEATURE-004.md): End-to-end path taxonomy, path_events/journey_sessions schema, taxonomy API, drop-off API.
- [FEATURE-006](./work-sessions/FEATURE-006.md): Attribution stitching — swimlane join, lead source classification, campaign attribution.
- [FEATURE-007](./work-sessions/FEATURE-007.md): AHA website tracking snippet — `aha-tracker.js`, `/api/track/snippet.js`, CF Access exemption steps.
- [FEATURE-008](./work-sessions/FEATURE-008.md): GA4 Data API connector — service account auth, ga4_daily table, web.session/product_view now live from GA4.
- [FEATURE-009](./work-sessions/FEATURE-009.md): NexCruise Website Events API connector — per-site tracking (aha.store + ahacaros.com), website_events_daily, 5 more web.* stages live, cross-site contamination fix.
- [FEATURE-013](./work-sessions/FEATURE-013.md): Web developer event ID bridge — 11 new stage IDs, WEBSITE_EVENT_TO_STAGE remapped, widget funnel 7 granular steps + payment-type split, path.ts dropoff updated.
- [GAP-005](./work-sessions/GAP-005.md): Swimlane resolution for first-party web events — UTM→meta_campaigns lookup in track.ts, COALESCE swimlane back-fill in runExactAttributionJoin(), both CF Access and UTM preconditions confirmed live.
