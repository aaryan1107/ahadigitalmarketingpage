# FEATURE-001-followup: Real NeoDove verification and remark-based deal amount fallback

**Date:** 2026-04-04

**Type:** Follow-up Verification

**Parent Session:** `FEATURE-001`

**Agent:** GPT-5 Codex

## 1. Verification context

After the secured NeoDove webhook path was enabled and verified publicly, the human continued live tenant testing with real NeoDove leads. The goal of this follow-up was to verify whether converted/disposed webhook payloads include the stage and deal amount shown in the NeoDove UI.

## 2. Findings

- Real `Lead Create` events were received and inserted into `webhook_log` and `neodove_leads`.
- Real `Lead Dispose` and converted events were also received successfully.
- Stage values such as `IN PROGRESS` and `CONVERTED` arrived as structured fields in the webhook payload and updated local leads correctly.
- The converted NeoDove lead UI showed a visible `Deal Amount` value, but the matching real webhook payload did not contain any structured `deal_amount`, `amount`, `ticket`, or equivalent revenue field.
- A later real dispose payload carried `sold for ₹25k` in `dispose_remarks`. This confirmed that the webhook can carry amount information only as free-text remarks when the team types it there.

## 3. Decision

The local NeoDove connector now treats rupee-style amounts in `dispose_remarks` as a fallback source for `deal_amount` when no explicit amount field exists in the webhook payload. This is an agreed local workflow convention for AHA closed/converted leads, not an official NeoDove structured field contract.

Supported examples include:
- `₹25k`
- `Rs 25,000`
- `INR 25000`

## 4. Verification notes

- Real payload for lead `1234567893` showed `lead_stage_name="CONVERTED"` and no structured deal amount field.
- Real payload for lead `1234567892` showed `dispose_remarks="sold for ₹25k"`.
- That verification established the distinction between:
  - stage/status as structured webhook data
  - deal amount as remark-derived fallback data

## 5. Deferred items

- NeoDove reconciliation/export work still remains the more authoritative future path for deal amount if report downloads expose a dedicated amount column.
- Meta token refresh is still pending before `TODO-000` can be closed.
