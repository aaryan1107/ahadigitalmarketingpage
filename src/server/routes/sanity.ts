/**
 * GET /api/sanity?range=30d
 *
 * Aggregated "Sanity View" — single endpoint that assembles data from all
 * major subsystems so the UI can render a health overview without N round-trips.
 *
 * Sections:
 *   1. freshness       — per-source sync status (meta, neodove, ga4, web-events)
 *   2. attribution     — exact coverage per swimlane, overall
 *   3. linkClickGap    — Meta link_clicks vs GA4 sessions (overall + per-campaign)
 *   4. ga4TopPages     — top 20 pages by pageviews with suspicious path flags
 *   5. ga4Sources      — top sessions sources/mediums
 *   6. leadSources     — NeoDove lead source classification breakdown
 *   7. funnelHealth    — funnel stage counts + drop-off % for the date range
 *   8. budgetPacing    — daily budget vs actual spend pacing for active campaigns
 *   9. recentSyncRuns  — last 20 sync_runs entries across all sources
 */

import { Hono } from 'hono';
import { sqlite } from '../db/connection.js';
import { getAllSourceFreshness } from '../lib/meta-sync.js';
import { getDateRange } from '../lib/date-utils.js';
import { ECOSYSTEM_PAGE_PREFIXES } from '../connectors/ga4.js';
import { NEODOVE_ANALYSIS_FLOOR } from '../lib/analysis-config.js';

export const sanityRoutes = new Hono();

const ecosystemExclude = ECOSYSTEM_PAGE_PREFIXES.map(() => `page_path NOT LIKE ?`).join(' AND ');

