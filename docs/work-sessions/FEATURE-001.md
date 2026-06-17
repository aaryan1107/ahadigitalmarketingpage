# FEATURE-001: Secure NeoDove webhook ingress and local tunnel bootstrap

**Date:** 2026-04-03

**Type:** New Feature

**Severity:** High

**Reported:** Chat-driven source-connectivity investigation during `TODO-000`.

**Agent:** GPT-5 Codex

**Gitlab URL:** Not available in local hydration context. No git remote configured in this repo.

## 1. Symptom / Goal

**What was found:** `TODO-000` required a real NeoDove live-access decision. Investigation showed the repo already had a webhook receiver at `src/server/routes/webhooks.ts` and CSV import support in `src/server/connectors/neodove.ts`, but no implemented outbound NeoDove fetch client. The public dashboard hostname `dashboard.ahaautomotive.in` existed behind a Cloudflare named tunnel, but the tunnel was down, Vite rejected that hostname because it was not in `server.allowedHosts`, and the existing webhook route was an obvious unauthenticated path.

**Why it matters:** The architecture requires a dependable live NeoDove source before the dashboard can become a real hourly optimization loop. If the public ingress path remains unauthenticated or the public host remains unstable, NeoDove cannot safely deliver live updates and the system stays partially offline.

**Goal:** Turn NeoDove webhook ingestion into the chosen secure live-access path, document the exact contract, and make the public tunnel come up automatically with local server startup.

## 2. Investigation

- Reviewed `docs/architecture.md` and `docs/todo.md` for `TODO-000` acceptance criteria and confirmed NeoDove was still undecided at session start.
- Inspected `src/server/connectors/neodove.ts` and confirmed current behavior is webhook receive plus CSV import only; no outbound API client exists.
- Inspected `src/server/routes/webhooks.ts` and confirmed the current route is `POST /api/webhooks/neodove` with no request authentication.
- Inspected `src/server/index.ts` and confirmed the webhook router is mounted globally with no source-specific hardening.
- Verified the public host error against `vite.config.ts`: Vite only allowed `.trycloudflare.com`, so `dashboard.ahaautomotive.in` was rejected.
- Inspected `/Users/openclaw/.cloudflared/config.yml` and confirmed the named tunnel `aha-dashboard` routes `dashboard.ahaautomotive.in` to `http://localhost:5173`.
- Verified through the local dev server that `http://127.0.0.1:5173/api/*` proxies correctly to the API on `3200`.
- Restarted the named tunnel and verified Cloudflare reported active connectors after the foreground run.
- Verified the public host still redirected `/api/health` to a Cloudflare Access login, which means NeoDove cannot call it until the chosen webhook path is exempted or separately authorized.
- Researched NeoDove’s official docs and compared two integration paths:
  - Webhook integration pushes lead events out of NeoDove.
  - Custom Integration creates an endpoint for external systems to push leads into NeoDove.
- Confirmed with the human on the live NeoDove UI that the Webhook screen exposes `Lead Create` and `Lead Dispose`, a webhook URL field, and custom headers. This matched the repo’s existing ingestion direction.

## 3. Root cause / gap analysis

| # | Architecture says | Implementation does | Gap |
|---|---|---|---|
| G1 | NeoDove should operate as a live source via webhook-first plus reconciliation. | The repo had webhook plumbing but no finalized live-access contract. | The live source decision was uncommitted and undocumented. |
| G2 | Public ingress should be usable for live source delivery. | The named tunnel existed but was not auto-started and the Vite host allowlist rejected the public hostname. | The public URL was unstable for actual delivery. |
| G3 | Exposed webhook ingress should be safe to operate publicly. | The route was a predictable unauthenticated path. | The webhook could not be safely opened to the internet as-is. |
| G4 | Restart docs should preserve exact operational details. | No doc recorded the exact public webhook URL, header contract, or tunnel behavior. | A future session could rediscover or misconfigure the integration. |

## 4. Architecture analysis

1. `docs/architecture.md` says NeoDove is a push plus reconcile source, that webhooks provide near-real-time updates, and that the system cannot be considered truly live until source preconditions are satisfied.
2. If the architecture were fully implemented as written, this issue would not still exist because NeoDove’s live ingress contract and the supporting public endpoint would already be explicit and operable.
3. The main gaps are the missing ingress hardening, missing public-host enablement, and missing exact documentation for the chosen NeoDove contract.

