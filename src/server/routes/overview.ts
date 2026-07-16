import { Hono } from 'hono';
import { sqlite } from '../db/connection.js';
import { getDateRange, SQL_GLOB_ISO_DATE, SQL_GLOB_ISO_DATETIME_PREFIX } from '../lib/date-utils.js';
import { getSourceFreshness } from '../lib/meta-sync.js';
import { getNeodoveFreshness } from '../lib/neodove-sync.js';
import { NEODOVE_FLOOR_SQL } from '../lib/analysis-config.js';

export const overviewRoutes = new Hono();

overviewRoutes.get('/', (c) => {
  const range = c.req.query('range') || '30d';
  const { since, until } = getDateRange(range);

  // Get previous period for delta calculation
  const days = Math.round((new Date(until).getTime() - new Date(since).getTime()) / (86400000)) || 30;
  const prevUntil = since;
  const prevSince = new Date(new Date(since).getTime() - days * 86400000).toISOString().slice(0, 10);

  // Current period KPIs from funnel_daily (ALL swimlane)
  const current = sqlite.prepare(`
    SELECT
      COALESCE(SUM(spend), 0) as total_spend,
      COALESCE(SUM(impressions), 0) as total_impressions,
      COALESCE(SUM(clicks), 0) as total_clicks,
      COALESCE(SUM(leads_created), 0) as total_leads,
      COALESCE(SUM(leads_contacted), 0) as total_contacted,
      COALESCE(SUM(leads_hot), 0) as total_hot,
      COALESCE(SUM(leads_converted), 0) as total_converted,
      COALESCE(SUM(leads_lost), 0) as total_lost,
      COALESCE(SUM(revenue), 0) as total_revenue
    FROM funnel_daily
    WHERE swimlane = 'ALL' AND date GLOB '${SQL_GLOB_ISO_DATE}' AND date >= ? AND date <= ?
  `).get(since, until) as any;

  // Previous period
  const previous = sqlite.prepare(`
    SELECT
      COALESCE(SUM(spend), 0) as total_spend,
      COALESCE(SUM(leads_created), 0) as total_leads,
      COALESCE(SUM(leads_hot), 0) as total_hot,
      COALESCE(SUM(leads_converted), 0) as total_converted,
      COALESCE(SUM(revenue), 0) as total_revenue
    FROM funnel_daily
    WHERE swimlane = 'ALL' AND date GLOB '${SQL_GLOB_ISO_DATE}' AND date >= ? AND date < ?
  `).get(prevSince, prevUntil) as any;

  const qualified = (current.total_hot || 0) + (current.total_converted || 0);
  const prevQualified = (previous.total_hot || 0) + (previous.total_converted || 0);

  const kpis = {
    totalSpend: current.total_spend,
    totalLeads: current.total_leads,
    costPerLead: current.total_leads > 0 ? current.total_spend / current.total_leads : 0,
    qualifiedLeads: qualified,
    costPerQualifiedLead: qualified > 0 ? current.total_spend / qualified : 0,
    revenue: current.total_revenue,
    totalImpressions: current.total_impressions,
    totalClicks: current.total_clicks,
    totalContacted: current.total_contacted,
    totalLost: current.total_lost,
    deltas: {
      spend: previous.total_spend > 0 ? ((current.total_spend - previous.total_spend) / previous.total_spend) * 100 : 0,
      leads: previous.total_leads > 0 ? ((current.total_leads - previous.total_leads) / previous.total_leads) * 100 : 0,
      qualified: prevQualified > 0 ? ((qualified - prevQualified) / prevQualified) * 100 : 0,
      revenue: previous.total_revenue > 0 ? ((current.total_revenue - previous.total_revenue) / previous.total_revenue) * 100 : 0,
    },
  };

  // Swimlane summary
  const swimlanes = sqlite.prepare(`
    SELECT
      swimlane,
      COALESCE(SUM(spend), 0) as spend,
      COALESCE(SUM(leads_created), 0) as leads,
      COALESCE(SUM(leads_hot), 0) as hot,
      COALESCE(SUM(leads_converted), 0) as converted,
      COALESCE(SUM(leads_lost), 0) as lost,
      COALESCE(SUM(revenue), 0) as revenue
    FROM funnel_daily
    WHERE swimlane != 'ALL' AND date GLOB '${SQL_GLOB_ISO_DATE}' AND date >= ? AND date <= ?
    GROUP BY swimlane
    ORDER BY swimlane
  `).all(since, until);

  // Daily rows plus cumulative fields for the headline trend chart.
  const dailyTrend = sqlite.prepare(`
    SELECT
      date,
      COALESCE(SUM(spend), 0) as spend,
      COALESCE(SUM(impressions), 0) as impressions,
      COALESCE(SUM(clicks), 0) as clicks,
      COALESCE(SUM(leads_created), 0) as leads,
      COALESCE(SUM(leads_hot), 0) as hot,
      COALESCE(SUM(leads_converted), 0) as converted
    FROM funnel_daily
    WHERE swimlane = 'ALL' AND date GLOB '${SQL_GLOB_ISO_DATE}' AND date >= ? AND date <= ?
    GROUP BY date
    ORDER BY date
  `).all(since, until) as Array<{
    date: string;
    spend: number;
    impressions: number;
    clicks: number;
    leads: number;
    hot: number;
    converted: number;
  }>;

  let cumulativeSpend = 0;
  let cumulativeImpressions = 0;
  let cumulativeClicks = 0;
  let cumulativeLeads = 0;
  let cumulativeHot = 0;
  let cumulativeConverted = 0;
  const trend = dailyTrend.map((row) => {
    cumulativeSpend += row.spend || 0;
    cumulativeImpressions += row.impressions || 0;
    cumulativeClicks += row.clicks || 0;
    cumulativeLeads += row.leads || 0;
    cumulativeHot += row.hot || 0;
    cumulativeConverted += row.converted || 0;
    return {
      ...row,
      cumulativeSpend,
      cumulativeImpressions,
      cumulativeClicks,
      cumulativeLeads,
      cumulativeHot,
      cumulativeConverted,
    };
  });

  // Lead status distribution (for stacked bar)
  const statusDist = sqlite.prepare(`
    SELECT
      lead_status,
      COUNT(*) as count
    FROM neodove_leads
    WHERE swimlane IS NOT NULL
      AND ${NEODOVE_FLOOR_SQL}
      AND creation_date IS NOT NULL
      AND creation_date GLOB '${SQL_GLOB_ISO_DATETIME_PREFIX}'
      AND substr(creation_date, 1, 10) >= ? AND substr(creation_date, 1, 10) <= ?
    GROUP BY lead_status
  `).all(since, until);

  // Traffic quality from GA4
  const trafficQuality = sqlite.prepare(`
    SELECT
      CASE WHEN medium = 'paid' THEN 'paid' ELSE 'organic' END as channel,
      SUM(sessions) as sessions,
      ROUND(AVG(CASE WHEN bounce_rate > 0 THEN bounce_rate END) * 100, 1) as bounce_pct,
      ROUND(AVG(CASE WHEN avg_session_duration > 0 THEN avg_session_duration END), 1) as avg_duration_sec
    FROM ga4_daily
    WHERE date >= ? AND date <= ?
    GROUP BY CASE WHEN medium = 'paid' THEN 'paid' ELSE 'organic' END
    ORDER BY SUM(sessions) DESC
  `).all(since, until) as Array<{ channel: string; sessions: number; bounce_pct: number; avg_duration_sec: number }>;

  const overallQuality = sqlite.prepare(`
    SELECT
      SUM(sessions) as sessions,
      ROUND(AVG(CASE WHEN bounce_rate > 0 THEN bounce_rate END) * 100, 1) as bounce_pct,
      ROUND(AVG(CASE WHEN avg_session_duration > 0 THEN avg_session_duration END), 1) as avg_duration_sec
    FROM ga4_daily
    WHERE date >= ? AND date <= ?
  `).get(since, until) as { sessions: number; bounce_pct: number; avg_duration_sec: number } | undefined;

  const metaFreshness = getSourceFreshness('meta');
  const latestMetaDate = sqlite.prepare(`SELECT MAX(date) as d FROM meta_daily_stats`).get() as { d?: string | null };
  const neodoveFreshness = getNeodoveFreshness();
  const latestNeodoveDate = sqlite.prepare(`
    SELECT MAX(substr(creation_date, 1, 10)) as d
    FROM neodove_leads
    WHERE creation_date GLOB '${SQL_GLOB_ISO_DATETIME_PREFIX}'
  `).get() as { d?: string | null };

  return c.json({
    range: { since, until },
    kpis,
    swimlanes,
    trend,
    statusDistribution: statusDist,
    trafficQuality: {
      overall: overallQuality || null,
      byChannel: trafficQuality,
    },
    freshness: {
      meta: {
        ...(metaFreshness || {}),
        latestDataDate: latestMetaDate?.d || null,
      },
      neodove: {
        ...(neodoveFreshness || {}),
        latestLeadDate: latestNeodoveDate?.d || null,
      },
    },
  });
});
