# FEATURE-007: AHA Website Instrumentation — Tracking Snippet

**Date:** 2026-04-05
**Scope:** Create and serve the production tracking snippet for the AHA Automotive website, enable `/api/track/*` Cloudflare Access exemption, and update the PathDropoff instrumentation guide with the actual integration contract.

---

## 1. Goal

The `path_events` and `journey_sessions` infrastructure built in TODO-005 has no data yet — all web.* funnel stages are still design gaps. This session delivers the artifact that closes that gap: a production-ready JS tracking snippet that the AHA Automotive website can embed to start sending events to the dashboard.

---

## 2. What Was Implemented

### `src/tracking/aha-tracker.js`

Vanilla JS tracking snippet. No dependencies. One `<script>` tag on the AHA website is all that is needed.

**Auto behavior (fires on script load):**
- Creates or rehydrates a `aha_session_id` in `localStorage`
- Reads UTM params from the current URL
- Auto-fires `web.session` to start a journey session

**Public API (`window.ahaTrack(eventId, extraProps?)`):**
- Accepts any canonical `eventId` from `path-taxonomy.ts`
- Merges sessionId, pagePath, and UTMs automatically
- `extraProps` can override or extend any field (e.g. `pathType`, `contactNumber`, `stepId`)
- Fire-and-forget with `keepalive: true` — never blocks or throws on the host page

**Configuration (`window.ahaTracker.init(config)`):**
- Call before any events fire (e.g. at the top of a page-specific script)
- Supports: `pathType`, `campaignId`, `swimlane`, `debug`

### `src/server/routes/track.ts` — `GET /snippet.js`

Serves `src/tracking/aha-tracker.js` at `GET /api/track/snippet.js` with `Content-Type: application/javascript; charset=utf-8` and 1-hour cache.

AHA website embed:
```html
<script src="https://dashboard.ahaautomotive.in/api/track/snippet.js"></script>
```

### `src/ui/pages/PathDropoff.tsx`

Replaced the ad-hoc one-liner code example with a full integration guide:
- Step 1: embed the script tag
- Step 2: configure for the page type
- Step 3: fire events at each funnel touchpoint
- Phone capture for exact stitching

---

## 3. Cloudflare Access Exemption — Manual Step Required

Current CF Access policy exempts only the exact NeoDove webhook path. The tracking endpoints must also be exempted so the AHA website (cross-origin) can load the snippet and POST events without authentication.

**Paths to exempt in Cloudflare Access (Zero Trust → Access → Applications → aha-dashboard):**

| Path | Method | Purpose |
|---|---|---|
| `/api/track/snippet.js` | GET | Script load by the website |
| `/api/track/event` | POST | Event ingestion from the website |

Or more broadly: `/api/track/*` (covers both)

**Steps (same pattern as NeoDove webhook exemption):**
1. Cloudflare Zero Trust → Access → Applications
2. Edit the `aha-dashboard` application
3. Add a bypass policy for paths matching `/api/track/*`
4. Verify: `curl -I https://dashboard.ahaautomotive.in/api/track/snippet.js` should return `200` without redirect to Cloudflare Access login

**Until this is done:** events from the AHA website will fail with a 302 redirect to the CF Access login page. The dashboard server itself is fine; it is the CF layer that will block unauthenticated requests.

---

## 4. Event Firing Map — AHA Website Integration

### Page-level events (fire once on page load after `init()`)

| Page | `ahaTrack()` call | Notes |
|---|---|---|
| Any page | auto-fires `web.session` | Script load handles this |
| Vehicle detail / product page | `ahaTrack('web.product_view')` | Fire on DOMContentLoaded |
| Any page with a CTA button | `ahaTrack('web.cta_click')` | Fire on button click |

### Widget flow (savings calc, compatibility checker, etc.)

| Step | `ahaTrack()` call |
|---|---|
| Widget opened/revealed | `ahaTrack('web.widget_open')` |
| Step 1 complete | `ahaTrack('web.widget_step_1', { stepId: 'step_1' })` |
| Step 2 complete | `ahaTrack('web.widget_step_2', { stepId: 'step_2' })` |
| Widget fully complete | `ahaTrack('web.widget_complete')` |

### Callback / enquiry form flow

| Step | `ahaTrack()` call |
|---|---|
| Form first focused | `ahaTrack('web.callback_start')` or `ahaTrack('web.form_start')` |
| Form submitted (with phone) | `ahaTrack('web.callback_submit', { contactNumber: phone })` or `ahaTrack('web.form_submit', { contactNumber: phone })` |

### Phone capture for exact stitching

When any form captures a phone number, include it:
```js
ahaTrack('web.form_submit', {
  contactNumber: phoneInput.value.replace(/\D/g, ''), // digits only
  pathType: 'website_callback'
});
```
This populates `journey_sessions.contact_number` and enables future `exact` confidence attribution matching NeoDove leads by phone.

---

## 5. All Outstanding Gaps (full picture)

### Operational gap (manual step this session)
- **CF Access exemption for `/api/track/*`** — blocks web tracking until done

### Code gaps (backlog)
- **`meta.landing_page_view`**: extracting `landing_page_view` action from Meta `actionsJson` in `meta_adset_insights` — not yet parsed
- **`meta.lead_form_open`**: extracting `leadgen` action from `actionsJson` — not yet parsed
- **`wa.intent_expressed`**: requires WhatsApp Business API webhook or manual CRM tagging — likely deferred

### Todo backlog
- **TODO-007**: Canonical optimization metrics layer (READY)
- **TODO-008**: Budget-effect, effectiveness, and path-drop UI views (READY)
- **TODO-009**: Optimization insights workflow (READY)

### Deferred / BLOCKED
- **Meta System User token**: personal token is temporary; permanent System User token requires Business Manager write access post-lockout cooldown (GAP-003 documents steps)
- **GA4**: no credentials, no connector — deferred beyond milestone 1
- **`wa.intent_expressed`**: WhatsApp Business API — not in scope for milestone 1

---

## 6. Verification

- `GET /api/track/snippet.js` returns `200` with `Content-Type: application/javascript` — verified
- Script content is served correctly with all event IDs from path-taxonomy — verified
- PathDropoff.tsx instrumentation guide updated with actual script URL and full event map — verified in browser
- `npm run build` passes cleanly
