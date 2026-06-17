import { Hono } from 'hono';
import { sqlite } from '../db/connection.js';
import { getDateRange } from '../lib/date-utils.js';
import { SWIMLANE_LABELS } from '../lib/swimlane-classifier.js';
import { NEODOVE_FLOOR_SQL } from '../lib/analysis-config.js';

export const attributionRoutes = new Hono();

function buildConfidenceNote(utmSessions: number, exactSessions: number): string {
  if (exactSessions > 0) {
    return `UTM session tracking is live. ${exactSessions} session(s) exactly matched to a NeoDove lead by phone number — per-click attribution data is now available in the exact coverage table below.`;
  }
  if (utmSessions > 0) {
    return `UTM session tracking is live — ${utmSessions} session(s) captured with campaign attribution. Exact per-session attribution populates once a visitor submits their phone number in the widget.`;
  }
  return 'Meta and NeoDove joined at swimlane level. UTM tracking snippet is live on aha.store — waiting for first UTM-tagged Meta ad click to arrive. Exact per-session attribution will be available once sessions accumulate.';
}

/**
 * Classify a NeoDove lead source into a canonical attribution label.
 * Used in lead-sources endpoint.
 */
function classifyLeadSource(
  sourceType: string | null,
  campaignName: string | null,
  swimlane: string | null
): { key: string; label: string } {
  const src = (sourceType || '').toUpperCase();
  const camp = (campaignName || '').toLowerCase();

  if (src === 'MOVE_LEAD') return { key: 'reactivation', label: 'Reactivation' };
  if (src === 'WALK_IN_LEAD') return { key: 'walk_in', label: 'Walk-in / Offline' };
  if (src === 'NEODOVE_DIAL_PAD') return { key: 'phone_in', label: 'Phone-in' };
  if (src === 'MOBILE_INCOMING_CALL_POPUP') return { key: 'phone_in', label: 'Phone-in' };
  if (camp.includes('wa api') || camp.includes('whatsapp_api') || src.includes('WHATSAPP'))
    return { key: 'meta_whatsapp', label: 'Meta WhatsApp' };
  if (camp.includes('offline') || camp.includes('walk') || camp.includes('aha offline'))
    return { key: 'walk_in', label: 'Walk-in / Offline' };
  if (camp.includes('incoming call')) return { key: 'phone_in', label: 'Phone-in' };
  if (src === 'CUSTOM_INTEGRATION') {
    // Web form integrations — likely driven by Meta traffic for swimlane A/B
    if (swimlane === 'A' || swimlane === 'B')
      return { key: 'meta_paid', label: 'Meta Paid Social (Web Form)' };
    return { key: 'organic_web', label: 'Organic / Web Form' };
  }
  if (src === 'FILE_UPLOAD') return { key: 'uploaded_list', label: 'Uploaded List' };
  if (camp.includes('zoho') || camp.includes('fluent form') || camp.includes('website'))
    return { key: 'organic_web', label: 'Organic / Web Form' };

  return { key: 'unknown', label: 'Unknown / Other' };
}

/**
 * GET /api/attribution/swimlanes?range=30d
 *
 * Returns swimlane-level attribution stitching Meta traffic + NeoDove outcomes
 * in one view. Join confidence: swimlane (same date range).
 *
 * For each swimlane:
 *   meta: spend, impressions, clicks, link_clicks, cpc, cpm
 *   neodove: leads, hot, converted, revenue, avg_deal
 *   derived: cpl, cac, roas
 */
