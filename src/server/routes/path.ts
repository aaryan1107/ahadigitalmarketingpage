import { Hono } from 'hono';
import { sqlite } from '../db/connection.js';
import { getDateRange } from '../lib/date-utils.js';
import { NEODOVE_FLOOR_SQL } from '../lib/analysis-config.js';
import {
  PATH_TYPES,
  PATH_STAGES,
  AVAILABLE_STAGES,
  GAP_STAGES,
  STAGES_BY_SOURCE,
} from '../lib/path-taxonomy.js';
import { queryGA4Sessions, queryGA4Pageviews } from '../connectors/ga4.js';
import { queryWebsiteEventCount, WEBSITE_EVENT_TO_STAGE } from '../connectors/website-events.js';

export const pathRoutes = new Hono();

/**
 * GET /api/path/taxonomy
 *
 * Returns the full canonical acquisition path taxonomy:
 * - All path types with their ordered stage sequences
 * - All stages with availability status and data source
 * - Stages grouped by source system
 * - Available vs gap stage lists
 */
pathRoutes.get('/taxonomy', (c) => {
  return c.json({
    pathTypes: PATH_TYPES,
    stages: PATH_STAGES,
    stagesBySource: STAGES_BY_SOURCE,
    availableStages: AVAILABLE_STAGES.map((s) => s.stageId),
    gapStages: GAP_STAGES.map((s) => ({
      stageId: s.stageId,
      label: s.label,
      gapReason: s.gapReason,
    })),
    summary: {
      totalStages: PATH_STAGES.length,
      availableCount: AVAILABLE_STAGES.length,
      gapCount: GAP_STAGES.length,
    },
  });
});

interface DropoffRow {
  stageId: string;
  label: string;
  source: string;
  available: boolean;
  hasData: boolean;
  gapReason?: string;
  count: number | null;
  dropoffFromPrev: number | null;
  dropoffPct: number | null;
}

/**
 * GET /api/path/dropoff?range=30d&swimlane=A
 *
 * Returns stage-level drop-off counts across the acquisition funnel.
 * Sources:
 * - Meta upper funnel: meta_daily_stats (always available)
 * - NeoDove lower funnel: neodove_leads (always available)
 * - Web / WhatsApp stages: path_events (available when first-party tracking is live)
 *
 * When path_events data exists for a stage, hasData=true and count is populated
 * even if the taxonomy marks the stage as a design gap.
 */
