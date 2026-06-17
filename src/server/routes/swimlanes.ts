import { Hono } from 'hono';
import { sqlite } from '../db/connection.js';
import { getDateRange, SQL_GLOB_ISO_DATE, SQL_GLOB_ISO_DATETIME_PREFIX } from '../lib/date-utils.js';

export const swimlaneRoutes = new Hono();

// All swimlanes summary
swimlaneRoutes.get('/', (c) => {
  const range = c.req.query('range') || '30d';
  const { since, until } = getDateRange(range);

  const swimlanes = sqlite.prepare(`
    SELECT
      swimlane,
      COALESCE(SUM(spend), 0) as spend,
      COALESCE(SUM(leads_created), 0) as leads_created,
      COALESCE(SUM(leads_contacted), 0) as leads_contacted,
      COALESCE(SUM(leads_hot), 0) as leads_hot,
      COALESCE(SUM(leads_converted), 0) as leads_converted,
      COALESCE(SUM(leads_lost), 0) as leads_lost,
      COALESCE(SUM(revenue), 0) as revenue
    FROM funnel_daily
    WHERE swimlane != 'ALL' AND date GLOB '${SQL_GLOB_ISO_DATE}' AND date >= ? AND date <= ?
    GROUP BY swimlane
    ORDER BY swimlane
  `).all(since, until);

  // Traffic quality per swimlane (join GA4 campaign → meta_campaigns.swimlane)
  const engagementBySwimlane = sqlite.prepare(`
    SELECT
      mc.swimlane,
      SUM(g.sessions) as sessions,
      ROUND(AVG(CASE WHEN g.bounce_rate > 0 THEN g.bounce_rate END) * 100, 1) as bounce_pct,
      ROUND(AVG(CASE WHEN g.avg_session_duration > 0 THEN g.avg_session_duration END), 1) as avg_duration_sec
    FROM ga4_daily g
    LEFT JOIN meta_campaigns mc ON g.campaign = mc.id OR g.campaign = mc.name
    WHERE g.date >= ? AND g.date <= ? AND g.medium = 'paid' AND mc.swimlane IS NOT NULL
    GROUP BY mc.swimlane
    ORDER BY mc.swimlane
  `).all(since, until) as Array<{ swimlane: string; sessions: number; bounce_pct: number; avg_duration_sec: number }>;

  const engagementMap: Record<string, any> = {};
  for (const e of engagementBySwimlane) engagementMap[e.swimlane] = e;

  // Merge engagement into swimlanes
  const enriched = (swimlanes as any[]).map((sl: any) => ({
    ...sl,
    engagement: engagementMap[sl.swimlane] || null,
  }));

  return c.json({ range: { since, until }, swimlanes: enriched });
});

// Single swimlane detail
swimlaneRoutes.get('/:id', (c) => {
  const swimlane = c.req.param('id').toUpperCase();
  const range = c.req.query('range') || '30d';
  const { since, until } = getDateRange(range);

  // KPIs
  const kpis = sqlite.prepare(`
    SELECT
      COALESCE(SUM(spend), 0) as spend,
      COALESCE(SUM(leads_created), 0) as leads_created,
      COALESCE(SUM(leads_contacted), 0) as leads_contacted,
      COALESCE(SUM(leads_hot), 0) as leads_hot,
      COALESCE(SUM(leads_converted), 0) as leads_converted,
      COALESCE(SUM(leads_lost), 0) as leads_lost,
      COALESCE(SUM(revenue), 0) as revenue
    FROM funnel_daily
    WHERE swimlane = ? AND date GLOB '${SQL_GLOB_ISO_DATE}' AND date >= ? AND date <= ?
  `).get(swimlane, since, until) as any;

  // Campaigns in this swimlane
  const campaigns = sqlite.prepare(`
    SELECT
      mc.id, mc.name, mc.objective, mc.status, mc.effective_status,
      mc.daily_budget,
      COALESCE(SUM(mds.spend), 0) as spend,
      COALESCE(SUM(mds.impressions), 0) as impressions,
      COALESCE(SUM(mds.clicks), 0) as clicks,
      COALESCE(SUM(mds.leads), 0) as leads,
      COALESCE(SUM(mds.messaging_conversations), 0) as messaging_conversations
    FROM meta_campaigns mc
    LEFT JOIN meta_daily_stats mds ON mc.id = mds.campaign_id AND mds.level = 'campaign'
      AND mds.date >= ? AND mds.date <= ?
    WHERE mc.swimlane = ?
    GROUP BY mc.id
    ORDER BY spend DESC
  `).all(since, until, swimlane);

  // Daily trend for this swimlane
  const trend = sqlite.prepare(`
    SELECT
      date,
      COALESCE(spend, 0) as spend,
      COALESCE(leads_created, 0) as leads,
      COALESCE(leads_hot, 0) as hot,
      COALESCE(leads_converted, 0) as converted
    FROM funnel_daily
    WHERE swimlane = ? AND date GLOB '${SQL_GLOB_ISO_DATE}' AND date >= ? AND date <= ?
    ORDER BY date
  `).all(swimlane, since, until);

  // Lead source breakdown
  const leadSources = sqlite.prepare(`
    SELECT
      campaign_name,
      COUNT(*) as count,
      SUM(CASE WHEN lead_status = 'In-Progress' THEN 1 ELSE 0 END) as in_progress,
      SUM(CASE WHEN lead_tag = 'hot-lead' THEN 1 ELSE 0 END) as hot,
      SUM(CASE WHEN lead_status = 'Lost' THEN 1 ELSE 0 END) as lost
    FROM neodove_leads
    WHERE swimlane = ?
      AND creation_date IS NOT NULL
      AND creation_date GLOB '${SQL_GLOB_ISO_DATETIME_PREFIX}'
      AND substr(creation_date, 1, 10) >= ? AND substr(creation_date, 1, 10) <= ?
    GROUP BY campaign_name
    ORDER BY count DESC
  `).all(swimlane, since, until);

  return c.json({
    swimlane,
    range: { since, until },
    kpis,
    campaigns,
    trend,
    leadSources,
  });
});