attributionRoutes.get('/swimlanes', (c) => {
  const rangeParam = c.req.query('range') || '30d';
  const { since, until } = getDateRange(rangeParam);

  // Meta metrics per swimlane
  const metaRows = sqlite
    .prepare(
      `SELECT
         mc.swimlane,
         COALESCE(SUM(mds.spend), 0) as spend,
         COALESCE(SUM(mds.impressions), 0) as impressions,
         COALESCE(SUM(mds.reach), 0) as reach,
         COALESCE(SUM(mds.clicks), 0) as clicks,
         COALESCE(SUM(mds.link_clicks), 0) as link_clicks,
         COALESCE(SUM(mds.messaging_conversations), 0) as messaging_conversations,
         COALESCE(SUM(mds.leads), 0) as meta_leads
       FROM meta_campaigns mc
       LEFT JOIN meta_daily_stats mds
         ON mds.campaign_id = mc.id
         AND mds.level = 'campaign'
         AND mds.date >= ?
         AND mds.date <= ?
       WHERE mc.swimlane IS NOT NULL
       GROUP BY mc.swimlane`
    )
    .all(since, until) as Array<{
    swimlane: string;
    spend: number;
    impressions: number;
    reach: number;
    clicks: number;
    link_clicks: number;
    messaging_conversations: number;
    meta_leads: number;
  }>;

  // NeoDove metrics per swimlane
  const ndDateExpr = `COALESCE(creation_date, last_call_date)`;
  const ndRows = sqlite
    .prepare(
      `SELECT
         swimlane,
         COUNT(*) as leads,
         COUNT(CASE WHEN lead_tag = 'hot-lead' OR lead_stage = 'Hot lead' THEN 1 END) as hot,
         COUNT(CASE WHEN lead_stage = 'CONVERTED' OR lead_status = 'Converted' THEN 1 END) as converted,
         COALESCE(SUM(deal_amount), 0) as revenue
       FROM neodove_leads
       WHERE swimlane IS NOT NULL
         AND ${NEODOVE_FLOOR_SQL}
         AND ${ndDateExpr} IS NOT NULL
         AND substr(${ndDateExpr}, 1, 10) >= ?
         AND substr(${ndDateExpr}, 1, 10) <= ?
       GROUP BY swimlane`
    )
    .all(since, until) as Array<{
    swimlane: string;
    leads: number;
    hot: number;
    converted: number;
    revenue: number;
  }>;

  // Exact attribution coverage per swimlane
  const exactCovRows = sqlite.prepare(`
    SELECT
      js.swimlane,
      COUNT(*) as total_sessions,
      COUNT(CASE WHEN js.attribution_confidence = 'exact' THEN 1 END) as exact_sessions
    FROM journey_sessions js
    WHERE js.started_at >= ? AND js.started_at <= ?
      AND js.swimlane IS NOT NULL
    GROUP BY js.swimlane
  `).all(`${since}T00:00:00.000Z`, `${until}T23:59:59.999Z`) as Array<{
    swimlane: string;
    total_sessions: number;
    exact_sessions: number;
  }>;
  const exactCovBySwim: Record<string, { total: number; exact: number }> = {};
  for (const r of exactCovRows) {
    exactCovBySwim[r.swimlane] = { total: r.total_sessions, exact: r.exact_sessions };
  }

  // UTM session counts — drives the confidence note
  const utmSessionRow = sqlite.prepare(`
    SELECT
      COUNT(*) as utm_sessions,
      COUNT(CASE WHEN attribution_confidence = 'exact' THEN 1 END) as exact_sessions
    FROM journey_sessions
    WHERE started_at >= ? AND started_at <= ?
      AND swimlane IS NOT NULL
      AND utm_source IS NOT NULL AND utm_source != 'n/a'
  `).get(`${since}T00:00:00.000Z`, `${until}T23:59:59.999Z`) as {
    utm_sessions: number;
    exact_sessions: number;
  };

  // Index NeoDove rows by swimlane
  const ndBySwim: Record<string, (typeof ndRows)[0]> = {};
  for (const r of ndRows) {
    ndBySwim[r.swimlane] = r;
  }

  const swimlanes = (['A', 'B', 'C', 'D'] as const).map((sw) => {
    const m = metaRows.find((r) => r.swimlane === sw) ?? {
      swimlane: sw,
      spend: 0,
      impressions: 0,
      reach: 0,
      clicks: 0,
      link_clicks: 0,
      messaging_conversations: 0,
      meta_leads: 0,
    };
    const nd = ndBySwim[sw] ?? { swimlane: sw, leads: 0, hot: 0, converted: 0, revenue: 0 };
    const info = SWIMLANE_LABELS[sw];

    const cpc = m.clicks > 0 ? Math.round((m.spend / m.clicks) * 100) / 100 : null;
    const cpm =
      m.impressions > 0 ? Math.round((m.spend * 1000) / m.impressions * 100) / 100 : null;
    const cpl = nd.leads > 0 ? Math.round((m.spend / nd.leads) * 100) / 100 : null;
    const cac =
      nd.converted > 0 ? Math.round((m.spend / nd.converted) * 100) / 100 : null;
    const roas =
      m.spend > 0 ? Math.round((nd.revenue / m.spend) * 100) / 100 : null;
    const avgDeal =
      nd.converted > 0 ? Math.round(nd.revenue / nd.converted) : null;

    const cov = exactCovBySwim[sw];
    const exactCoverage = cov
      ? {
          totalSessions: cov.total,
          exactSessions: cov.exact,
          exactCoveragePct: cov.total > 0 ? Math.round((cov.exact / cov.total) * 1000) / 10 : 0,
        }
      : { totalSessions: 0, exactSessions: 0, exactCoveragePct: 0 };

    return {
      swimlane: sw,
      label: info.name,
      stage: info.stage,
      color: info.color,
      meta: {
        spend: m.spend,
        impressions: m.impressions,
        reach: m.reach,
        clicks: m.clicks,
        linkClicks: m.link_clicks,
        messagingConversations: m.messaging_conversations,
        metaLeads: m.meta_leads,
        cpc,
        cpm,
      },
      neodove: {
        leads: nd.leads,
        hot: nd.hot,
        converted: nd.converted,
        revenue: nd.revenue,
        avgDeal,
      },
      derived: {
        cpl,
        cac,
        roas,
      },
      exactCoverage,
    };
  });

  return c.json({
    range: { since, until },
    attribution: {
      confidence: utmSessionRow.exact_sessions > 0 ? 'exact' : utmSessionRow.utm_sessions > 0 ? 'utm_session' : 'swimlane',
      note: buildConfidenceNote(utmSessionRow.utm_sessions, utmSessionRow.exact_sessions),
    },
    swimlanes,
  });
});