pathRoutes.get('/dropoff', (c) => {
  const rangeParam = c.req.query('range') || '30d';
  const swimlane = c.req.query('swimlane') || 'ALL';
  // site scopes website-event click counts and the inferred widget/callback NeoDove completions.
  // Each site has its own widget campaigns in NeoDove — never mix across sites.
  // Valid values: 'ahanexcruise.com' | 'aha.store' | 'ahacaros.com' | 'ALL' (sums both)
  const site = c.req.query('site') || 'ahanexcruise.com';

  const { since, until } = getDateRange(rangeParam);

  const swimlaneFilter = swimlane !== 'ALL' ? `AND mc.swimlane = '${swimlane}'` : '';
  const neodoveSwimlaneFilter = swimlane !== 'ALL' ? `AND swimlane = '${swimlane}'` : '';
  const pathEventSwimlaneFilter =
    swimlane !== 'ALL' ? `AND swimlane = '${swimlane}'` : '';

  // ── Meta upper funnel ────────────────────────────────────────────────────
  const metaRow = sqlite
    .prepare(
      `SELECT
        SUM(mds.impressions) as impressions,
        SUM(mds.reach) as reach,
        SUM(mds.clicks) as clicks,
        SUM(mds.link_clicks) as link_clicks,
        SUM(mds.messaging_conversations) as messaging_start,
        SUM(mds.leads) as lead_form_submit
      FROM meta_daily_stats mds
      JOIN meta_campaigns mc ON mds.campaign_id = mc.id
      WHERE mds.level = 'campaign'
        AND mds.date >= ?
        AND mds.date <= ?
        ${swimlaneFilter}`
    )
    .get(since, until) as Record<string, number | null> | undefined;

  // ── Meta landing page view (extracted from actionsJson) ──────────────────
  const lpvRow = sqlite
    .prepare(
      `SELECT SUM(CAST(json_extract(je.value, '$.value') AS INTEGER)) as landing_page_views
       FROM meta_daily_stats mds
       JOIN meta_campaigns mc ON mds.campaign_id = mc.id,
       json_each(mds.actions_json) je
       WHERE mds.level = 'campaign'
         AND json_extract(je.value, '$.action_type') = 'landing_page_view'
         AND mds.date >= ?
         AND mds.date <= ?
         ${swimlaneFilter}`
    )
    .get(since, until) as { landing_page_views: number | null } | undefined;

  // ── NeoDove lower funnel ─────────────────────────────────────────────────
  const neodoveDateExpr = `COALESCE(creation_date, last_call_date)`;
  const ndRow = sqlite
    .prepare(
      `SELECT
        COUNT(*) as lead_created,
        COUNT(assigned_to) as lead_assigned,
        COUNT(CASE WHEN first_call_attempt IS NOT NULL THEN 1 END) as first_call_attempted,
        COUNT(CASE WHEN lead_status = 'In-Progress' THEN 1 END) as lead_in_progress,
        COUNT(CASE WHEN lead_tag = 'hot-lead' OR lead_stage = 'Hot lead' THEN 1 END) as lead_hot,
        COUNT(CASE WHEN lead_stage = 'CONVERTED' OR lead_status = 'Converted' THEN 1 END) as lead_converted,
        COUNT(CASE WHEN lead_status = 'Lost' OR lead_stage = 'LOST' THEN 1 END) as lead_lost
      FROM neodove_leads
      WHERE swimlane IS NOT NULL
        AND ${NEODOVE_FLOOR_SQL}
        AND ${neodoveDateExpr} IS NOT NULL
        AND substr(${neodoveDateExpr}, 1, 10) >= ?
        AND substr(${neodoveDateExpr}, 1, 10) <= ?
        ${neodoveSwimlaneFilter}`
    )
    .get(since, until) as Record<string, number | null> | undefined;

  // ── First-party path_events for web.* and wa.* stages ───────────────────
  // Count distinct sessions per eventId in the date range.
  const pathEventRows = sqlite
    .prepare(
      `SELECT event_id, COUNT(DISTINCT session_id) as session_count
       FROM path_events
       WHERE event_date >= ?
         AND event_date <= ?
         ${pathEventSwimlaneFilter}
       GROUP BY event_id`
    )
    .all(since, until) as Array<{ event_id: string; session_count: number }>;

  const pathEventCounts: Record<string, number> = {};
  for (const row of pathEventRows) {
    pathEventCounts[row.event_id] = row.session_count;
  }

  // ── GA4 aggregate web counts ─────────────────────────────────────────────
  const ga4Sessions = queryGA4Sessions(since, until);
  const ga4Pageviews = queryGA4Pageviews(since, until);

  // ── Website events (check_compat, insight_button, connect_aha_dost) ───────
  // Each site is tracked independently — never sum across sites unless site='ALL'.
  // ahanexcruise.com / aha.store → nexcruise_* NeoDove campaigns
  // ahacaros.com → caros_* NeoDove campaigns
  const SITE_CAMPAIGN_MAP: Record<string, { widgetComplete: string[]; callbackSubmit: string[] }> = {
    'ahanexcruise.com': { widgetComplete: ['nexcruise_vehCompatEnquiry'], callbackSubmit: ['nexcruise_reqCallbk'] },
    'aha.store':    { widgetComplete: ['nexcruise_vehCompatEnquiry'], callbackSubmit: ['nexcruise_reqCallbk'] },
    'ahacaros.com': { widgetComplete: ['caros_vehCompatEnquiry'],     callbackSubmit: [] },
  };
  const sitesToQuery =
    site === 'ALL'
      ? Object.keys(SITE_CAMPAIGN_MAP)
      : site === 'ahanexcruise.com'
        ? ['ahanexcruise.com', 'aha.store']
        : [site];

  const webEventStages: Record<string, number | null> = {};
  for (const [eventType, stageId] of Object.entries(WEBSITE_EVENT_TO_STAGE)) {
    let total: number | null = null;
    for (const s of sitesToQuery) {
      const count = queryWebsiteEventCount(s, eventType, since, until);
      if (count !== null) total = (total ?? 0) + count;
    }
    webEventStages[stageId] = total;
  }

  // ── NeoDove widget/callback completion — inferred from site-scoped campaign names ──
  const ndDateExprWidget = `COALESCE(creation_date, last_call_date)`;
  let ndWidgetComplete: number | null = null;
  let ndCallbackSubmit: number | null = null;

  for (const s of sitesToQuery) {
    const mapping = SITE_CAMPAIGN_MAP[s];
    if (!mapping) continue;

    if (mapping.widgetComplete.length > 0) {
      const inList = mapping.widgetComplete.map(() => '?').join(', ');
      const row = sqlite
        .prepare(
          `SELECT COUNT(*) as cnt FROM neodove_leads
           WHERE campaign_name IN (${inList})
             AND ${NEODOVE_FLOOR_SQL}
             AND ${ndDateExprWidget} IS NOT NULL
             AND substr(${ndDateExprWidget}, 1, 10) >= ?
             AND substr(${ndDateExprWidget}, 1, 10) <= ?
             ${neodoveSwimlaneFilter}`
        )
        .get(...mapping.widgetComplete, since, until) as { cnt: number };
      if (row.cnt > 0) ndWidgetComplete = (ndWidgetComplete ?? 0) + row.cnt;
    }

    if (mapping.callbackSubmit.length > 0) {
      const inList = mapping.callbackSubmit.map(() => '?').join(', ');
      const row = sqlite
        .prepare(
          `SELECT COUNT(*) as cnt FROM neodove_leads
           WHERE campaign_name IN (${inList})
             AND ${NEODOVE_FLOOR_SQL}
             AND ${ndDateExprWidget} IS NOT NULL
             AND substr(${ndDateExprWidget}, 1, 10) >= ?
             AND substr(${ndDateExprWidget}, 1, 10) <= ?
             ${neodoveSwimlaneFilter}`
        )
        .get(...mapping.callbackSubmit, since, until) as { cnt: number };
      if (row.cnt > 0) ndCallbackSubmit = (ndCallbackSubmit ?? 0) + row.cnt;
    }
  }

  // ── Build counts map ─────────────────────────────────────────────────────
  // For GA4 and ncv2 fallbacks: these sources have NO swimlane attribution.
  // Only use them when swimlane=ALL; for specific swimlanes, fall through to
  // null so the UI correctly shows "no swimlane-attributed data" rather than
  // an inflated aggregate that doesn't belong to a single lane.
  const useAggregateFallback = swimlane === 'ALL';

  const counts: Record<string, number | null> = {
    // Meta
    'meta.impression': metaRow?.impressions ?? null,
    'meta.reach': metaRow?.reach ?? null,
    'meta.click': metaRow?.clicks ?? null,
    'meta.link_click': metaRow?.link_clicks ?? null,
    'meta.messaging_start': metaRow?.messaging_start ?? null,
    'meta.lead_form_open': pathEventCounts['meta.lead_form_open'] ?? null,
    'meta.lead_form_submit': metaRow?.lead_form_submit ?? null,
    'meta.landing_page_view': pathEventCounts['meta.landing_page_view'] ?? lpvRow?.landing_page_views ?? null,
    // Web: prefer first-party path_events (swimlane-filtered).
    // Only fall back to GA4/ncv2 aggregate when swimlane=ALL — those sources
    // have no swimlane attribution and must not be shown under a specific lane.
    'web.session': pathEventCounts['web.session'] ?? (useAggregateFallback ? ga4Sessions : null),
    'web.product_view': pathEventCounts['web.product_view'] ?? (useAggregateFallback ? ga4Pageviews : null),
    // First-party direct tracking stages (FEATURE-013)
    // Both path_events (first-party, swimlane-attributed) and website_events_daily
    // (ncv2 aggregate) can have data for these 3 stages.  During ramp-up the
    // first-party count is incomplete, so take the HIGHER of the two sources.
    // For per-swimlane views, only first-party data is usable (ncv2 has no swimlane).
    'web.insight_button_click': useAggregateFallback
      ? Math.max(pathEventCounts['web.insight_button_click'] ?? 0, webEventStages['web.insight_button_click'] ?? 0) || null
      : pathEventCounts['web.insight_button_click'] ?? null,
    'web.check_compatibility_click': useAggregateFallback
      ? Math.max(pathEventCounts['web.check_compatibility_click'] ?? 0, webEventStages['web.check_compatibility_click'] ?? 0) || null
      : pathEventCounts['web.check_compatibility_click'] ?? null,
    'web.connect_with_aha_dost_click': useAggregateFallback
      ? Math.max(pathEventCounts['web.connect_with_aha_dost_click'] ?? 0, webEventStages['web.connect_with_aha_dost_click'] ?? 0) || null
      : pathEventCounts['web.connect_with_aha_dost_click'] ?? null,
    // Granular widget steps — first-party only (no prior source)
    'web.device_selection_clicked': pathEventCounts['web.device_selection_clicked'] ?? null,
    'web.plan_section_clicked': pathEventCounts['web.plan_section_clicked'] ?? null,
    'web.dial_selection_clicked': pathEventCounts['web.dial_selection_clicked'] ?? null,
    'web.installation_type_clicked': pathEventCounts['web.installation_type_clicked'] ?? null,
    'web.billing_details_clicked': pathEventCounts['web.billing_details_clicked'] ?? null,
    // Purchase completion — split by payment type, first-party only
    'web.purchase_wizard_completion_razorpay': pathEventCounts['web.purchase_wizard_completion_razorpay'] ?? null,
    'web.purchase_wizard_completion_bank': pathEventCounts['web.purchase_wizard_completion_bank'] ?? null,
    // NeoDove-inferred widget complete — kept for transition until first-party accumulates
    'web.widget_complete': pathEventCounts['web.widget_complete'] ?? ndWidgetComplete,
    // Callback completion — first-party preferred, NeoDove-inferred fallback
    'web.callback_form_completion': pathEventCounts['web.callback_form_completion'] ?? ndCallbackSubmit,
    'web.form_start': pathEventCounts['web.form_start'] ?? null,
    'web.form_submit': pathEventCounts['web.form_submit'] ?? null,
    // WhatsApp
    'wa.conv_started': metaRow?.messaging_start ?? null,
    'wa.intent_expressed': pathEventCounts['wa.intent_expressed'] ?? null,
    // NeoDove
    'nd.lead_created': ndRow?.lead_created ?? null,
    'nd.lead_assigned': ndRow?.lead_assigned ?? null,
    'nd.first_call_attempted': ndRow?.first_call_attempted ?? null,
    'nd.lead_in_progress': ndRow?.lead_in_progress ?? null,
    'nd.lead_hot': ndRow?.lead_hot ?? null,
    'nd.lead_converted': ndRow?.lead_converted ?? null,
    'nd.lead_lost': ndRow?.lead_lost ?? null,
  };

  const displayOrder = [
    'meta.impression',
    'meta.reach',
    'meta.click',
    'meta.link_click',
    'meta.landing_page_view',
    'web.session',
    'web.product_view',
    // Website widget path (first-party stages)
    'web.insight_button_click',
    'web.check_compatibility_click',
    'web.device_selection_clicked',
    'web.plan_section_clicked',
    'web.dial_selection_clicked',
    'web.installation_type_clicked',
    'web.billing_details_clicked',
    'web.purchase_wizard_completion_razorpay',
    'web.purchase_wizard_completion_bank',
    // NeoDove-inferred widget completion (transition fallback)
    'web.widget_complete',
    // Website callback path (first-party stages)
    'web.connect_with_aha_dost_click',
    'web.callback_form_completion',
    'web.form_start',
    'web.form_submit',
    'meta.messaging_start',
    'wa.conv_started',
    'wa.intent_expressed',
    'meta.lead_form_open',
    'meta.lead_form_submit',
    'nd.lead_created',
    'nd.lead_assigned',
    'nd.first_call_attempted',
    'nd.lead_in_progress',
    'nd.lead_hot',
    'nd.lead_converted',
    'nd.lead_lost',
  ];

  const rows: DropoffRow[] = [];
  let prevCount: number | null = null;

  for (const stageId of displayOrder) {
    const stage = PATH_STAGES.find((s) => s.stageId === stageId);
    if (!stage) continue;

    const count = counts[stageId] ?? null;
    const hasData = count !== null;

    let dropoffFromPrev: number | null = null;
    let dropoffPct: number | null = null;

    if (count !== null && prevCount !== null && prevCount > 0) {
      dropoffFromPrev = prevCount - count;
      dropoffPct = Math.round(((prevCount - count) / prevCount) * 10000) / 100;
    }

    rows.push({
      stageId: stage.stageId,
      label: stage.label,
      source: stage.source,
      available: stage.available,
      hasData,
      gapReason: hasData ? undefined : stage.gapReason,
      count,
      dropoffFromPrev,
      dropoffPct,
    });

    if (count !== null) {
      prevCount = count;
    }
  }

  const designGaps = rows
    .filter((r) => !r.hasData)
    .map((r) => ({ stageId: r.stageId, label: r.label, gapReason: r.gapReason }));

  return c.json({
    range: { since, until },
    swimlane,
    site,
    stages: rows,
    designGaps,
    summary: {
      availableStages: rows.filter((r) => r.hasData).length,
      gapStages: designGaps.length,
    },
  });
});

