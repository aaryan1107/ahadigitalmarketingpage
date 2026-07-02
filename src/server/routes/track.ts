import { Hono } from 'hono';
import { sqlite } from '../db/connection.js';
import { STAGE_BY_ID } from '../lib/path-taxonomy.js';
import crypto from 'node:crypto';

export const trackRoutes = new Hono();

/**
 * POST /api/track/event
 *
 * Ingests a first-party path event from the AHA Automotive website or any
 * instrumented surface. Writes to path_events and upserts journey_sessions.
 *
 * This endpoint must be exempted from Cloudflare Access so the public website
 * can POST events without authentication.
 *
 * Body fields:
 *   eventId        - canonical stageId from path-taxonomy (required)
 *   sessionId      - client-generated or previously returned UUID (optional)
 *   pathType       - acquisition journey type (optional)
 *   pagePath       - URL path of the page where the event occurred (optional)
 *   stepId         - step identifier within a multi-step widget/form (optional)
 *   campaignId     - Meta campaign ID if attributable (optional)
 *   campaignName   - denormalized campaign name (optional)
 *   swimlane       - A/B/C/D (optional)
 *   utmSource      - UTM source parameter (optional)
 *   utmMedium      - UTM medium parameter (optional)
 *   utmCampaign    - UTM campaign parameter (optional)
 *   utmContent     - UTM content parameter (optional)
 *   properties     - arbitrary key/value object (optional)
 */
const TRACKER_SNIPPET = (apiKey: string) => `(function(){
  var AHA_TRACK_URL = 'https://ahadigitalmarketingpage.onrender.com/api/track/event';
  var AHA_TRACK_KEY = '${apiKey}';
  var SESSION_KEY = 'aha_sid';
  function getSession(){var s=sessionStorage.getItem(SESSION_KEY);if(!s){s=([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g,function(c){return(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16)});sessionStorage.setItem(SESSION_KEY,s);}return s;}
  function getUTM(){var p=new URLSearchParams(location.search);return{utmSource:p.get('utm_source')||undefined,utmMedium:p.get('utm_medium')||undefined,utmCampaign:p.get('utm_campaign')||undefined,utmContent:p.get('utm_content')||undefined};}
  window.ahaTrack=function(eventId,extra){
    var payload=Object.assign({eventId:eventId,sessionId:getSession(),pagePath:location.pathname},getUTM(),extra||{});
    fetch(AHA_TRACK_URL,{method:'POST',headers:{'Content-Type':'application/json','x-aha-track-key':AHA_TRACK_KEY},body:JSON.stringify(payload),keepalive:true});
  };
})();`;

trackRoutes.get('/snippet.js', (c) => {
  const apiKey = process.env.TRACK_API_KEY || '';
  c.header('Content-Type', 'application/javascript');
  c.header('Cache-Control', 'no-cache');
  return c.body(TRACKER_SNIPPET(apiKey));
});

trackRoutes.post('/event', async (c) => {
  const trackKey = process.env.TRACK_API_KEY;
  if (trackKey) {
    const provided = c.req.header('x-aha-track-key');
    if (provided !== trackKey) {
      return c.json({ error: 'Unauthorized' }, 401);
    }
  }

  let body: Record<string, unknown>;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const {
    eventId,
    sessionId: providedSessionId,
    pathType,
    pagePath,
    stepId,
    campaignId,
    campaignName,
    swimlane,
    utmSource,
    utmMedium,
    utmCampaign,
    utmContent,
    contactNumber,
    properties,
  } = body as Record<string, string | null | undefined | Record<string, unknown>>;

  if (!eventId || typeof eventId !== 'string') {
    return c.json({ error: 'eventId is required' }, 400);
  }

  const stage = STAGE_BY_ID[eventId];
  if (!stage) {
    return c.json({ error: `Unknown eventId: ${eventId}` }, 400);
  }

  const now = new Date().toISOString();
  const eventDate = now.slice(0, 10);
  const sessionId =
    typeof providedSessionId === 'string' && providedSessionId.length > 0
      ? providedSessionId
      : crypto.randomUUID();

  // ── Swimlane resolution ──────────────────────────────────────────────────
  // Priority: explicit body.swimlane → utm_campaign → meta_campaigns lookup → null
  // utm_campaign may arrive URL-encoded ("Traffic+campaign"); normalise before lookup.
  const resolvedSwimlane: string | null = (() => {
    if (typeof swimlane === 'string' && swimlane.length > 0) return swimlane;
    const rawUtm = typeof utmCampaign === 'string' ? utmCampaign : null;
    if (!rawUtm) return null;
    const name = rawUtm.replace(/\+/g, ' ');
    const row = sqlite
      .prepare(`SELECT swimlane FROM meta_campaigns WHERE name = ? LIMIT 1`)
      .get(name) as { swimlane: string | null } | undefined;
    return row?.swimlane ?? null;
  })();

  // Insert path event
  sqlite
    .prepare(
      `INSERT INTO path_events
         (event_id, path_type, session_id, campaign_id, campaign_name, swimlane,
          source, event_date, event_ts, page_path, step_id, properties_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      eventId,
      typeof pathType === 'string' ? pathType : null,
      sessionId,
      typeof campaignId === 'string' ? campaignId : null,
      typeof campaignName === 'string' ? campaignName : null,
      resolvedSwimlane,
      stage.source,
      eventDate,
      now,
      typeof pagePath === 'string' ? pagePath : null,
      typeof stepId === 'string' ? stepId : null,
      properties && typeof properties === 'object' ? JSON.stringify(properties) : null,
      now
    );

  // Upsert journey session
  const existing = sqlite
    .prepare(`SELECT id FROM journey_sessions WHERE session_id = ?`)
    .get(sessionId) as { id: number } | undefined;

  if (!existing) {
    sqlite
      .prepare(
        `INSERT INTO journey_sessions
           (session_id, path_type, first_touch_source, landing_page, exit_stage_id,
            campaign_id, swimlane, utm_source, utm_medium, utm_campaign, utm_content,
            contact_number, started_at, last_seen_at, converted, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .run(
        sessionId,
        typeof pathType === 'string' ? pathType : null,
        typeof utmSource === 'string' ? utmSource : null,
        typeof pagePath === 'string' ? pagePath : null,
        eventId,
        typeof campaignId === 'string' ? campaignId : null,
        resolvedSwimlane,
        typeof utmSource === 'string' ? utmSource : null,
        typeof utmMedium === 'string' ? utmMedium : null,
        typeof utmCampaign === 'string' ? utmCampaign : null,
        typeof utmContent === 'string' ? utmContent : null,
        typeof contactNumber === 'string' ? contactNumber : null,
        now,
        now,
        now
      );
  } else {
    // Update exit stage; also fill swimlane if it was not resolved on first touch
    sqlite
      .prepare(
        `UPDATE journey_sessions
         SET last_seen_at = ?, exit_stage_id = ?, swimlane = COALESCE(swimlane, ?)
         WHERE session_id = ?`
      )
      .run(now, eventId, resolvedSwimlane, sessionId);
  }

  return c.json({ ok: true, sessionId });
});
