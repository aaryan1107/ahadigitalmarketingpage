# FEATURE-012: TODO-007 Remaining — Segment 1 (TOFU Quality) & Segment 3 (CRM Outreach)

**Date:** 2026-04-05
**Status:** Complete — committed as `80974ee`

## Scope

Completing the final two open Sanity View segments from TODO-007:
- **Segment 1** — TOFU Quality Audit + Event Taxonomy Anomalies
- **Segment 3** — CRM Outreach Health + Sales Person Efficiency

Both are added as new sections in the Sanity View backend + frontend.

---

## Segment 1: TOFU Quality Audit + Event Taxonomy Anomalies

### Backend (`src/server/routes/sanity.ts`)
- Section 11: `tofuQuality` — per-campaign from `ga4_daily` × `meta_daily_stats`
  - Fields: campaign_id, campaign_name, sessions, bounce_rate (weighted avg), avg_session_duration (weighted avg), pages_per_session (weighted avg), spend, cost_per_quality_session
  - Quality threshold: bounce_rate < 0.80 AND avg_session_duration >= 10 (seconds)
  - Alert flags: `highBounce`, `shortSession` per campaign
- Section 12: `eventAnomalies` — detect stages where count > prior stage
  - Input: same funnel shape as Sanity §7 (funnel health)
  - Output: list of `{ stagePair, earlierStage, earlierCount, laterStage, laterCount, ratio }` for each anomaly
  - Known anomalies at time of build: widget_open >> cta_click, product_view > session

### Frontend (`src/ui/pages/Sanity.tsx`)
- Section 11: TOFU Quality Audit card
  - Table: campaign | sessions | bounce | duration | pages/session | spend | cost/quality session
  - Red pill on bounce >80%, short session <10s
  - Shows "—" for campaigns with no GA4 data
- Section 12: Event Taxonomy Anomalies card
  - List of anomalous pairs with ratio badge
  - Explanatory note per anomaly (where count inversion is explainable)

---

## Segment 3: CRM Outreach Health + Sales Person Efficiency

### Pre-build DB verification
- `assigned_to`: 99.9% filled
- `call_attempt_count`: 100% filled
- `first_call_attempt`: 58.7% filled for 2026-01-01+ leads
- Floor: NEODOVE_ANALYSIS_FLOOR (2026-03-10) for week-by-week analysis

### Backend (`src/server/routes/sanity.ts`)
- Section 13: `crmOutreachHealth`
  - % leads with call_attempt_count >= 1, by week (floor-scoped)
  - Avg hours lead creation → first_call_attempt (where first_call_attempt IS NOT NULL)
  - Overall % never-called leads
- Section 14: `salesPersonEfficiency`
  - Per assignee (assigned_to): leads assigned, hot rate, conversion rate, avg_time_to_first_call_hours
  - Sorted by leads assigned DESC

### Frontend (`src/ui/pages/Sanity.tsx`)
- Section 13: CRM Outreach Health card
  - Overall callout: "X% of leads never called"
  - Weekly table: week | leads created | leads called | % called
  - Avg time-to-first-call stat
- Section 14: Sales Person Efficiency card
  - Table: assignee | leads | hot% | conv% | avg hours to first call
  - Sorted by leads desc

---

## Files to Change

```
src/server/routes/sanity.ts     — sections 11–14 added
src/ui/pages/Sanity.tsx         — 4 new section cards
```

---

## Verification Log

- [x] `npm run build` passes cleanly
- [x] `GET /api/sanity?range=30d` returns all 4 new sections:
  - `tofuQuality`: 8 rows. Traffic campaign: 230.7K sessions, 97.2% bounce ⚠, 4.8s ⚠, 186 quality sessions, ₹4.9K spend, ₹26/quality. Awareness: 93.1% bounce ⚠, 7.9s ⚠.
  - `eventAnomalies`: 2 anomalies — GA4 pageviews 1.3× sessions (note shown: expected), widget_open 6.9× cta_click (genuine anomaly — direct widget access bypasses tracked CTA)
  - `crmOutreachHealth`: 579 total, 66% never called, avg 11.4h to first call, 4 weeks 15.9%–42.9%
  - `salesPersonEfficiency`: Priyank 205 leads, Deepak 187, Heaven 71, Sahil 59, Sanwar 54. Sanwar: 7.4% hot rate, 10.2h avg. Sahil: 9.7h avg.
- [x] Browser verified (localhost:5173/sanity): §11–14 all rendering with correct data, thresholds, and ⚠ flags
- [x] Committed as `80974ee`

## Incidental Observation
- Meta access token has expired again as of 2026-04-05 05:00 PDT — sync_runs showing repeated failures. Token refresh needed (see TODO-000 pattern).
