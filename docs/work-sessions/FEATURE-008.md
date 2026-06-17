# FEATURE-008: GA4 Data API Connector

**Date:** 2026-04-05
**Scope:** Connect the dashboard to the GA4 property running on aha.store to populate `web.session` and `web.product_view` funnel stages from real GA4 data.

---

## 1. Goal

All `web.*` funnel stages (14 stages) were design gaps — no first-party tracking or GA4 connector existed. GA4 is already running on aha.store via Google Tag `GT-TBVW4KWC` / Measurement ID `G-WETKPNQLTB`. This session wires in the GA4 Data API so aggregate session and pageview counts appear in the drop-off funnel without requiring website code changes.

---

## 2. GA4 Property Details

| Field | Value |
|---|---|
| Property ID | `510953426` |
| Account | `313015228` ("Default Account for Firebase") |
| GA Account email | `nexcruise.aha@gmail.com` |
| Measurement ID | `G-WETKPNQLTB` |
| Google Tag | `GT-TBVW4KWC` |
| GCP Project | `caros-79a55` (CarOS) |
| Service account | `aha-dashboard-ga4@caros-79a55.iam.gserviceaccount.com` |
| GA4 role | Viewer on property `510953426` |
| Key file | `data/ga4-service-account.json` (gitignored, in local data dir) |

---

## 3. What Was Implemented

### `src/server/connectors/ga4.ts`

- JWT-based service account auth using Node.js built-in `crypto` (no external SDK dependency)
- Queries GA4 Data API v1beta `runReport` for sessions, pageviews, users, bounce rate, avg session duration grouped by (date, sessionSource, sessionMedium, sessionCampaignName)
- Upserts into `ga4_daily` with conflict resolution on (date, source, medium, campaign)
- Exposes `queryGA4Sessions(since, until)` and `queryGA4Pageviews(since, until)` for the dropoff route

### `src/server/lib/ga4-sync.ts`

- `runGA4Sync(trigger, since?, until?)` — fetches 30d by default, records to `sync_runs`, updates `source_freshness`
- `startGA4SyncScheduler()` — hourly cron at `:15` past each hour; skips silently if env vars not set; fires once on startup

### `src/server/db/bootstrap.ts`

Added `ga4_daily` table creation:
```sql
CREATE TABLE IF NOT EXISTS ga4_daily (
  id, date, sessions, pageviews, users, new_users, bounce_rate,
  avg_session_duration, widget_starts, widget_completions,
  compatibility_checks, source, medium, campaign, fetched_at
)
```
Unique index on `(date, source, medium, campaign)`.

### `src/server/routes/path.ts`

Updated dropoff route: for `web.session` and `web.product_view`, falls back to GA4 aggregate counts when `path_events` has no first-party data:
```typescript
'web.session': pathEventCounts['web.session'] ?? ga4Sessions,
'web.product_view': pathEventCounts['web.product_view'] ?? ga4Pageviews,
```

### `src/server/index.ts`

Registered `startGA4SyncScheduler()` alongside Meta and NeoDove schedulers.

### `.env`

```
GA4_PROPERTY_ID=510953426
GA4_CREDENTIALS_PATH=./data/ga4-service-account.json
```

---

## 4. Verification

- Service account `aha-dashboard-ga4@caros-79a55.iam.gserviceaccount.com` created in GCP project `caros-79a55` with JSON key at `data/ga4-service-account.json` — verified
- Service account added as Viewer to GA4 property `510953426` (aha.store) — verified in GA4 → Admin → Property access management (3 rows)
- `runGA4Sync('manual', '2026-03-06', '2026-04-05')` returned `447 rows upserted` — verified
- `GET /api/path/dropoff?range=30d` now returns:
  - `web.session: 12,862` (hasData=true) ← from GA4 sessions
  - `web.product_view: 17,338` (hasData=true) ← from GA4 pageviews
- Path tab in browser shows "16 stages with data · 12 gaps" with green dots for Website Session (12.9K) and Product Page View (17.3K) — verified
- Drop-off insight: Link Click 22.7K → Website Session 12.9K = **-43.28% drop** (Meta counts link-clicks including bounced sessions that GA4 never records as sessions)
- GA4 hourly scheduler started on server startup — confirmed in server logs
- `npm run build` passes cleanly — verified

---

## 5. Remaining Gaps (web.* stages)

The following web.* stages still require `ahaTrack` first-party instrumentation on the AHA website (not addressable via GA4 aggregate data):

| Stage | Gap Reason |
|---|---|
| `web.cta_click` | Requires event tracking on specific CTA buttons |
| `web.widget_open` | Requires event on widget reveal |
| `web.widget_step_1/2` | Requires step-level events inside multi-step widgets |
| `web.widget_complete` | Requires widget completion event |
| `web.callback_start/submit` | Requires form tracking events |
| `web.form_start/submit` | Requires form tracking events |

These are filled by the `ahaTrack` snippet (FEATURE-007) once embedded on the website. CF Access exemption for `/api/track/*` is still a manual step required before the snippet can send events.

---

## 6. Meta Token Expiry (Side Note)

The Meta access token expired again (observed in Overview freshness card). This is a separate operational issue — the personal token is temporary. Permanent fix requires Meta Business Manager System User token (GAP-003).
