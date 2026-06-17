# FEATURE-013: Web Developer Event ID Bridge

**Date:** 2026-04-07
**Status:** In Progress

## Context

The web developer has deployed first-party tracking on the AHA website using
`POST /api/track/event`. Their event IDs differ from what the dashboard
internally used — they chose descriptive `web.<action_name>` IDs rather than
the internal taxonomy IDs (`web.widget_open`, `web.cta_click`, etc.).

Reference spec: `/Users/openclaw/Downloads/aha_tracking_events_custom_event_ids.md`

## Event ID Delta

| Web Dev Sends | Old Taxonomy Stage | Type |
|---|---|---|
| `web.check_compatibility_click` | `web.widget_open` | Rename (same action) |
| `web.insight_button_click` | `web.cta_click` | Rename (same action) |
| `web.connect_with_aha_dost_click` | `web.callback_start` | Rename (same action) |
| `web.device_selection_clicked` | `web.widget_step_1` | New granular step |
| `web.plan_section_clicked` | `web.widget_step_2` | New granular step |
| `web.dial_selection_clicked` | (none) | New granular step |
| `web.installation_type_clicked` | (none) | New granular step |
| `web.billing_details_clicked` | (none) | New granular step |
| `web.purchase_wizard_completion_razorpay` | `web.widget_complete` | Split by payment type |
| `web.purchase_wizard_completion_bank` | `web.widget_complete` | Split by payment type |
| `web.callback_form_completion` | `web.callback_submit` | Rename (same action) |

**Blocking problem:** `track.ts` validates incoming `eventId` against `STAGE_BY_ID`.
None of the 11 new IDs exist there → all events returned 400.

## Files Changed

```
src/server/lib/path-taxonomy.ts      — 11 new stages; updated path sequences
src/server/connectors/website-events.ts — WEBSITE_EVENT_TO_STAGE remapped to new IDs
src/server/routes/path.ts            — new stages in counts + displayOrder
```

## Design Decisions

- Old stages (`web.widget_open`, `web.cta_click`, `web.callback_start`,
  `web.widget_step_1/2`) kept in taxonomy (can't delete stage IDs) but removed
  from `displayOrder` — they'll have no new data and clutter the funnel view.
- `web.widget_complete` kept in displayOrder with NeoDove-inferred fallback for
  transition period until first-party completion events accumulate.
- `web.callback_form_completion` inherits `ndCallbackSubmit` NeoDove fallback
  (was on `web.callback_submit`) — same intent, new name.
- Historical ncv2.aha3d.in events (`check_compatibility_click`, etc.) in
  `website_events_daily` now feed the new stage IDs via updated `WEBSITE_EVENT_TO_STAGE`.
  Data migrates automatically at query time — no DB migration needed.
- `web.purchase_wizard_completion_razorpay` and `..._bank` shown as separate
  funnel rows (two valid exits from billing step). No NeoDove fallback since
  they can't be split by payment type retroactively.

## Verification Log

- [x] `npm run build` passes cleanly (exit 0) — committed as `FEATURE-013`
- [x] All 11 new event IDs present in `STAGE_BY_ID` — confirmed via compiled output
- [x] Old IDs (`web.widget_open`, `web.cta_click`, `web.callback_start`) retained for compat
- [x] `WEBSITE_EVENT_TO_STAGE` correctly remaps ncv2 event types to new stage IDs:
  - `check_compatibility_click → web.check_compatibility_click`
  - `insight_button_click → web.insight_button_click`
  - `connect_with_aha_dost_click → web.connect_with_aha_dost_click`
- [ ] Live API endpoint tests pending (requires running server with TRACK_API_KEY)