sanityRoutes.get('/', (c) => {
  const rangeParam = c.req.query('range') || '30d';
  const { since, until } = getDateRange(rangeParam);

  // ─── 1. Freshness ────────────────────────────────────────────────────────
  const freshness = getAllSourceFreshness();

  // ─── 2. Attribution coverage ─────────────────────────────────────────────
  const coverageRows = sqlite.prepare(`
    SELECT
      swimlane,
      COUNT(*) as total,
      COUNT(CASE WHEN attribution_confidence = 'exact' THEN 1 END) as exact_count
    FROM journey_sessions
    WHERE started_at >= ? AND started_at <= ?
    GROUP BY swimlane
  `).all(`${since}T00:00:00.000Z`, `${until}T23:59:59.999Z`) as Array<{
    swimlane: string | null;
    total: number;
    exact_count: number;
  }>;

  const totalSessions = coverageRows.reduce((s, r) => s + r.total, 0);
  const exactSessions = coverageRows.reduce((s, r) => s + r.exact_count, 0);
  const attribution = {
    totalSessions,
    exactSessions,
    exactCoveragePct: totalSessions > 0 ? Math.round((exactSessions / totalSessions) * 1000) / 10 : 0,
    bySwimlane: coverageRows.map((r) => ({
      swimlane: r.swimlane ?? '(none)',
      total: r.total,
      exactCount: r.exact_count,
      exactPct: r.total > 0 ? Math.round((r.exact_count / r.total) * 1000) / 10 : 0,
    })),
  };

  // ─── 3. Link-click gap ────────────────────────────────────────────────────
  const metaClickRows = sqlite.prepare(`
    SELECT
      mc.id AS campaign_id,
      mc.name AS campaign_name,
      mc.swimlane,
      SUM(mds.link_clicks) AS link_clicks,
      SUM(mds.spend) AS spend
    FROM meta_daily_stats mds
    JOIN meta_campaigns mc ON mc.id = mds.campaign_id
    WHERE mds.date >= ? AND mds.date <= ? AND mds.level = 'campaign'
    GROUP BY mc.id
    ORDER BY link_clicks DESC
    LIMIT 20
  `).all(since, until) as Array<{
    campaign_id: string;
    campaign_name: string;
    swimlane: string | null;
    link_clicks: number;
    spend: number;
  }>;

  const ga4SessionRows = sqlite.prepare(`
    SELECT campaign, SUM(sessions) AS sessions
    FROM ga4_daily
    WHERE date >= ? AND date <= ?
    GROUP BY campaign
  `).all(since, until) as Array<{ campaign: string; sessions: number }>;

  const ga4Map = new Map<string, number>();
  for (const r of ga4SessionRows) ga4Map.set(r.campaign, r.sessions);

  const totalLinkClicks = metaClickRows.reduce((s, r) => s + (r.link_clicks || 0), 0);
  const totalGA4Sessions = Array.from(ga4Map.values()).reduce((s, v) => s + v, 0);
  const linkClickGap = {
    totalLinkClicks,
    totalGA4Sessions,
    gapCount: totalLinkClicks - totalGA4Sessions,
    gapPct: totalLinkClicks > 0
      ? Math.round(((totalLinkClicks - totalGA4Sessions) / totalLinkClicks) * 1000) / 10
      : null,
    topCampaigns: metaClickRows.slice(0, 10).map((m) => {
      const ga4 = ga4Map.get(m.campaign_id) ?? null;
      return {
        campaignId: m.campaign_id,
        campaignName: m.campaign_name,
        swimlane: m.swimlane,
        linkClicks: m.link_clicks,
        ga4Sessions: ga4,
        gapPct: ga4 != null && m.link_clicks > 0
          ? Math.round(((m.link_clicks - ga4) / m.link_clicks) * 1000) / 10
          : null,
      };
    }),
  };

  // ─── 4. GA4 top pages (visitor conversion journey only) ───────────────────
  const prefixArgs = ECOSYSTEM_PAGE_PREFIXES.map((p) => `${p}%`);
  const pageRows = sqlite.prepare(`
    SELECT page_path, SUM(sessions) AS sessions, SUM(pageviews) AS pageviews
    FROM ga4_pages
    WHERE date >= ? AND date <= ?
      AND ${ecosystemExclude}
    GROUP BY page_path
    ORDER BY pageviews DESC
    LIMIT 20
  `).all(since, until, ...prefixArgs) as Array<{ page_path: string; sessions: number; pageviews: number }>;

  const ga4TopPages = pageRows.map((r) => ({
    pagePath: r.page_path,
    sessions: r.sessions,
    pageviews: r.pageviews,
  }));

  // ─── 5. GA4 sources ───────────────────────────────────────────────────────
  const sourceRows = sqlite.prepare(`
    SELECT source, medium, SUM(sessions) AS sessions, SUM(pageviews) AS pageviews
    FROM ga4_daily
    WHERE date >= ? AND date <= ?
    GROUP BY source, medium
    ORDER BY sessions DESC
    LIMIT 15
  `).all(since, until) as Array<{
    source: string;
    medium: string;
    sessions: number;
    pageviews: number;
  }>;

  const totalSourceSessions = sourceRows.reduce((s, r) => s + r.sessions, 0);
  const ga4Sources = sourceRows.map((r) => ({
    source: r.source,
    medium: r.medium,
    sessions: r.sessions,
    pageviews: r.pageviews,
    sessionShare: totalSourceSessions > 0
      ? Math.round((r.sessions / totalSourceSessions) * 1000) / 10
      : 0,
  }));

  // ─── 6. NeoDove lead sources ──────────────────────────────────────────────
  const ndDateExpr = `COALESCE(creation_date, last_call_date)`;
  const leadSourceRows = sqlite.prepare(`
    SELECT
      source_type,
      COUNT(*) as count,
      COUNT(CASE WHEN lead_tag = 'hot-lead' OR lead_stage = 'Hot lead' THEN 1 END) as hot,
      COUNT(CASE WHEN lead_stage = 'CONVERTED' OR lead_status = 'Converted' THEN 1 END) as converted
    FROM neodove_leads
    WHERE swimlane IS NOT NULL
      AND substr(${ndDateExpr}, 1, 10) >= '${NEODOVE_ANALYSIS_FLOOR}'
      AND ${ndDateExpr} IS NOT NULL
      AND substr(${ndDateExpr}, 1, 10) >= ?
      AND substr(${ndDateExpr}, 1, 10) <= ?
    GROUP BY source_type
    ORDER BY count DESC
  `).all(since, until) as Array<{
    source_type: string | null;
    count: number;
    hot: number;
    converted: number;
  }>;

  const totalLeads = leadSourceRows.reduce((s, r) => s + r.count, 0);
  const leadSources = leadSourceRows.map((r) => ({
    sourceType: r.source_type ?? '(none)',
    count: r.count,
    share: totalLeads > 0 ? Math.round((r.count / totalLeads) * 1000) / 10 : 0,
    hot: r.hot,
    converted: r.converted,
    convRate: r.count > 0 ? Math.round((r.converted / r.count) * 1000) / 10 : 0,
  }));

  // ─── 7. Funnel health ─────────────────────────────────────────────────────
  const funnelAgg = sqlite.prepare(`
    SELECT
      SUM(website_sessions) AS website_sessions,
      SUM(widget_starts) AS widget_starts,
      SUM(widget_completions) AS widget_completions,
      SUM(leads_created) AS leads_created,
      SUM(leads_contacted) AS leads_contacted,
      SUM(leads_hot) AS leads_hot,
      SUM(leads_converted) AS leads_converted
    FROM funnel_daily
    WHERE date >= ? AND date <= ?
  `).get(since, until) as {
    website_sessions: number;
    widget_starts: number;
    widget_completions: number;
    leads_created: number;
    leads_contacted: number;
    leads_hot: number;
    leads_converted: number;
  } | undefined;

  const funnelStages = [
    { stageId: 'web.session', count: funnelAgg?.website_sessions ?? 0 },
    { stageId: 'widget.start', count: funnelAgg?.widget_starts ?? 0 },
    { stageId: 'widget.complete', count: funnelAgg?.widget_completions ?? 0 },
    { stageId: 'lead.created', count: funnelAgg?.leads_created ?? 0 },
    { stageId: 'lead.contacted', count: funnelAgg?.leads_contacted ?? 0 },
    { stageId: 'lead.hot', count: funnelAgg?.leads_hot ?? 0 },
    { stageId: 'lead.converted', count: funnelAgg?.leads_converted ?? 0 },
  ];

  const funnelHealth = funnelStages.map((r, i) => {
    const prev = i > 0 ? funnelStages[i - 1] : null;
    const dropoffPct = prev && prev.count > 0
      ? Math.round(((prev.count - r.count) / prev.count) * 1000) / 10
      : null;
    return { stageId: r.stageId, sessions: r.count, dropoffFromPrevPct: dropoffPct };
  });

  // ─── 8. Budget pacing ─────────────────────────────────────────────────────
  const dayCount = Math.max(
    1,
    Math.round((new Date(until).getTime() - new Date(since).getTime()) / 86400000) + 1
  );
  const budgetRows = sqlite.prepare(`
    SELECT
      mc.id,
      mc.name,
      mc.swimlane,
      mc.daily_budget,
      COALESCE(SUM(mds.spend), 0) AS actual_spend
    FROM meta_campaigns mc
    LEFT JOIN meta_daily_stats mds
      ON mds.campaign_id = mc.id
      AND mds.level = 'campaign'
      AND mds.date >= ?
      AND mds.date <= ?
    WHERE mc.effective_status = 'ACTIVE'
    GROUP BY mc.id
    ORDER BY actual_spend DESC
    LIMIT 20
  `).all(since, until) as Array<{
    id: string;
    name: string;
    swimlane: string | null;
    daily_budget: number | null;
    actual_spend: number;
  }>;

  const budgetPacing = budgetRows.map((r) => {
    const expectedSpend = r.daily_budget != null ? r.daily_budget * dayCount : null;
    const pacingPct = expectedSpend && expectedSpend > 0
      ? Math.round((r.actual_spend / expectedSpend) * 1000) / 10
      : null;
    return {
      campaignId: r.id,
      campaignName: r.name,
      swimlane: r.swimlane,
      dailyBudget: r.daily_budget,
      expectedSpend,
      actualSpend: r.actual_spend,
      pacingPct,
      pacingStatus: pacingPct == null ? 'unknown'
        : pacingPct < 70 ? 'under'
        : pacingPct > 120 ? 'over'
        : 'on-track',
    };
  });

  // ─── 9. Recent sync runs ──────────────────────────────────────────────────
  const recentRuns = sqlite.prepare(`
    SELECT id, source, trigger, status, started_at, finished_at,
           range_since, range_until, row_counts_json, error_summary
    FROM sync_runs
    ORDER BY started_at DESC
    LIMIT 20
  `).all() as Array<{
    id: number;
    source: string;
    trigger: string;
    status: string;
    started_at: string;
    finished_at: string | null;
    range_since: string | null;
    range_until: string | null;
    row_counts_json: string | null;
    error_summary: string | null;
  }>;

  // ─── 11. TOFU Quality Audit ──────────────────────────────────────────────
  // Per-campaign: sessions, weighted bounce rate, weighted avg duration, spend, cost per quality session.
  // Quality session: bounce_rate < 0.80 AND avg_session_duration >= 10s
  const tofuRows = sqlite.prepare(`
    SELECT
      g.campaign AS campaign_id,
      mc.name AS campaign_name,
      SUM(g.sessions) AS sessions,
      SUM(g.bounce_rate * g.sessions) AS bounce_weight,
      SUM(g.avg_session_duration * g.sessions) AS duration_weight,
      SUM(g.sessions * CASE WHEN g.bounce_rate < 0.80 AND g.avg_session_duration >= 10 THEN 1 ELSE 0 END) AS quality_sessions,
      COALESCE(SUM(mds.spend), 0) AS spend_cents
    FROM ga4_daily g
    LEFT JOIN meta_campaigns mc ON mc.id = CAST(g.campaign AS TEXT)
    LEFT JOIN meta_daily_stats mds
      ON CAST(mds.campaign_id AS TEXT) = CAST(g.campaign AS TEXT)
      AND mds.date >= ? AND mds.date <= ? AND mds.level = 'campaign'
    WHERE g.date >= ? AND g.date <= ? AND g.sessions > 0
    GROUP BY g.campaign
    ORDER BY sessions DESC
    LIMIT 20
  `).all(since, until, since, until) as Array<{
    campaign_id: string;
    campaign_name: string | null;
    sessions: number;
    bounce_weight: number;
    duration_weight: number;
    quality_sessions: number;
    spend_cents: number;
  }>;

  const tofuQuality = tofuRows.map((r) => {
    const bouncePct = r.sessions > 0 ? Math.round((r.bounce_weight / r.sessions) * 1000) / 10 : 0;
    const durationSec = r.sessions > 0 ? Math.round(r.duration_weight / r.sessions * 10) / 10 : 0;
    const costPerQuality = r.quality_sessions > 0
      ? Math.round(r.spend_cents / r.quality_sessions) / 100  // rupees
      : null;
    return {
      campaignId: r.campaign_id,
      campaignName: r.campaign_name ?? r.campaign_id,
      sessions: r.sessions,
      bouncePct,
      durationSec,
      qualitySessions: r.quality_sessions,
      spendRupees: Math.round(r.spend_cents / 100),
      costPerQualitySession: costPerQuality,
      highBounce: bouncePct > 80,
      shortSession: durationSec < 10,
    };
  });

  // ─── 12. Event Taxonomy Anomalies ────────────────────────────────────────
  // Detect funnel stages where a later stage has more volume than an earlier one.
  const ga4SessionTotal = (sqlite.prepare(
    `SELECT COALESCE(SUM(sessions), 0) AS n FROM ga4_daily WHERE date >= ? AND date <= ?`
  ).get(since, until) as { n: number }).n;

  const ga4PageviewTotal = (sqlite.prepare(
    `SELECT COALESCE(SUM(pageviews), 0) AS n FROM ga4_daily WHERE date >= ? AND date <= ?`
  ).get(since, until) as { n: number }).n;

  const webEventCounts = sqlite.prepare(`
    SELECT event_type, SUM(count) AS n FROM website_events_daily
    WHERE date >= ? AND date <= ?
    GROUP BY event_type
  `).all(since, until) as Array<{ event_type: string; n: number }>;
  const webMap = new Map<string, number>();
  for (const r of webEventCounts) webMap.set(r.event_type, r.n);

  const ctaClickTotal = webMap.get('insight_button_click') ?? 0;
  const widgetOpenTotal = webMap.get('check_compatibility_click') ?? 0;
  const callbackStartTotal = webMap.get('connect_with_aha_dost_click') ?? 0;

  const funnelForAnomaly = (sqlite.prepare(
    `SELECT COALESCE(SUM(widget_completions), 0) AS wc, COALESCE(SUM(leads_created), 0) AS lc
     FROM funnel_daily WHERE date >= ? AND date <= ?`
  ).get(since, until) as { wc: number; lc: number });
  const widgetCompleteTotal = funnelForAnomaly.wc;

  // Ordered funnel stages for anomaly comparison (stages that should decrease)
  const orderedStages: Array<{ id: string; label: string; count: number; note?: string }> = [
    { id: 'web.session', label: 'GA4 Sessions', count: ga4SessionTotal },
    { id: 'web.product_view', label: 'GA4 Pageviews', count: ga4PageviewTotal,
      note: 'Pageviews naturally exceed sessions (multiple views per session)' },
    { id: 'web.cta_click', label: 'CTA Clicks', count: ctaClickTotal },
    { id: 'web.widget_open', label: 'Widget Opens', count: widgetOpenTotal },
    { id: 'web.callback_start', label: 'Callback Starts', count: callbackStartTotal },
    { id: 'web.widget_complete', label: 'Widget Completions', count: widgetCompleteTotal },
  ];

  type AnomalyEntry = {
    earlierStageId: string;
    earlierLabel: string;
    earlierCount: number;
    laterStageId: string;
    laterLabel: string;
    laterCount: number;
    ratio: number;
    note: string | null;
  };
  const anomalies: AnomalyEntry[] = [];
  for (let i = 0; i < orderedStages.length - 1; i++) {
    const prev = orderedStages[i];
    const next = orderedStages[i + 1];
    if (prev.count > 0 && next.count > prev.count) {
      const ratio = Math.round((next.count / prev.count) * 10) / 10;
      anomalies.push({
        earlierStageId: prev.id,
        earlierLabel: prev.label,
        earlierCount: prev.count,
        laterStageId: next.id,
        laterLabel: next.label,
        laterCount: next.count,
        ratio,
        note: next.note ?? null,
      });
    }
  }

  const eventAnomalies = {
    anomalies,
    stages: orderedStages.map((s) => ({ id: s.id, label: s.label, count: s.count })),
  };

  // ─── 13. CRM Outreach Health ─────────────────────────────────────────────
  // Floor-scoped (NEODOVE_ANALYSIS_FLOOR). Metrics: % leads ever called, avg hours to first call.
  const crmFloor = NEODOVE_ANALYSIS_FLOOR;

  const crmOverall = sqlite.prepare(`
    SELECT
      COUNT(*) AS total,
      COUNT(CASE WHEN call_attempt_count >= 1 THEN 1 END) AS called,
      AVG(CASE
        WHEN first_call_attempt IS NOT NULL AND first_call_attempt != ''
             AND creation_date IS NOT NULL AND creation_date != ''
        THEN (julianday(first_call_attempt) - julianday(creation_date)) * 24
      END) AS avg_hours_to_first_call
    FROM neodove_leads
    WHERE swimlane IS NOT NULL AND date(creation_date) >= ?
  `).get(crmFloor) as {
    total: number;
    called: number;
    avg_hours_to_first_call: number | null;
  };

  const crmWeeklyRows = sqlite.prepare(`
    SELECT
      strftime('%Y-W%W', creation_date) AS week,
      MIN(date(creation_date)) AS week_start,
      COUNT(*) AS total,
      COUNT(CASE WHEN call_attempt_count >= 1 THEN 1 END) AS called
    FROM neodove_leads
    WHERE swimlane IS NOT NULL AND date(creation_date) >= ?
    GROUP BY week
    ORDER BY week
  `).all(crmFloor) as Array<{
    week: string;
    week_start: string;
    total: number;
    called: number;
  }>;

  const crmOutreachHealth = {
    totalLeads: crmOverall.total,
    calledLeads: crmOverall.called,
    neverCalledPct: crmOverall.total > 0
      ? Math.round(((crmOverall.total - crmOverall.called) / crmOverall.total) * 1000) / 10
      : 0,
    avgHoursToFirstCall: crmOverall.avg_hours_to_first_call != null
      ? Math.round(crmOverall.avg_hours_to_first_call * 10) / 10
      : null,
    byWeek: crmWeeklyRows.map((r) => ({
      week: r.week,
      weekStart: r.week_start,
      total: r.total,
      called: r.called,
      calledPct: r.total > 0 ? Math.round((r.called / r.total) * 1000) / 10 : 0,
    })),
  };

  // ─── 14. Sales Person Efficiency ─────────────────────────────────────────
  const salesRows = sqlite.prepare(`
    SELECT
      assigned_to,
      COUNT(*) AS leads,
      COUNT(CASE WHEN lead_stage = 'Hot lead' THEN 1 END) AS hot,
      COUNT(CASE WHEN lead_stage = 'CONVERTED' THEN 1 END) AS converted,
      AVG(CASE
        WHEN first_call_attempt IS NOT NULL AND first_call_attempt != ''
             AND creation_date IS NOT NULL AND creation_date != ''
        THEN (julianday(first_call_attempt) - julianday(creation_date)) * 24
      END) AS avg_hours_to_first_call
    FROM neodove_leads
    WHERE swimlane IS NOT NULL AND date(creation_date) >= ?
      AND assigned_to IS NOT NULL AND assigned_to != ''
    GROUP BY assigned_to
    ORDER BY leads DESC
    LIMIT 20
  `).all(crmFloor) as Array<{
    assigned_to: string;
    leads: number;
    hot: number;
    converted: number;
    avg_hours_to_first_call: number | null;
  }>;

  const salesPersonEfficiency = salesRows.map((r) => ({
    assignee: r.assigned_to,
    leads: r.leads,
    hot: r.hot,
    hotPct: r.leads > 0 ? Math.round((r.hot / r.leads) * 1000) / 10 : 0,
    converted: r.converted,
    convPct: r.leads > 0 ? Math.round((r.converted / r.leads) * 1000) / 10 : 0,
    avgHoursToFirstCall: r.avg_hours_to_first_call != null
      ? Math.round(r.avg_hours_to_first_call * 10) / 10
      : null,
  }));

  // ─── 10. Naming & UTM Compliance ─────────────────────────────────────────
  // Meta campaign naming: are active campaigns following the AHA_ prefix convention?
  const activeCampaigns = sqlite.prepare(`
    SELECT id, name FROM meta_campaigns WHERE effective_status = 'ACTIVE'
  `).all() as Array<{ id: string; name: string }>;

  const totalActiveCampaigns = activeCampaigns.length;
  const ahaNamedCampaigns = activeCampaigns.filter(
    (c) => c.name.toUpperCase().startsWith('AHA_')
  );
  const campaignNamingPct = totalActiveCampaigns > 0
    ? Math.round((ahaNamedCampaigns.length / totalActiveCampaigns) * 1000) / 10
    : 0;

  // GA4 UTM compliance: % sessions with a human-readable utm_campaign.
  // GA4 special fallback values that indicate no UTM was set:
  const GA4_FALLBACK_CAMPAIGNS = new Set([
    '(not set)', '(direct)', '(organic)', '(referral)', '(none)',
  ]);
  const ga4UtmRows = sqlite.prepare(`
    SELECT campaign, SUM(sessions) AS sessions
    FROM ga4_daily
    WHERE date >= ? AND date <= ?
    GROUP BY campaign
  `).all(since, until) as Array<{ campaign: string; sessions: number }>;

  const totalUtmSessions = ga4UtmRows.reduce((s, r) => s + (r.sessions || 0), 0);
  // "Resolved" = not a fallback value AND not a bare numeric Meta campaign ID
  const resolvedUtmSessions = ga4UtmRows
    .filter((r) => {
      const c = (r.campaign || '').trim();
      return c.length > 0 && !GA4_FALLBACK_CAMPAIGNS.has(c) && !/^\d+$/.test(c);
    })
    .reduce((s, r) => s + (r.sessions || 0), 0);

  const utmCompliancePct = totalUtmSessions > 0
    ? Math.round((resolvedUtmSessions / totalUtmSessions) * 1000) / 10
    : 0;

  // Also compute Meta-paid specific compliance: sessions from ig|fb paid with resolved utm_campaign.
  // These are the sessions that originate from Meta ads — exactly where UTM tagging is required.
  const metaPaidUtmRows = sqlite.prepare(`
    SELECT campaign, SUM(sessions) AS sessions
    FROM ga4_daily
    WHERE date >= ? AND date <= ?
      AND medium = 'paid'
      AND source IN ('ig', 'fb', 'facebook', 'instagram')
    GROUP BY campaign
  `).all(since, until) as Array<{ campaign: string; sessions: number }>;

  const totalMetaPaidSessions = metaPaidUtmRows.reduce((s, r) => s + (r.sessions || 0), 0);
  const resolvedMetaPaidSessions = metaPaidUtmRows
    .filter((r) => {
      const c = (r.campaign || '').trim();
      return c.length > 0 && !GA4_FALLBACK_CAMPAIGNS.has(c) && !/^\d+$/.test(c);
    })
    .reduce((s, r) => s + (r.sessions || 0), 0);

  const metaUtmCompliancePct = totalMetaPaidSessions > 0
    ? Math.round((resolvedMetaPaidSessions / totalMetaPaidSessions) * 1000) / 10
    : 0;

  const namingCompliance = {
    meta: {
      totalActiveCampaigns,
      ahaNamedCount: ahaNamedCampaigns.length,
      compliancePct: campaignNamingPct,
      nonCompliantNames: activeCampaigns
        .filter((c) => !c.name.toUpperCase().startsWith('AHA_'))
        .map((c) => c.name),
    },
    utm: {
      // All sessions
      totalSessions: totalUtmSessions,
      resolvedSessions: resolvedUtmSessions,
      unresolvedSessions: totalUtmSessions - resolvedUtmSessions,
      compliancePct: utmCompliancePct,
      // Meta paid sessions specifically
      metaPaid: {
        totalSessions: totalMetaPaidSessions,
        resolvedSessions: resolvedMetaPaidSessions,
        compliancePct: metaUtmCompliancePct,
      },
      // Show warning whenever Meta paid UTM compliance is below 80%
      note: metaUtmCompliancePct < 80
        ? 'All Meta ad destination URLs must carry utm_source, utm_medium, and utm_campaign. Without UTMs, GA4 records the campaign as a numeric Meta ID and person-level attribution is impossible.'
        : null,
    },
  };

  return c.json({
    range: { since, until },
    generatedAt: new Date().toISOString(),
    freshness,
    attribution,
    linkClickGap,
    ga4TopPages,
    ga4Sources,
    leadSources,
    funnelHealth,
    budgetPacing,
    recentSyncRuns: recentRuns.map((r) => ({
      id: r.id,
      source: r.source,
      trigger: r.trigger,
      status: r.status,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      rangeSince: r.range_since,
      rangeUntil: r.range_until,
      rowCounts: r.row_counts_json ? JSON.parse(r.row_counts_json) : null,
      errorSummary: r.error_summary,
    })),
    namingCompliance,
    tofuQuality,
    eventAnomalies,
    crmOutreachHealth,
    salesPersonEfficiency,
  });
});
