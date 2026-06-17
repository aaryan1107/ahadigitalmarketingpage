# FEATURE-006: Attribution Stitching — Meta, Path Events, and NeoDove

**Date:** 2026-04-05
**Scope:** End-to-end attribution join across Meta (spend/traffic) and NeoDove (leads/deals), with lead source classification, confidence labeling, and new Attribution UI tab.

---

## 1. Goal

Connect ad spend, traffic metrics, lead creation, and deal outcomes into one view so the operator can see the full path per swimlane and campaign.

---

## 2. Attribution Landscape (Findings)

### What exists
- Meta data is aggregated at **campaign level by day** (`meta_daily_stats`). No per-click or per-impression row IDs.
- NeoDove `campaign_name` = internal NeoDove **pipeline names**, not Meta campaign names (e.g. "WA API incoming leads", "ZOHO-campaign", "nexcruise_vehCompatEnquiry").
- **Only available join key between Meta and NeoDove: `swimlane`** (A/B/C/D).
- `funnel_daily` already joins spend + leads per swimlane per day, but is missing impressions and clicks from Meta.
- `journey_sessions.neodove_lead_id` is NULL everywhere — not yet stitched.

### NeoDove source_type breakdown (full DB)
| source_type | count |
|---|---|
| CUSTOM_INTEGRATION | 5791 (web forms from Meta traffic — swimlane A/B) |
| MOVE_LEAD | 1032 (reactivation — swimlane D) |
| WALK_IN_LEAD | 934 (walk-in — swimlane C) |
| NEODOVE_DIAL_PAD | 102 (phone-in) |
| FILE_UPLOAD | 49 (uploaded lists) |

### Attribution confidence levels
| Level | Description | Condition |
|---|---|---|
| `exact` | Phone number match | journey_sessions has contactNumber + NeoDove lead matched |
| `probable` | Campaign + date window | journeys with campaign_id that matches a Meta campaign + within 7-day window |
| `swimlane` | Same swimlane, same date range | Default for all Meta → NeoDove joins today |
| `unattributed` | No swimlane or source info | Leads with null swimlane |

---

## 3. Changes Implemented

### Backend

| File | Change |
|------|--------|
| `src/server/routes/attribution.ts` | New: `/api/attribution/swimlanes`, `/api/attribution/lead-sources`, `/api/attribution/campaigns` |
| `src/server/db/schema.ts` | Added `contactNumber` to `journey_sessions` for future exact-match stitching |
| `src/server/db/bootstrap.ts` | Added `contact_number` column migration for `journey_sessions` |
| `src/server/routes/track.ts` | Accept `contactNumber` in track event body; populate `journey_sessions.contact_number` |
| `src/server/index.ts` | Register attribution routes |

### Frontend

| File | Change |
|------|--------|
| `src/ui/hooks/useApi.ts` | Added `useAttributionSwimlanes`, `useAttributionLeadSources`, `useAttributionCampaigns` hooks |
| `src/ui/pages/Attribution.tsx` | New: Attribution tab — swimlane-level stitched view, lead source breakdown, campaign attribution table |
| `src/ui/App.tsx` | Added "Attribution" tab |

---

## 4. API Design

### `GET /api/attribution/swimlanes?range=30d`

Returns swimlane-level stitched attribution:
```json
{
  "range": { "since": "...", "until": "..." },
  "attribution": {
    "confidence": "swimlane",
    "note": "Meta and NeoDove joined at swimlane level (same date range). No per-click attribution available."
  },
  "swimlanes": [
    {
      "swimlane": "A",
      "label": "Discovery",
      "meta": { "spend": 10000, "impressions": 200000, "clicks": 2000, "linkClicks": 1800, "cpc": 5.0, "cpm": 50.0 },
      "neodove": { "leads": 80, "hot": 8, "converted": 3, "revenue": 75000, "avgDeal": 25000 },
      "derived": { "cpl": 125, "cac": 3333, "roas": 7.5 }
    }
  ]
}
```

### `GET /api/attribution/lead-sources?range=30d`

Returns lead source breakdown:
```json
{
  "sources": [
    { "label": "Meta Paid Social", "key": "meta_paid", "count": 400, "hot": 40, "converted": 15, "revenue": 375000 },
    { "label": "Meta WhatsApp", "key": "meta_whatsapp", "count": 600, ... },
    ...
  ]
}
```

### `GET /api/attribution/campaigns?range=30d`

Per-campaign Meta metrics + proportionally allocated NeoDove leads:
```json
{
  "confidence": "proportional_spend",
  "campaigns": [
    {
      "id": "...", "name": "...", "swimlane": "A",
      "meta": { "spend": 5000, "impressions": 100000, "clicks": 1000, "cpc": 5.0 },
      "neodove": { "attributedLeads": 40, "attributedHot": 4, "attributedConverted": 1, "attributedRevenue": 25000 },
      "derived": { "cpl": 125, "cac": 5000 },
      "attribution": { "confidence": "proportional_spend", "swimlane": "A" }
    }
  ]
}
```

---

## 5. Journey Session Stitching (Groundwork)

- Added `contact_number` column to `journey_sessions` schema.
- Track endpoint now accepts `contactNumber` in body and stores it.
- Future: when a lead form submits phone, tracking event includes it → stitching job can match to `neodove_leads.contact_number`.
- Currently no first-party web data, so stitching job deferred until web tracking goes live.

---

## 6. Verification

- `npm run build` passes cleanly
- API starts with new attribution routes registered
- `GET /api/attribution/swimlanes?range=30d` returns 4 swimlane rows with Meta + NeoDove + derived metrics:
  - A Discovery: spend ₹15.7K, impressions 1.6M, clicks 23.6K, leads 0 (no TOFU NeoDove leads in period)
  - B Consideration: spend ₹4.4K, 136 leads, 12 converted, ₹1.3L revenue, CPL ₹33, CAC ₹370, ROAS 29.3x
  - C Conversion: spend ₹14.5K, 1566 leads, 44 converted, ₹4.0L revenue, CPL ₹9, CAC ₹329, ROAS 27.3x
  - D Rescue: 0 spend, 1 lead
- `GET /api/attribution/lead-sources?range=30d` returns 6 source buckets (1703 total leads):
  - Meta WhatsApp: 1533 (90%), 35 converted, ₹3.1L revenue
  - Meta Paid Social (Web Form): 91 (5.3%), 6 converted, ₹50K revenue
  - Walk-in / Offline: 71 (4.2%), 14 converted, ₹1.2L revenue
  - Reactivation: 4; Organic / Web Form: 3; Unknown: 1
- `GET /api/attribution/campaigns?range=30d` returns 21 campaigns with proportional NeoDove allocation
- Attribution UI tab renders in browser: swimlane end-to-end table, lead source breakdown, campaign attribution table, stitching info footer — all verified via page text extraction
- `journey_sessions.contact_number` column added via `addColumnIfMissing` migration — verified (bootstrap runs without error on existing DB)
- Track endpoint now accepts `contactNumber` in body for future exact stitching
- Notable attribution insight: Swimlane A (Discovery) has ₹15.7K Meta spend but 0 NeoDove leads in 30d — all Discovery traffic generated no leads from this source classification (expected: TOFU traffic generates leads via other channels classified as B or C)
