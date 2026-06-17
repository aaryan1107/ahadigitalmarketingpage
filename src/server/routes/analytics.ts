import { Hono } from 'hono';
import { getDateRange } from '../lib/date-utils.js';
import { queryGA4Sources, queryGA4Pages } from '../connectors/ga4.js';
import { sqlite } from '../db/connection.js';

export const analyticsRoutes = new Hono();

/**
 * GET /api/analytics/ga4-sources?range=30d
 *
 * Sessions, bounce_rate, avg_session_duration, pages_per_session broken down by
 * source / medium / campaign (with Meta campaign name resolution for numeric IDs).
 */
analyticsRoutes.get('/ga4-sources', (c) => {
  const range = c.req.query('range') || '30d';
  const { since, until } = getDateRange(range);
  const rows = queryGA4Sources(since, until);

  const total = rows.reduce((s, r) => s + (r.sessions || 0), 0);

  return c.json({
    range,
    since,
    until,
    totalSessions: total,
    rows: rows.map((r) => ({
      source: r.source,
      medium: r.medium,
      campaignRaw: r.campaign_raw,
      campaignName: r.campaign_name,
      sessions: r.sessions,
      pageviews: r.pageviews,
      sessionShare: total > 0 ? Math.round((r.sessions / total) * 1000) / 10 : 0,
      bounceRate: r.bounce_rate != null ? Math.round(r.bounce_rate * 1000) / 10 : null,
      avgSessionDuration: r.avg_session_duration != null ? Math.round(r.avg_session_duration) : null,
      pagesPerSession: r.pages_per_session != null ? Math.round(r.pages_per_session * 100) / 100 : null,
    })),
  });
});

/**
 * GET /api/analytics/ga4-pages?range=30d
 *
 * Sessions and pageviews broken down by page_path (top 100).
 */
analyticsRoutes.get('/ga4-pages', (c) => {
  const range = c.req.query('range') || '30d';
  const { since, until } = getDateRange(range);
  const rows = queryGA4Pages(since, until);

  const totalPageviews = rows.reduce((s, r) => s + (r.pageviews || 0), 0);

  return c.json({
    range,
    since,
    until,
    totalPageviews,
    rows: rows.map((r) => ({
      pagePath: r.page_path,
      sessions: r.sessions,
      pageviews: r.pageviews,
      pageviewShare: totalPageviews > 0 ? Math.round((r.pageviews / totalPageviews) * 1000) / 10 : 0,
    })),
  });
});

/**
 * GET /api/analytics/link-click-gap?range=30d
 *
 * Per-campaign: Meta link_clicks vs GA4 sessions, % gap.
 * Joins on numeric campaign ID. Evidence of 43% overall gap (22,676 → 12,904).
 */
analyticsRoutes.get('/link-click-gap', (c) => {
  const range = c.req.query('range') || '30d';
  const { since, until } = getDateRange(range);

  // Meta link clicks per campaign
  const metaRows = sqlite.prepare(`
    SELECT
      mc.id AS campaign_id,
      mc.name AS campaign_name,
      mc.swimlane,
      SUM(mds.link_clicks) AS link_clicks,
      SUM(mds.spend) AS spend
    FROM meta_daily_stats mds
    JOIN meta_campaigns mc ON mc.id = mds.campaign_id
    WHERE mds.date >= ? AND mds.date <= ?
    GROUP BY mc.id
    ORDER BY link_clicks DESC
  `).all(since, until) as Array<{
    campaign_id: string;
    campaign_name: string;
    swimlane: string;
    link_clicks: number;
    spend: number;
  }>;

  // GA4 sessions per campaign (numeric campaign ID in ga4_daily.campaign)
  const ga4Rows = sqlite.prepare(`
    SELECT campaign, SUM(sessions) AS sessions
    FROM ga4_daily
    WHERE date >= ? AND date <= ?
    GROUP BY campaign
  `).all(since, until) as Array<{ campaign: string; sessions: number }>;

  const ga4Map = new Map<string, number>();
  for (const r of ga4Rows) ga4Map.set(r.campaign, r.sessions);

  // Total-level gap
  const totalLinkClicks = metaRows.reduce((s, r) => s + (r.link_clicks || 0), 0);
  const totalGA4Sessions = Array.from(ga4Map.values()).reduce((s, v) => s + v, 0);
  const overallGapPct = totalLinkClicks > 0
    ? Math.round(((totalLinkClicks - totalGA4Sessions) / totalLinkClicks) * 1000) / 10
    : null;

  const campaigns = metaRows.map((m) => {
    const ga4Sessions = ga4Map.get(m.campaign_id) ?? null;
    const gapCount = ga4Sessions != null ? m.link_clicks - ga4Sessions : null;
    const gapPct = gapCount != null && m.link_clicks > 0
      ? Math.round((gapCount / m.link_clicks) * 1000) / 10
      : null;
    return {
      campaignId: m.campaign_id,
      campaignName: m.campaign_name,
      swimlane: m.swimlane,
      linkClicks: m.link_clicks,
      ga4Sessions,
      gapCount,
      gapPct,
      spend: Math.round(m.spend / 100),
    };
  });

  return c.json({
    range,
    since,
    until,
    summary: {
      totalLinkClicks,
      totalGA4Sessions,
      overallGapCount: totalLinkClicks - totalGA4Sessions,
      overallGapPct,
    },
    campaigns,
    note: 'Gap exists because Meta counts all ad link clicks; GA4 only counts sessions where the page loaded and the GA4 tag fired. UTMs not set on Meta ads — campaign-level join uses numeric Meta campaign ID.',
  });
});
