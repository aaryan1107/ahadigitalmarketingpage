import { Hono } from 'hono';
import { sqlite } from '../db/connection.js';
import { STAGE_BY_ID } from '../lib/path-taxonomy.js';
import crypto from 'node:crypto';

export const trackRoutes = new Hono();

const LEAD_EVENT_IDS = new Set([
  'web.callback_form_completion',
  'web.billing_details_clicked',
  'web.purchase_wizard_completion_bank',
  'web.purchase_wizard_completion_razorpay',
]);

function clean(value: unknown) {
  return String(value ?? '').trim();
}

function inferWebsiteLeadCampaign(eventId: string, utmCampaign?: string | null) {
  if (utmCampaign) return utmCampaign;
  if (eventId === 'web.callback_form_completion') return 'ahanexcruise_callback';
  if (eventId === 'web.billing_details_clicked') return 'ahanexcruise_billing';
  if (eventId === 'web.purchase_wizard_completion_razorpay') return 'ahanexcruise_checkout_razorpay';
  return 'ahanexcruise_checkout_handoff';
}

function inferWebsiteLeadStage(eventId: string) {
  if (eventId === 'web.purchase_wizard_completion_razorpay') return 'CONVERTED';
  if (eventId === 'web.purchase_wizard_completion_bank') return 'OPEN';
  return 'OPEN';
}