/**
 * GET /api/path/pages?range=30d&swimlane=A
 *
 * Returns page-level drop-off: distinct session counts per page_path,
 * sorted by session count descending.
 *
 * Empty result until first-party tracking is live (path_events has no web.* rows).
 */
pathRoutes.get('/pages', (c) => {
  const rangeParam = c.req.query('range') || '30d';
  const swimlane = c.req.query('swimlane') || 'ALL';
  const { since, until } = getDateRange(rangeParam);

  const swimlaneFilter = swimlane !== 'ALL' ? `AND swimlane = '${swimlane}'` : '';

  const rows = sqlite
    .prepare(
      `SELECT
         page_path,
         COUNT(DISTINCT session_id) as sessions,
         COUNT(*) as events,
         MIN(event_date) as first_seen,
         MAX(event_date) as last_seen
       FROM path_events
       WHERE page_path IS NOT NULL
         AND event_date >= ?
         AND event_date <= ?
         ${swimlaneFilter}
       GROUP BY page_path
       ORDER BY sessions DESC
       LIMIT 100`
    )
    .all(since, until) as Array<{
    page_path: string;
    sessions: number;
    events: number;
    first_seen: string;
    last_seen: string;
  }>;

  return c.json({
    range: { since, until },
    swimlane,
    pages: rows,
    total: rows.length,
    hasData: rows.length > 0,
  });
});