## 5. Discussion Summary

The work started when `TODO-000` moved from abstract prerequisites to a concrete NeoDove decision. The human asked to browse NeoDove directly, research the current best live-data path, and avoid assumptions for any unclear choice.

Investigation first showed that the strongest official NeoDove direction was webhook-first. The human then logged into the live NeoDove tenant and surfaced both the webhook screen and the custom integration flow. That clarified the key distinction: webhook sends live events out to us, while custom integration is for sending leads into NeoDove. Once that distinction became visible in the live product, the core question shifted from “which integration exists?” to “how do we expose a public endpoint safely enough to use it?”

The human was explicit about three requirements:
- use webhook if it is the right live option
- do not rely on assumptions; ask on ambiguous choices
- avoid obvious public URLs and capture the chosen URL in the docs so it is not forgotten later

The main trade-off was convenience versus safety. A direct public webhook path is operationally simple but exposes an obvious ingress. The agreed resolution was defense in depth:
- keep the dashboard host generally behind Cloudflare Access
- use an obfuscated exact NeoDove webhook path
- require a shared-secret header at the app layer
- document the contract explicitly

Rejected alternatives:
- NeoDove custom integration as the primary live-ingestion path: rejected because it is oriented toward pushing data into NeoDove, not reading live CRM updates out of it
- Direct NeoDove pull API as the primary path: rejected for this round because no implemented or verified outbound read API was found in the repo or in the official docs used during investigation
- Full dashboard-wide removal of Cloudflare Access: rejected because the human explicitly wanted to avoid exposing the dashboard broadly

Deferred decisions:
- Meta token refresh stays within `TODO-000` but was explicitly deferred until after the NeoDove setup path was in place
- GA4 for milestone 1 was explicitly deferred

## 6. Design decisions

**D1. Choose NeoDove webhook-first live ingestion**
NeoDove will send live lead events into the dashboard via webhook, with hourly reconciliation remaining the planned correctness path later in `TODO-002`.

**D2. Harden the NeoDove ingress with both a secret path and a shared-secret header**
Obscurity alone is not enough. The route will use an unguessable path segment and require a configured header secret before processing payloads.

**D3. Keep the public dashboard host but allow only the exact webhook path through Cloudflare Access**
The hostname stays stable at `dashboard.ahaautomotive.in`, but the operational plan is to exempt only the exact NeoDove webhook path rather than the whole dashboard.

**D4. Make the API bootstrap the named tunnel locally**
To satisfy the “whenever the local server starts” requirement, the API will attempt to ensure the named tunnel is running when the local server starts, while avoiding duplicate tunnel launches when an active connection already exists.

**D5. Normalize NeoDove payload aliases at ingress**
NeoDove webhook payloads can use field names such as `event_name`, `mobile`, `name`, `lead_stage_name`, and timestamp-style `time` values. The ingress layer normalizes these aliases before applying create/dispose behavior so the saved webhook contract works against actual NeoDove payloads rather than only the earlier local test shape.

**D6. Extract nested NeoDove lead fields opportunistically**
NeoDove webhook payloads can carry useful values in nested `other_properties`, `custom_contact_properties`, and `customer_detail_form_response` arrays. The ingress normalizer now flattens those structures so stage, assignee, tags, follow-up dates, and potential deal-amount fields can populate the local lead model whenever NeoDove includes them.

## 7. Documentation Changes

**Code changes:**

1. `src/server/routes/webhooks.ts` edit: move NeoDove ingress to a secret path and enforce shared-secret header validation.
2. `src/server/index.ts` edit: bootstrap the local named tunnel when the API starts.
3. `src/server/lib/dashboard-tunnel.ts` new: local tunnel startup and duplicate-avoidance helper.
4. `src/server/connectors/neodove.ts` edit: normalize actual NeoDove webhook payload aliases and nested field structures into the local lead model.
5. `vite.config.ts` edit: allow the stable public hostname through Vite in dev mode.
6. `.env` edit: store the NeoDove shared secret and tunnel bootstrap config locally.

