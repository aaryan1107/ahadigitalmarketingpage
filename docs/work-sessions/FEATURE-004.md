# FEATURE-004: End-to-end path taxonomy and event instrumentation

**Date:** 2026-04-05
**Scope:** Define canonical acquisition path, create path_events and journey_sessions schema, add taxonomy API and stage-level drop-off API

---

## 1. Goal

Define the full acquisition path so the dashboard can show where traffic drops at the stage, page, and step level. The acceptance criteria are:
- Every meaningful acquisition step has a named, stable event/stage ID
- Stage-level drop-off can be computed consistently from available data today
- Schema is ready to receive page-level and step-level events when first-party tracking lands (TODO-005)

---

## 2. Path Types (Acquisition Journeys)

AHA Automotive runs Meta ads that flow into four distinct path types, determined by the ad objective and creative format:

| ID | Name | Description |
|----|------|-------------|
| `website_widget` | Website Widget | Meta click → landing page → widget interaction → form submit → NeoDove lead |
| `website_callback` | Website Callback | Meta click → landing page → callback request form → NeoDove lead |
| `whatsapp` | WhatsApp / Messaging | Meta messaging ad → WhatsApp conversation → NeoDove lead |
| `instant_form` | Instant Lead Form | Meta click → Meta native lead form → NeoDove lead (webhook) |
| `offline` | Offline / Walk-in | Walk-in or offline referral → NeoDove lead (no digital attribution) |

Swimlane-to-path-type affinity (not strict):
- Swimlane A (TOFU/Discovery): mostly `website_widget`, `website_callback`
- Swimlane B (MOFU/Consideration): mostly `website_widget`, `website_callback`, `instant_form`
- Swimlane C (BOFU/Conversion): mostly `whatsapp`, `instant_form`
- Swimlane D (Rescue): mostly `offline`, `whatsapp`

---

## 3. Canonical Stage Taxonomy

Stages are ordered by funnel depth. Each has a stable `stageId`, a human label, source system, and availability status (whether data exists today).

### Meta Delivery Stages (source: `meta_daily_stats`)

| stageId | Label | Column / Action | Available |
|---------|-------|-----------------|-----------|
| `meta.impression` | Impression Served | `impressions` | Yes |
| `meta.reach` | Unique Reach | `reach` | Yes |
| `meta.click` | Ad Click (all) | `clicks` | Yes |
| `meta.link_click` | Link Click | `link_clicks` | Yes |
| `meta.messaging_start` | Messaging Conv. Started | `messaging_conversations` | Yes |
| `meta.lead_form_open` | Lead Form Opened | actionsJson `leadgen` | Partial |
| `meta.lead_form_submit` | Lead Form Submitted | actionsJson `lead` | Yes |
| `meta.landing_page_view` | Landing Page View | actionsJson `landing_page_view` | Partial |

### Website Path Stages (source: first-party / GA4 — design gap today)

| stageId | Label | Source | Available |
|---------|-------|--------|-----------|
| `web.session` | Website Session | GA4 / first-party | No (TODO-005) |
| `web.product_view` | Product Page View | GA4 / first-party | No (TODO-005) |
| `web.cta_click` | CTA Clicked | GA4 / first-party | No (TODO-005) |
| `web.widget_open` | Widget Opened | GA4 / first-party | No (TODO-005) |
| `web.widget_step_1` | Widget Step 1 Reached | GA4 / first-party | No (TODO-005) |
| `web.widget_step_2` | Widget Step 2 Reached | GA4 / first-party | No (TODO-005) |
| `web.widget_complete` | Widget Completed | GA4 / first-party | No (TODO-005) |
| `web.callback_start` | Callback Form Started | GA4 / first-party | No (TODO-005) |
| `web.callback_submit` | Callback Form Submitted | GA4 / first-party | No (TODO-005) |
| `web.form_start` | Enquiry Form Started | GA4 / first-party | No (TODO-005) |
| `web.form_submit` | Enquiry Form Submitted | GA4 / first-party | No (TODO-005) |

### WhatsApp Stages (source: Meta messaging actions)

| stageId | Label | Source | Available |
|---------|-------|--------|-----------|
| `wa.conv_started` | WhatsApp Conv. Started | `meta_daily_stats.messaging_conversations` | Yes (daily aggregate) |
| `wa.intent_expressed` | Intent Expressed in Chat | first-party | No (TODO-005) |

### NeoDove CRM Stages (source: `neodove_leads`)

| stageId | Label | Column / Condition | Available |
|---------|-------|-------------------|-----------|
| `nd.lead_created` | NeoDove Lead Created | `COUNT(*)` | Yes |
| `nd.lead_assigned` | Lead Assigned to Agent | `assigned_to IS NOT NULL` | Yes |
| `nd.first_call_attempted` | First Call Attempted | `first_call_attempt IS NOT NULL` | Yes |
| `nd.lead_in_progress` | Lead In Progress | `lead_status IN ('In-Progress')` | Yes |
| `nd.lead_hot` | Lead Qualified / Hot | `lead_tag = 'hot-lead' OR lead_stage = 'Hot lead'` | Yes |
| `nd.lead_converted` | Lead Converted (Deal) | `lead_stage = 'CONVERTED' OR lead_status = 'Converted'` | Yes |
| `nd.lead_lost` | Lead Lost | `lead_status = 'Lost' OR lead_stage = 'LOST'` | Yes |