/**
 * GET /api/attribution/lead-sources?range=30d
 *
 * Classifies all NeoDove leads in range by their attribution source.
 * Returns aggregate counts per source key with lead outcomes.
 */
attributionRoutes.get('/lead-sources', (c) => {
  const rangeParam = c.req.query('range') || '30d';
  const { since, until } = getDateRange(rangeParam);

  const ndDateExpr = `COALESCE(creation_date, last_call_date)`;
  const leads = sqlite
    .prepare(
      `SELECT
         source_type,
         campaign_name,
         swimlane,
         lead_tag,
         lead_stage,
         lead_status,
         deal_amount
       FROM neodove_leads
       WHERE swimlane IS NOT NULL
         AND ${NEODOVE_FLOOR_SQL}
         AND ${ndDateExpr} IS NOT NULL
         AND substr(${ndDateExpr}, 1, 10) >= ?
         AND substr(${ndDateExpr}, 1, 10) <= ?`
    )
    .all(since, until) as Array<{
    source_type: string | null;
    campaign_name: string | null;
    swimlane: string | null;
    lead_tag: string | null;
    lead_stage: string | null;
    lead_status: string | null;
    deal_amount: number | null;
  }>;

  // Aggregate by source key
  const agg: Record<
    string,
    {
      key: string;
      label: string;
      count: number;
      hot: number;
      converted: number;
      revenue: number;
    }
  > = {};

  for (const lead of leads) {
    const { key, label } = classifyLeadSource(
      lead.source_type,
      lead.campaign_name,
      lead.swimlane
    );
    if (!agg[key]) agg[key] = { key, label, count: 0, hot: 0, converted: 0, revenue: 0 };
    agg[key].count++;
    if (lead.lead_tag === 'hot-lead' || lead.lead_stage === 'Hot lead') agg[key].hot++;
    if (lead.lead_stage === 'CONVERTED' || lead.lead_status === 'Converted') {
      agg[key].converted++;
      agg[key].revenue += lead.deal_amount ?? 0;
    }
  }

  const sources = Object.values(agg).sort((a, b) => b.count - a.count);

  return c.json({
    range: { since, until },
    total: leads.length,
    sources,
  });
});

/**
 * GET /api/attribution/campaigns?range=30d
 *
 * Per-campaign Meta metrics with proportionally allocated NeoDove leads.
 * Attribution method: within each swimlane, NeoDove leads are allocated to
 * campaigns proportional to each campaign's Meta spend share.
 * Confidence: proportional_spend.
 */