**Tests:**

- Build: `npm run build`
- Local API: verify unauthorized and authorized webhook behavior
- Local public-host pathing: verify `dashboard.ahaautomotive.in` reaches the dev app once Vite allowlist is updated
- Public webhook verification: verify the chosen public webhook path no longer depends on the generic dashboard Access login once Cloudflare path rules are updated
- Public NeoDove payload verification: verify actual NeoDove-style create/dispose payloads are normalized and ingested end to end
- Field extraction verification: confirm stage fields from real payloads and confirm deal-amount extraction logic when a deal-like payload field is present

## 8. Verbatim chat

Human:
- “hydrate on aha-marketing-dashboard. we are to start TODO-000. print all the actions in there. confirm that you've got all the hydration you need. and ask for my permission to start”
- “for any choice or confusion, explicitly ask, dont assume. good to go”
- “1: connect now on neodove.com on chrome. i have admin login credentials for neodove. research online and check what's the best way to fetch live data from neodove. we need to discover best way forward.”
- “logged in. if webhook is good, use that. can you discovere where it is? you are not permitted to do any modifications on site. you can browse through and suggest me what to do.”
- “i can see two types of custom integrations. which one is better for us”
- “ok. tell me the url. its accepting both http and https.”
- “i had created a cloudflared tunnel already, it says its not working now. if we can get that back up, it will be accessible on public url.”
- “yes restart the tunnel”
- “i assume 1 is safe. if all good, we can do 1. i dont want a flood of bots trying to hit this endpoint. can they auto-discover the api? even if not, use some obfuscated urls, not obvious ones. make a clear note in arch doc what urls you choose. we dont want to forget them later.”
- “also set this tunnel and public url to automatically start whenever local dashboard starts”
- “1: yes. 2: start with npm run dev or npm run. basically whenever the local server starts, in any way. 3: you propose the urls. 4: deferred. 5: we will take it up once we setup neodove”
- “yes go”
- “btw, when i tried accessing the public url, its giving this error: Blocked request. This host ("dashboard.ahaautomotive.in") is not allowed.
To allow this host, add "dashboard.ahaautomotive.in" to `server.allowedHosts` in vite.config.js.”

Agent summary:
- Hydrated the repo, traced the existing Meta, NeoDove, Vite, and Cloudflare setup, verified the expired Meta token, researched NeoDove’s official integration options, confirmed the existing tunnel definition, and aligned with the human on a secured webhook-first NeoDove ingress with tunnel autostart.

## 9. Result

**Commits:**
- `8d4457d` — Secure NeoDove ingress and auto-start dashboard tunnel

**Files changed:**

| File | Change | Commit |
|------|--------|--------|
| `docs/work-sessions/FEATURE-001.md` | Work-session journal for secured NeoDove ingress and tunnel bootstrap | `8d4457d` |
| `docs/architecture.md` | NeoDove ingress contract, public URL, and tunnel behavior documented | `8d4457d` |
| `docs/todo.md` | `TODO-000` moved to `IN_PROGRESS` with implementation decisions and verification notes | `8d4457d` |
| `hydration.md` | Restart-safe notes updated with exact NeoDove contract and tunnel behavior | `8d4457d` |
| `src/server/routes/webhooks.ts` | Secret NeoDove ingress path and header-based auth hardening | `8d4457d` |
| `src/server/index.ts` | API startup now ensures the named tunnel is running | `8d4457d` |
| `src/server/lib/dashboard-tunnel.ts` | New local tunnel bootstrap helper | `8d4457d` |
| `src/server/connectors/neodove.ts` | Normalize actual NeoDove webhook payload aliases and nested field extraction into the local lead model | Pending |
| `vite.config.ts` | Added `dashboard.ahaautomotive.in` to Vite dev allowed hosts | `8d4457d` |

## 10. Deferred items

- Replace the expired Meta access token and verify live Meta reads
- Add the exact Cloudflare Access exemption for `https://dashboard.ahaautomotive.in/api/source-ingress/ndv-a9c18f4e2fa5ba3d`
- Hourly NeoDove reconciliation import work in `TODO-002`
- Stronger Cloudflare-side service-token protection remains an optional future hardening path if exact-path bypass proves insufficient