/**
 * GET /api/path/steps?range=30d&swimlane=A
 *
 * Returns step-level drop-off: distinct session counts per step_id,
 * covering multi-step widget/form progression.
 *
 * Empty result until first-party tracking is live.
 */
pathRoutes.get('/steps', (c) => {
  const rangeParam = c.req.query('range') || '30d';
  const swimlane = c.req.query('swimlane') || 'ALL';
  const { since, until } = getDateRange(rangeParam);

  const swimlaneFilter = swimlane !== 'ALL' ? `AND swimlane = '${swimlane}'` : '';

  const rows = sqlite
    .prepare(
      `SELECT
         step_id,
         event_id,
         COUNT(DISTINCT session_id) as sessions,
         COUNT(*) as events,
         MIN(event_date) as first_seen,
         MAX(event_date) as last_seen
       FROM path_events
       WHERE step_id IS NOT NULL
         AND event_date >= ?
         AND event_date <= ?
         ${swimlaneFilter}
       GROUP BY step_id, event_id
       ORDER BY sessions DESC
       LIMIT 100`
    )
    .all(since, until) as Array<{
    step_id: string;
    event_id: string;
    sessions: number;
    events: number;
    first_seen: string;
    last_seen: string;
  }>;

  return c.json({
    range: { since, until },
    swimlane,
    steps: rows,
    total: rows.length,
    hasData: rows.length > 0,
  });
});