attributionRoutes.get('/campaigns', (c) => {
  const rangeParam = c.req.query('range') || '30d';
  const { since, until } = getDateRange(rangeParam);

  // Campaign-level Meta metrics
  const campaigns = sqlite
    .prepare(
      `SELECT
         mc.id,
         mc.name,
         mc.swimlane,
         mc.effective_status,
         mc.daily_budget,
         COALESCE(SUM(mds.spend), 0) as spend,
         COALESCE(SUM(mds.impressions), 0) as impressions,
         COALESCE(SUM(mds.reach), 0) as reach,
         COALESCE(SUM(mds.clicks), 0) as clicks,
         COALESCE(SUM(mds.link_clicks), 0) as link_clicks,
         COALESCE(SUM(mds.messaging_conversations), 0) as messaging_conversations,
         COALESCE(SUM(mds.leads), 0) as meta_leads
       FROM meta_campaigns mc
       LEFT JOIN meta_daily_stats mds
         ON mds.campaign_id = mc.id
         AND mds.level = 'campaign'
         AND mds.date >= ?
         AND mds.date <= ?
       GROUP BY mc.id
       ORDER BY spend DESC`
    )
    .all(since, until) as Array<{
    id: string;
    name: string;
    swimlane: string | null;
    effective_status: string | null;
    daily_budget: number | null;
    spend: number;
    impressions: number;
    reach: number;
    clicks: number;
    link_clicks: number;
    messaging_conversations: number;
    meta_leads: number;
  }>;

  // NeoDove totals per swimlane
  const ndDateExpr = `COALESCE(creation_date, last_call_date)`;
  const ndRows = sqlite
    .prepare(
      `SELECT
         swimlane,
         COUNT(*) as leads,
         COUNT(CASE WHEN lead_tag = 'hot-lead' OR lead_stage = 'Hot lead' THEN 1 END) as hot,
         COUNT(CASE WHEN lead_stage = 'CONVERTED' OR lead_status = 'Converted' THEN 1 END) as converted,
         COALESCE(SUM(deal_amount), 0) as revenue
       FROM neodove_leads
       WHERE swimlane IS NOT NULL
         AND ${NEODOVE_FLOOR_SQL}
         AND ${ndDateExpr} IS NOT NULL
         AND substr(${ndDateExpr}, 1, 10) >= ?
         AND substr(${ndDateExpr}, 1, 10) <= ?
       GROUP BY swimlane`
    )
    .all(since, until) as Array<{
    swimlane: string;
    leads: number;
    hot: number;
    converted: number;
    revenue: number;
  }>;

  // Total spend per swimlane (for proportional allocation)
  const spendBySwim: Record<string, number> = {};
  const ndBySwim: Record<string, (typeof ndRows)[0]> = {};
  for (const r of ndRows) {
    ndBySwim[r.swimlane] = r;
  }
  for (const c of campaigns) {
    if (c.swimlane) {
      spendBySwim[c.swimlane] = (spendBySwim[c.swimlane] ?? 0) + c.spend;
    }
  }

  const result = campaigns.map((camp) => {
    const sw = camp.swimlane;
    const nd = sw ? (ndBySwim[sw] ?? null) : null;
    const swimSpend = sw ? (spendBySwim[sw] ?? 0) : 0;
    const share = swimSpend > 0 && camp.spend > 0 ? camp.spend / swimSpend : 0;

    const attrLeads = nd ? Math.round(nd.leads * share) : null;
    const attrHot = nd ? Math.round(nd.hot * share) : null;
    const attrConverted = nd ? Math.round(nd.converted * share) : null;
    const attrRevenue = nd ? Math.round(nd.revenue * share) : null;

    const cpc = camp.clicks > 0 ? Math.round((camp.spend / camp.clicks) * 100) / 100 : null;
    const cpm =
      camp.impressions > 0
        ? Math.round((camp.spend * 1000) / camp.impressions * 100) / 100
        : null;
    const cpl =
      attrLeads && attrLeads > 0 ? Math.round((camp.spend / attrLeads) * 100) / 100 : null;
    const cac =
      attrConverted && attrConverted > 0
        ? Math.round((camp.spend / attrConverted) * 100) / 100
        : null;

    return {
      id: camp.id,
      name: camp.name,
      swimlane: sw,
      effectiveStatus: camp.effective_status,
      dailyBudget: camp.daily_budget,
      meta: {
        spend: camp.spend,
        impressions: camp.impressions,
        reach: camp.reach,
        clicks: camp.clicks,
        linkClicks: camp.link_clicks,
        messagingConversations: camp.messaging_conversations,
        metaLeads: camp.meta_leads,
        cpc,
        cpm,
      },
      neodove: {
        attributedLeads: attrLeads,
        attributedHot: attrHot,
        attributedConverted: attrConverted,
        attributedRevenue: attrRevenue,
      },
      derived: { cpl, cac },
      attribution: {
        confidence: camp.spend > 0 && nd ? 'proportional_spend' : 'no_spend',
        swimlane: sw,
        spendShare: sw ? Math.round(share * 10000) / 100 : null,
      },
    };
  });

  return c.json({
    range: { since, until },
    attribution: {
      confidence: 'proportional_spend',
      note:
        'NeoDove leads allocated to campaigns proportional to each campaign\'s Meta spend share within its swimlane. Confidence: proportional_spend (not exact).',
    },
    campaigns: result,
  });
});

