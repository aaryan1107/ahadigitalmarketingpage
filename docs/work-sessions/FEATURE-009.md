# FEATURE-009: Website Events API Connector + Per-Site Funnel Separation

**Date:** 2026-04-05
**Scope:** Connect the NexCruise website instrumentation API to populate 5 additional web.* funnel stages, and fix a cross-site data contamination where aha.store click data was being mixed with ahacaros.com NeoDove completions.

---

## 1. Goal

After FEATURE-008 (GA4), `web.session` and `web.product_view` had data. The remaining 12 web.* stages were still gaps. The NexCruise website events API (`ncv2.aha3d.in`) already tracks user interactions on aha.store and ahacaros.com. This session wires that in.

---

## 2. Website Events API

**Endpoint:** `https://ncv2.aha3d.in/api/util/website-events/`
**Auth:** `?key=<WEB_EVENTS_API_KEY>` query parameter
**Env var:** `WEB_EVENTS_API_KEY`
**Pagination:** `count/next/previous/results` DRF-style, page_size up to 5000
**Host filter:** `?host=<value>` — the API matches on suffix (e.g. `aha.store` matches `https://aha.store` and `https://www.aha.store`)

### Discovered Event Types (2026-03-18 to 2026-04-05)

| Event Type | Count | Maps To |
|---|---|---|
| `check_compatibility_click` | 1,396 | `web.widget_open` |
| `insight_button_click` | 185 | `web.cta_click` |
| `connect_with_aha_dost_click` | 101 | `web.callback_start` |

### Hosts Tracked

| Host | Event Count (30d) | Site Key |
|---|---|---|
| `https://aha.store` + `https://www.aha.store` | 1,682 | `aha.store` |
| `https://ahacaros.com` + `https://www.ahacaros.com` | 136 | `ahacaros.com` |
| `http://localhost:5173` | 1 | (dev, ignored) |

---

## 3. Stage Mapping

### From Website Events API (click counts)

| Stage | Source | Data From |
|---|---|---|
| `web.cta_click` | `insight_button_click` on aha.store | website-events API |
| `web.widget_open` | `check_compatibility_click` on aha.store | website-events API |
| `web.callback_start` | `connect_with_aha_dost_click` on aha.store | website-events API |

### Inferred from NeoDove (widget completion)

`web.widget_complete` and `web.callback_submit` can be approximated from NeoDove leads — when a user completes a widget flow or callback form, the NexCruise system creates a lead in a specific named NeoDove campaign.

**Important:** contact number is not available at click/interaction time from this API. Phone-based stitching between click events and NeoDove leads is not possible via the website events data.

### Site → NeoDove Campaign Map

| Site | `web.widget_complete` Campaign | `web.callback_submit` Campaign |
|---|---|---|
| `aha.store` | `nexcruise_vehCompatEnquiry` | `nexcruise_reqCallbk` |
| `ahacaros.com` | `caros_vehCompatEnquiry` | (none yet) |

Additional observed campaign: `caros_savingsCalc` (savings calculator widget on ahacaros.com — not yet mapped to a canonical stage).

---

## 4. Cross-Site Contamination Fix

### The Problem

Before this fix, `web.widget_complete` was combining:
- `nexcruise_vehCompatEnquiry` = 67 leads (aha.store)
- `caros_vehCompatEnquiry` = 14 leads (ahacaros.com)

But `web.widget_open` (1,396) was aha.store only. The funnel chain `widget_open → widget_complete` was using a mixed denominator, silently inflating completion count with conversions from a different site.

### The Fix

`website_events_daily` gained a `site` column. The unique index is now `(site, date, event_type)`. The connector fetches each site independently and stores rows tagged by site key.

The NeoDove widget-completion infer is also site-scoped using the `SITE_CAMPAIGN_MAP` in `path.ts`. When computing `web.widget_complete` for aha.store, only `nexcruise_vehCompatEnquiry` leads are counted. When computing for ahacaros.com, only `caros_vehCompatEnquiry`.

`/api/path/dropoff` now accepts `?site=<value>`:
- `site=aha.store` (default) — aha.store funnel only
- `site=ahacaros.com` — ahacaros.com funnel only
- `site=ALL` — sums both for a cross-site aggregate

---