/**
 * GET /api/path/sessions?range=30d&swimlane=A&limit=50
 *
 * Returns recent journey sessions with exit stage and conversion status.
 * Used for admin/debug and attribution analysis.
 */
pathRoutes.get('/sessions', (c) => {
  const rangeParam = c.req.query('range') || '30d';
  const swimlane = c.req.query('swimlane') || 'ALL';
  const limit = Math.min(parseInt(c.req.query('limit') || '50'), 500);
  const { since, until } = getDateRange(rangeParam);

  const swimlaneFilter = swimlane !== 'ALL' ? `AND swimlane = '${swimlane}'` : '';

  const sessions = sqlite
    .prepare(
      `SELECT
         session_id,
         path_type,
         first_touch_source,
         landing_page,
         exit_stage_id,
         campaign_id,
         swimlane,
         utm_source,
         utm_medium,
         utm_campaign,
         started_at,
         last_seen_at,
         converted,
         neodove_lead_id
       FROM journey_sessions
       WHERE started_at >= ?
         AND started_at <= ?
         ${swimlaneFilter}
       ORDER BY started_at DESC
       LIMIT ?`
    )
    .all(since + 'T00:00:00.000Z', until + 'T23:59:59.999Z', limit) as Array<
    Record<string, unknown>
  >;

  const total = (
    sqlite
      .prepare(
        `SELECT COUNT(*) as cnt FROM journey_sessions
         WHERE started_at >= ?
           AND started_at <= ?
           ${swimlaneFilter}`
      )
      .get(since + 'T00:00:00.000Z', until + 'T23:59:59.999Z') as { cnt: number }
  ).cnt;

  const converted = (
    sqlite
      .prepare(
        `SELECT COUNT(*) as cnt FROM journey_sessions
         WHERE converted = 1
           AND started_at >= ?
           AND started_at <= ?
           ${swimlaneFilter}`
      )
      .get(since + 'T00:00:00.000Z', until + 'T23:59:59.999Z') as { cnt: number }
  ).cnt;

  return c.json({
    range: { since, until },
    swimlane,
    sessions,
    pagination: { total, limit, returned: sessions.length },
    summary: { total, converted, conversionRate: total > 0 ? Math.round((converted / total) * 10000) / 100 : 0 },
  });
});
