# FEATURE-005: Path event and session drop-off data pipeline

**Date:** 2026-04-05
**Scope:** First-party event ingestion API, session management, page/step-level drop-off queries, and UI to visualize full funnel drop-off including web.* stages when data is available.

---

## 1. Goal

Build the data pipeline that allows the dashboard to show exactly where traffic drops at the stage, page, and step level. FEATURE-004 defined the taxonomy and schema; FEATURE-005 puts data into those tables and makes the queries operational.

---

## 2. Acceptance Criteria

- System can answer: which stage loses the most users
- System can answer: which page loses the most users
- System can answer: which form/widget step loses the most users
- System can answer: how drop-off changes by campaign, swimlane, path type, and budget level
- The tracking endpoint is live and callable from the AHA Automotive website

---

## 3. Changes Implemented

### Backend

| File | Change |
|------|--------|
| `src/server/routes/track.ts` | New: `POST /api/track/event` — first-party event ingestion |
| `src/server/routes/path.ts` | Updated `/dropoff` to read `path_events`; added `/pages`, `/steps`, `/sessions` |
| `src/server/index.ts` | Registered `/api/track` routes |

### Frontend

| File | Change |
|------|--------|
| `src/ui/hooks/useApi.ts` | Added `usePathDropoff`, `usePathPages`, `usePathSteps` hooks |
| `src/ui/pages/PathDropoff.tsx` | New: full-funnel drop-off page with stage/page/step sections |
| `src/ui/App.tsx` | Added "Path" tab to navigation |

---

## 4. Tracking Endpoint Design

### `POST /api/track/event`

Accepts first-party path events from the AHA Automotive website (or any instrumented surface).

**Request body:**
```json
{
  "eventId": "web.widget_open",
  "sessionId": "uuid-optional-client-generated",
  "pathType": "website_widget",
  "pagePath": "/nexcruise/savings-calculator",
  "stepId": null,
  "campaignId": "123456789",
  "campaignName": "NexCruise_Widget_Jan",
  "swimlane": "A",
  "utmSource": "facebook",
  "utmMedium": "paid_social",
  "utmCampaign": "nexcruise_jan_tofu",
  "utmContent": "carousel_v2",
  "properties": {}
}
```

**Response:**
```json
{ "ok": true, "sessionId": "uuid" }
```

Behavior:
- Validates `eventId` against the taxonomy (400 if unknown)
- Inserts into `path_events` with ISO timestamp and date
- Upserts `journey_sessions`: creates on first event, updates `lastSeenAt` and `exitStageId` on subsequent events
- Generates a `sessionId` (UUID) if none provided — returns it so the client can persist and reuse

**Infrastructure note:** The `/api/track/*` path must be exempted from Cloudflare Access (like the NeoDove webhook) so the AHA website can POST events. Configure via Cloudflare dashboard → Access → Policies → add bypass for exact path prefix `https://dashboard.ahaautomotive.in/api/track/*`.

---

## 5. New Path API Endpoints

### `GET /api/path/pages?range=30d&swimlane=A`

Returns page-level drop-off — distinct session counts per landing page, sorted by session count descending.

### `GET /api/path/steps?range=30d`

Returns step-level breakdown — distinct session counts per step_id, covering multi-step widget progression.

### `GET /api/path/sessions?range=30d&swimlane=A&limit=50`

Returns recent journey sessions with their exit stages and conversion status (admin/debug use).

### Updated `GET /api/path/dropoff`

Now overlays `path_events` counts for web.* and wa.* stages onto the canonical stage list. When first-party data is ingested, `available` flips from `false` to `true` dynamically in the response.

---

## 6. Verification

- `npm run build` passes
- `POST /api/track/event` with a valid `eventId` returns `{ ok: true, sessionId }`
- `POST /api/track/event` with an unknown `eventId` returns `400`
- `GET /api/path/dropoff?range=30d` returns the same Meta + NeoDove stage counts as before
- `GET /api/path/pages?range=30d` returns empty list (no data yet) without error
- `GET /api/path/steps?range=30d` returns empty list without error
- Path tab renders in browser showing canonical funnel table, page drop-off section, and step drop-off section
