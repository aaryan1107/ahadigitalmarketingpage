import { Hono } from 'hono';
import { sqlite } from '../db/connection.js';
import { getDateRange } from '../lib/date-utils.js';

export const campaignRoutes = new Hono();

campaignRoutes.get('/', (c) => {
  const range = c.req.query('range') || '30d';
  const { since, until } = getDateRange(range);

  const campaigns = sqlite.prepare(`
    SELECT
      mc.id, mc.name, mc.objective, mc.status, mc.effective_status,
      mc.swimlane, mc.daily_budget,
      COALESCE(SUM(mds.spend), 0) as spend,
      COALESCE(SUM(mds.impressions), 0) as impressions,
      COALESCE(SUM(mds.reach), 0) as reach,
      COALESCE(SUM(mds.clicks), 0) as clicks,
      COALESCE(SUM(mds.link_clicks), 0) as link_clicks,
      COALESCE(SUM(mds.leads), 0) as leads,
      COALESCE(SUM(mds.messaging_conversations), 0) as messaging_conversations,
      COALESCE(SUM(mds.video_views), 0) as video_views,
      CASE WHEN SUM(mds.impressions) > 0 THEN SUM(mds.clicks) * 100.0 / SUM(mds.impressions) ELSE 0 END as ctr,
      CASE WHEN SUM(mds.clicks) > 0 THEN SUM(mds.spend) / SUM(mds.clicks) ELSE 0 END as cpc,
      CASE WHEN SUM(mds.impressions) > 0 THEN SUM(mds.spend) * 1000.0 / SUM(mds.impressions) ELSE 0 END as cpm,
      CASE WHEN (SUM(mds.leads) + SUM(mds.messaging_conversations)) > 0
        THEN SUM(mds.spend) / (SUM(mds.leads) + SUM(mds.messaging_conversations))
        ELSE 0 END as cpr
    FROM meta_campaigns mc
    LEFT JOIN meta_daily_stats mds ON mc.id = mds.campaign_id AND mds.level = 'campaign'
      AND mds.date >= ? AND mds.date <= ?
    GROUP BY mc.id
    ORDER BY spend DESC
  `).all(since, until);

  return c.json({ range: { since, until }, campaigns });
});

// Campaign detail with adsets
campaignRoutes.get('/:id', (c) => {
  const campaignId = c.req.param('id');
  const range = c.req.query('range') || '30d';
  const { since, until } = getDateRange(range);

  const campaign = sqlite.prepare(`SELECT * FROM meta_campaigns WHERE id = ?`).get(campaignId);

  const adsets = sqlite.prepare(`
    SELECT
      ma.id, ma.name, ma.status, ma.effective_status, ma.daily_budget,
      COALESCE(SUM(mds.spend), 0) as spend,
      COALESCE(SUM(mds.impressions), 0) as impressions,
      COALESCE(SUM(mds.clicks), 0) as clicks,
      COALESCE(SUM(mds.leads), 0) as leads,
      COALESCE(SUM(mds.messaging_conversations), 0) as messaging_conversations
    FROM meta_adsets ma
    LEFT JOIN meta_daily_stats mds ON ma.id = mds.adset_id AND mds.level = 'adset'
      AND mds.date >= ? AND mds.date <= ?
    WHERE ma.campaign_id = ?
    GROUP BY ma.id
    ORDER BY spend DESC
  `).all(since, until, campaignId);

  const dailyTrend = sqlite.prepare(`
    SELECT date, spend, impressions, clicks, leads, messaging_conversations
    FROM meta_daily_stats
    WHERE campaign_id = ? AND level = 'campaign' AND date >= ? AND date <= ?
    ORDER BY date
  `).all(campaignId, since, until);

  return c.json({ campaign, adsets, dailyTrend, range: { since, until } });
});