## 5. What Was Implemented

### `src/server/connectors/website-events.ts`
- `TRACKED_SITES` map: `aha.store` and `ahacaros.com` each with their hostFilter
- `WEBSITE_EVENT_TO_STAGE` canonical mapping (event_type → stage ID)
- `fetchAllEventsForHost(hostFilter, since, until)` — paginated per host
- `refreshWebsiteEvents(since, until)` — fetches both sites, aggregates by `(site, date, event_type)`, upserts
- `queryWebsiteEventCount(site, eventType, since, until)` — site-scoped count query
- `getWebEventsLatestDate(site?)` — freshness check

### `src/server/lib/website-events-sync.ts`
- `runWebEventsSyncSync(trigger, since?, until?)` — records to `sync_runs`, updates `source_freshness`
- `startWebEventsSyncScheduler()` — hourly at `:25` past each hour; fires on startup; skips if `WEB_EVENTS_API_KEY` not set

### `src/server/db/bootstrap.ts`
```sql
CREATE TABLE IF NOT EXISTS website_events_daily (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  date TEXT NOT NULL,
  event_type TEXT NOT NULL,
  count INTEGER DEFAULT 0,
  fetched_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS website_events_daily_unique
  ON website_events_daily(site, date, event_type);
CREATE INDEX IF NOT EXISTS website_events_daily_date_idx
  ON website_events_daily(site, date DESC);
```

### `src/server/routes/path.ts`
- Added `?site=` param (default `aha.store`)
- `SITE_CAMPAIGN_MAP` drives both click count queries and NeoDove completion infer per site
- `site` field included in response JSON

### `src/server/lib/path-taxonomy.ts`
Updated availability flags and descriptions for 5 stages:

| Stage | Before | After |
|---|---|---|
| `web.cta_click` | gap | `available: true` — `insight_button_click` from website-events |
| `web.widget_open` | gap | `available: true` — `check_compatibility_click` from website-events |
| `web.widget_complete` | gap | `available: true` — inferred from `nexcruise_vehCompatEnquiry` NeoDove leads |
| `web.callback_start` | gap | `available: true` — `connect_with_aha_dost_click` from website-events |
| `web.callback_submit` | gap | `available: true` — inferred from `nexcruise_reqCallbk` NeoDove leads |

---

## 6. Verification

- `runWebEventsSyncSync('manual', '2026-03-18', '2026-04-05')`:
  - Total events ingested: `1818` (1682 aha.store + 136 ahacaros.com)
  - Rows upserted: `80`
- `/api/path/dropoff?range=30d&site=aha.store` (30d):
  - `web.cta_click`: 185 ✓
  - `web.widget_open`: 1,396 ✓
  - `web.widget_complete`: 66 ✓ (nexcruise only)
  - `web.callback_start`: 101 ✓
  - `web.callback_submit`: 6 ✓ (nexcruise_reqCallbk)
- `/api/path/dropoff?range=30d&site=ahacaros.com`:
  - `web.cta_click`: 33 ✓
  - `web.widget_open`: 98 ✓
  - `web.widget_complete`: 14 ✓ (caros only)
  - `web.callback_start`: 5 ✓
  - `web.callback_submit`: null (no caros_reqCallbk campaign)
- Overall: 21 stages with data, 7 gaps — up from 16/12 after GA4
- Build passes cleanly; committed in two commits: `e6a645c` (initial connector) and `4797187` (per-site fix)

---

## 7. Remaining Web.* Gaps

| Stage | Gap |
|---|---|
| `web.widget_step_1` / `step_2` | Requires first-party step events (ahaTrack snippet — FEATURE-007) |
| `web.form_start` / `form_submit` | Requires first-party form events (ahaTrack snippet) |
| `web.callback_submit` on ahacaros.com | No `caros_reqCallbk` NeoDove campaign observed |
| `meta.landing_page_view` | Requires extracting `landing_page_view` from Meta `actionsJson` |
| `meta.lead_form_open` | Requires extracting `leadgen` action from Meta `actionsJson` |
| `wa.intent_expressed` | Requires WhatsApp Business API or manual CRM tagging |

The `caros_savingsCalc` campaign (4 leads) has no canonical stage mapping yet — it's a separate calculator widget on ahacaros.com.