---

## 4. Stage-Level Drop-Off Computation (Today's Capability)

With current data (no first-party website tracking), we can compute:

**Upper Funnel (Meta → Lead Handoff):**
- Impression → Link Click: `link_clicks / impressions`
- Link Click → Messaging Start (WhatsApp path): `messaging_conversations / link_clicks`
- Link Click → Lead Form Submit (Instant Form path): `leads / link_clicks`
- Impression → NeoDove Lead Created (all paths): bridged by `funnel_daily`

**Design Gap:** Website stages (web.*) between Meta click and NeoDove lead creation are not observable today. The drop from `meta.link_click` to `nd.lead_created` is a black box until first-party tracking is in place. This gap is the primary motivation for TODO-005.

**Lower Funnel (NeoDove CRM):**
- Lead Created → First Call Attempted: `first_call_attempt IS NOT NULL / COUNT(*)`
- First Call Attempted → In Progress: `In-Progress / first_call_attempted`
- In Progress → Hot: `hot / in_progress`
- Hot → Converted: `converted / hot`

All lower-funnel stages are computable per day, per swimlane, per campaign.

---

## 5. Schema Additions

### `path_events` table

One row per tracked path event. Supports both aggregated (e.g., daily Meta counts) and individual session events (first-party). Source field distinguishes origin.

Fields:
- `id` — autoincrement primary key
- `event_id` — stable canonical stage ID (e.g., `meta.impression`)
- `path_type` — path type (e.g., `website_widget`)
- `session_id` — optional journey session identifier
- `campaign_id` — Meta campaign ID if attributable
- `campaign_name` — denormalized for queries
- `swimlane` — A/B/C/D
- `source` — data source: `meta`, `neodove`, `ga4`, `first_party`
- `event_date` — YYYY-MM-DD
- `event_ts` — ISO timestamp if available
- `page_path` — page URL path if web event
- `step_id` — step identifier within a multi-step widget/form
- `properties_json` — arbitrary event properties
- `created_at` — row insertion time

### `journey_sessions` table

One row per user acquisition journey. Used for session-level attribution stitching (TODO-006).

Fields:
- `id` — autoincrement primary key
- `session_id` — unique journey identifier (client-generated or server-assigned)
- `path_type` — dominant path type for this journey
- `first_touch_source` — UTM source / Meta campaign
- `last_touch_source` — UTM source at conversion
- `landing_page` — first landing page
- `exit_stage_id` — last canonical stage reached
- `campaign_id` — Meta campaign ID
- `swimlane` — A/B/C/D
- `utm_source`, `utm_medium`, `utm_campaign`, `utm_content` — UTM parameters
- `started_at` — journey start timestamp
- `last_seen_at` — last event timestamp
- `converted` — 0/1 whether journey reached conversion
- `neodove_lead_id` — if joined to a NeoDove lead (TODO-006)
- `created_at`

---

## 6. API Additions

### `GET /api/path/taxonomy`

Returns the full canonical stage and path-type taxonomy. Used by the UI to drive drop-off visualization without hardcoding stage names.

Response shape:
```json
{
  "pathTypes": [...],
  "stages": [...],
  "stagesBySource": { "meta": [...], "neodove": [...], "web": [...] },
  "availableStages": [...],
  "gapStages": [...]
}
```

### `GET /api/path/dropoff?range=30d&swimlane=A`

Returns stage-level drop-off computed from available data for the given range and optional swimlane filter.

Response shape:
```json
{
  "range": { "since": "...", "until": "..." },
  "swimlane": "A",
  "stages": [
    {
      "stageId": "meta.impression",
      "label": "Impression Served",
      "count": 120000,
      "dropoffFromPrev": null,
      "dropoffPct": null,
      "available": true
    },
    ...
  ],
  "designGaps": [...]
}
```

---

## 7. Files Changed

| File | Change |
|------|--------|
| `src/server/lib/path-taxonomy.ts` | New: canonical taxonomy module |
| `src/server/db/schema.ts` | Added `pathEvents` and `journeySessions` tables |
| `src/server/db/bootstrap.ts` | Added CREATE TABLE IF NOT EXISTS for both tables |
| `src/server/routes/path.ts` | New: `/api/path/taxonomy` and `/api/path/dropoff` |
| `src/server/index.ts` | Registered path routes |
| `docs/work-sessions/FEATURE-004.md` | This session journal |
| `docs/todo.md` | Marked TODO-004 DONE |
| `hydration.md` | Updated restart contract |
| `docs/architecture.md` | Delta-updated path taxonomy section |

---

## 8. Verification

- `npm run build` passes cleanly
- `GET /api/path/taxonomy` returns full stage list including availability flags
- `GET /api/path/dropoff` returns populated upper-funnel and lower-funnel drop-off rows
- Design gap rows (web.* stages) appear in response with `available: false` and `count: null`
- Browser check: verify API responses via network tab on port 3200