/**
 * GET /api/attribution/utm?range=30d
 *
 * Exact-matched sessions (confidence = 'exact') with UTM breakdown.
 * Joins journey_sessions → neodove_leads on contact_number (phone match).
 * Returns UTM source/medium/campaign breakdown + NeoDove outcome per group.
 *
 * Note: Will return empty rows until UTM-tagged tracking snippet is deployed on site.
 */
attributionRoutes.get('/utm', (c) => {
  const rangeParam = c.req.query('range') || '30d';
  const { since, until } = getDateRange(rangeParam);

  // Coverage summary: how many sessions have exact attribution vs total
  const coverage = sqlite.prepare(`
    SELECT
      COUNT(*) as total_sessions,
      COUNT(CASE WHEN attribution_confidence = 'exact' THEN 1 END) as exact_sessions,
      COUNT(CASE WHEN attribution_confidence = 'swimlane' THEN 1 END) as swimlane_sessions
    FROM journey_sessions
    WHERE started_at >= ? AND started_at <= ?
  `).get(`${since}T00:00:00.000Z`, `${until}T23:59:59.999Z`) as {
    total_sessions: number;
    exact_sessions: number;
    swimlane_sessions: number;
  } | undefined;

  // UTM breakdown for exact-matched sessions with NeoDove outcomes
  const utmRows = sqlite.prepare(`
    SELECT
      COALESCE(js.utm_source, '(direct)') as utm_source,
      COALESCE(js.utm_medium, '(none)') as utm_medium,
      COALESCE(js.utm_campaign, '(not set)') as utm_campaign,
      COUNT(*) as sessions,
      COUNT(CASE WHEN nl.lead_tag = 'hot-lead' OR nl.lead_stage = 'Hot lead' THEN 1 END) as hot_leads,
      COUNT(CASE WHEN nl.lead_stage = 'CONVERTED' OR nl.lead_status = 'Converted' THEN 1 END) as converted,
      COALESCE(SUM(nl.deal_amount), 0) as revenue
    FROM journey_sessions js
    INNER JOIN neodove_leads nl ON nl.id = js.neodove_lead_id
    WHERE js.attribution_confidence = 'exact'
      AND js.started_at >= ?
      AND js.started_at <= ?
    GROUP BY utm_source, utm_medium, utm_campaign
    ORDER BY sessions DESC
    LIMIT 100
  `).all(`${since}T00:00:00.000Z`, `${until}T23:59:59.999Z`) as Array<{
    utm_source: string;
    utm_medium: string;
    utm_campaign: string;
    sessions: number;
    hot_leads: number;
    converted: number;
    revenue: number;
  }>;

  const totalSessions = coverage?.total_sessions ?? 0;
  const exactSessions = coverage?.exact_sessions ?? 0;
  const exactCoveragePct = totalSessions > 0
    ? Math.round((exactSessions / totalSessions) * 1000) / 10
    : 0;

  return c.json({
    range: { since, until },
    coverage: {
      totalSessions,
      exactSessions,
      swimlaneSessions: coverage?.swimlane_sessions ?? 0,
      exactCoveragePct,
      note: exactSessions === 0
        ? 'No exact-matched sessions yet. Deploy UTM-tagged tracking snippet and wait for NeoDove webhook ingestion.'
        : null,
    },
    rows: utmRows.map((r) => ({
      utmSource: r.utm_source,
      utmMedium: r.utm_medium,
      utmCampaign: r.utm_campaign,
      sessions: r.sessions,
      hotLeads: r.hot_leads,
      converted: r.converted,
      revenue: r.revenue,
      conversionRate: r.sessions > 0 ? Math.round((r.converted / r.sessions) * 1000) / 10 : 0,
    })),
  });
});