function upsertWebsiteLeadFromTrackEvent(input: {
  eventId: string;
  contactNumber?: string | null;
  campaignId?: string | null;
  campaignName?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  resolvedSwimlane?: string | null;
  properties: Record<string, unknown>;
  now: string;
}) {
  if (!LEAD_EVENT_IDS.has(input.eventId)) return;
  const contactNumber = clean(input.contactNumber || input.properties.phone);
  if (!contactNumber) return;

  const contactName = clean(input.properties.name || input.properties.full_name || input.properties.fullName);
  const email = clean(input.properties.email);
  const campaignName = inferWebsiteLeadCampaign(input.eventId, clean(input.utmCampaign || input.campaignName));
  const sourceName = clean(input.utmSource) || 'ahanexcruise.com';
  const leadStage = inferWebsiteLeadStage(input.eventId);
  const leadStatus = leadStage === 'CONVERTED' ? 'Converted' : 'Uncontacted';
  const carBrand = clean(input.properties.brand);
  const carName = clean(input.properties.model);
  const variantYear = clean(input.properties.year);
  const dealAmount = Number(input.properties.amount || input.properties.order_total || 0) || null;
  const remarks = JSON.stringify({
    source: 'ahanexcruise.com',
    eventId: input.eventId,
    plan: clean(input.properties.plan),
    controller: clean(input.properties.controller),
    installation: clean(input.properties.installation),
    reason: clean(input.properties.reason),
    city: clean(input.properties.city),
    address: clean(input.properties.address),
    state: clean(input.properties.state),
    pincode: clean(input.properties.pincode),
    fuel: clean(input.properties.fuel),
    transmission: clean(input.properties.transmission),
    attribution: {
      campaignId: input.campaignId,
      campaignName: input.campaignName,
      utmSource: input.utmSource,
      utmMedium: input.utmMedium,
      utmCampaign: input.utmCampaign,
      utmContent: input.utmContent,
      adsetId: input.properties.adset_id,
      adsetName: input.properties.adset_name,
      adId: input.properties.ad_id,
      adName: input.properties.ad_name,
      fbclid: input.properties.fbclid,
      gclid: input.properties.gclid,
    },
  });

  sqlite.prepare(`
    INSERT INTO neodove_leads (
      contact_name, contact_number, contact_email, creation_date,
      lead_status, lead_stage, lead_tag, campaign_name, source_type, source_name,
      call_attempt_count, dispose_remarks, deal_amount, car_brand, car_name,
      car_variant, swimlane, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, 'website-lead', ?, 'website', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(contact_number) DO UPDATE SET
      contact_name = COALESCE(excluded.contact_name, neodove_leads.contact_name),
      contact_email = COALESCE(excluded.contact_email, neodove_leads.contact_email),
      lead_status = CASE
        WHEN neodove_leads.lead_stage = 'CONVERTED' THEN neodove_leads.lead_status
        ELSE excluded.lead_status
      END,
      lead_stage = CASE
        WHEN neodove_leads.lead_stage = 'CONVERTED' THEN neodove_leads.lead_stage
        ELSE excluded.lead_stage
      END,
      lead_tag = excluded.lead_tag,
      campaign_name = excluded.campaign_name,
      source_type = excluded.source_type,
      source_name = excluded.source_name,
      dispose_remarks = excluded.dispose_remarks,
      deal_amount = COALESCE(excluded.deal_amount, neodove_leads.deal_amount),
      car_brand = COALESCE(excluded.car_brand, neodove_leads.car_brand),
      car_name = COALESCE(excluded.car_name, neodove_leads.car_name),
      car_variant = COALESCE(excluded.car_variant, neodove_leads.car_variant),
      swimlane = COALESCE(excluded.swimlane, neodove_leads.swimlane),
      updated_at = excluded.updated_at
  `).run(
    contactName || null,
    contactNumber,
    email || null,
    input.now,
    leadStatus,
    leadStage,
    campaignName,
    sourceName,
    remarks,
    dealAmount,
    carBrand || null,
    carName || null,
    variantYear || null,
    input.resolvedSwimlane || 'B',
    input.now,
    input.now
  );
}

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
 *   pageUrl        - full URL where the event occurred (optional)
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
  var ATTRIBUTION_KEY = 'aha_attribution';
  function getSession(){var s=sessionStorage.getItem(SESSION_KEY);if(!s){s=([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g,function(c){return(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16)});sessionStorage.setItem(SESSION_KEY,s);}return s;}
  function clean(o){var out={};Object.keys(o||{}).forEach(function(k){if(o[k]!==undefined&&o[k]!==null&&o[k]!=='')out[k]=o[k];});return out;}
  function getStored(){try{return JSON.parse(sessionStorage.getItem(ATTRIBUTION_KEY)||'{}')||{};}catch(e){return {};}}
  function setStored(v){try{sessionStorage.setItem(ATTRIBUTION_KEY,JSON.stringify(v));}catch(e){}}
  function getUTM(){var p=new URLSearchParams(location.search);var now=new Date().toISOString();var current=clean({utmSource:p.get('utm_source'),utmMedium:p.get('utm_medium'),utmCampaign:p.get('utm_campaign'),utmContent:p.get('utm_content'),utmTerm:p.get('utm_term'),utmId:p.get('utm_id'),campaignId:p.get('campaign_id')||p.get('utm_id'),campaignName:p.get('campaign_name'),adsetId:p.get('adset_id'),adsetName:p.get('adset_name'),adId:p.get('ad_id'),adName:p.get('ad_name'),fbclid:p.get('fbclid'),gclid:p.get('gclid'),landingPage:location.href,referrer:document.referrer,firstSeenAt:now});var stored=getStored();var has=!!(current.utmSource||current.utmMedium||current.utmCampaign||current.campaignId||current.campaignName||current.fbclid||current.gclid);var merged=has?clean(Object.assign({},stored,current,{firstSeenAt:stored.firstSeenAt||current.firstSeenAt,landingPage:stored.landingPage||current.landingPage,referrer:stored.referrer||current.referrer})):stored;if(has)setStored(merged);return merged;}
  window.ahaTrack=function(eventId,extra){
    var attribution=getUTM();var missing=['utmSource','utmMedium','utmCampaign'].filter(function(k){return !attribution[k];});
    var payload=Object.assign({eventId:eventId,sessionId:getSession(),pagePath:location.pathname,pageUrl:location.href,utmPresent:missing.length===0,missingUtmFields:missing.join(',')},attribution,extra||{});
    fetch(AHA_TRACK_URL,{method:'POST',headers:{'Content-Type':'application/json','x-aha-track-key':AHA_TRACK_KEY},body:JSON.stringify(payload),keepalive:true});
  };
  window.ahaTrack('web.session',{pathType:'website_widget',stepId:'LandingPageViewed'});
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
    pageUrl,
    landingPage,
    stepId,
    campaignId,
    campaignName,
    swimlane,
    utmSource,
    utmMedium,
    utmCampaign,
    utmContent,
    utmTerm,
    utmId,
    adsetId,
    adsetName,
    adId,
    adName,
    fbclid,
    gclid,
    utmPresent,
    missingUtmFields,
    contactNumber,
    properties,
  } = body as Record<string, string | boolean | null | undefined | Record<string, unknown>>;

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

  const attributionProperties = {
    page_url: typeof pageUrl === 'string' ? pageUrl : null,
    landing_page: typeof landingPage === 'string' ? landingPage : null,
    utm_term: typeof utmTerm === 'string' ? utmTerm : null,
    utm_id: typeof utmId === 'string' ? utmId : null,
    adset_id: typeof adsetId === 'string' ? adsetId : null,
    adset_name: typeof adsetName === 'string' ? adsetName : null,
    ad_id: typeof adId === 'string' ? adId : null,
    ad_name: typeof adName === 'string' ? adName : null,
    fbclid: typeof fbclid === 'string' ? fbclid : null,
    gclid: typeof gclid === 'string' ? gclid : null,
    utm_present: typeof utmPresent === 'boolean' ? utmPresent : null,
    missing_utm_fields: typeof missingUtmFields === 'string' ? missingUtmFields : null,
  };
  const mergedProperties = {
    ...attributionProperties,
    ...(properties && typeof properties === 'object' ? properties : {}),
  };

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
      JSON.stringify(mergedProperties),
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
        typeof landingPage === 'string'
          ? landingPage
          : typeof pageUrl === 'string'
            ? pageUrl
            : typeof pagePath === 'string'
              ? pagePath
              : null,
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
    // Update exit stage; backfill attribution/contact fields that may arrive
    // after the initial web.session event.
    sqlite
      .prepare(
        `UPDATE journey_sessions
         SET last_seen_at = ?,
             exit_stage_id = ?,
             swimlane = COALESCE(swimlane, ?),
             contact_number = COALESCE(contact_number, ?),
             campaign_id = COALESCE(campaign_id, ?),
             utm_source = COALESCE(utm_source, ?),
             utm_medium = COALESCE(utm_medium, ?),
             utm_campaign = COALESCE(utm_campaign, ?),
             utm_content = COALESCE(utm_content, ?)
         WHERE session_id = ?`
      )
      .run(
        now,
        eventId,
        resolvedSwimlane,
        typeof contactNumber === 'string' ? contactNumber : null,
        typeof campaignId === 'string' ? campaignId : null,
        typeof utmSource === 'string' ? utmSource : null,
        typeof utmMedium === 'string' ? utmMedium : null,
        typeof utmCampaign === 'string' ? utmCampaign : null,
        typeof utmContent === 'string' ? utmContent : null,
        sessionId
      );
  }

  upsertWebsiteLeadFromTrackEvent({
    eventId,
    contactNumber: typeof contactNumber === 'string' ? contactNumber : null,
    campaignId: typeof campaignId === 'string' ? campaignId : null,
    campaignName: typeof campaignName === 'string' ? campaignName : null,
    utmSource: typeof utmSource === 'string' ? utmSource : null,
    utmMedium: typeof utmMedium === 'string' ? utmMedium : null,
    utmCampaign: typeof utmCampaign === 'string' ? utmCampaign : null,
    utmContent: typeof utmContent === 'string' ? utmContent : null,
    resolvedSwimlane,
    properties: mergedProperties,
    now,
  });

  return c.json({ ok: true, sessionId });
});
