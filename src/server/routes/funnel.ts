import { Hono } from 'hono';
import { sqlite } from '../db/connection.js';
import { getDateRange, SQL_GLOB_ISO_DATE } from '../lib/date-utils.js';

export const funnelRoutes = new Hono();

funnelRoutes.get('/', (c) => {
  const range = c.req.query('range') || '30d';
  const { since, until } = getDateRange(range);

  // Aggregated funnel totals by swimlane
  const bySwimline = sqlite.prepare(`
    SELECT
      swimlane,
      COALESCE(SUM(spend), 0) as spend,
      COALESCE(SUM(impressions), 0) as impressions,
      COALESCE(SUM(clicks), 0) as clicks,
      COALESCE(SUM(website_sessions), 0) as website_sessions,
      COALESCE(SUM(widget_starts), 0) as widget_starts,
      COALESCE(SUM(widget_completions), 0) as widget_completions,
      COALESCE(SUM(leads_created), 0) as leads_created,
      COALESCE(SUM(leads_contacted), 0) as leads_contacted,
      COALESCE(SUM(leads_hot), 0) as leads_hot,
      COALESCE(SUM(leads_converted), 0) as leads_converted,
      COALESCE(SUM(leads_lost), 0) as leads_lost,
      COALESCE(SUM(revenue), 0) as revenue
    FROM funnel_daily
    WHERE date GLOB '${SQL_GLOB_ISO_DATE}' AND date >= ? AND date <= ?
    GROUP BY swimlane
    ORDER BY CASE swimlane WHEN 'ALL' THEN 0 WHEN 'A' THEN 1 WHEN 'B' THEN 2 WHEN 'C' THEN 3 WHEN 'D' THEN 4 END
  `).all(since, until) as any[];

  // Build funnel stages for the ALL row
  const all = bySwimline.find((r: any) => r.swimlane === 'ALL') || {};

  const stages = [
    { name: 'Spend', value: all.spend || 0, unit: 'INR' },
    { name: 'Impressions', value: all.impressions || 0 },
    { name: 'Clicks', value: all.clicks || 0 },
    { name: 'Website Sessions', value: all.website_sessions || 0 },
    { name: 'Widget Starts', value: all.widget_starts || 0 },
    { name: 'Leads Created', value: all.leads_created || 0 },
    { name: 'Contacted', value: all.leads_contacted || 0 },
    { name: 'Hot Leads', value: all.leads_hot || 0 },
    { name: 'Converted', value: all.leads_converted || 0 },
    { name: 'Revenue', value: all.revenue || 0, unit: 'INR' },
  ];

  // Add drop-off and cost-per
  for (let i = 1; i < stages.length; i++) {
    const prev = stages[i - 1].value;
    const curr = stages[i].value;
    (stages[i] as any).dropOff = prev > 0 ? ((prev - curr) / prev * 100) : 0;
    (stages[i] as any).costPer = curr > 0 && all.spend > 0 ? all.spend / curr : 0;
  }

  // Conversion rate heatmap: swimlane x stage
  const heatmap = bySwimline
    .filter((r: any) => r.swimlane !== 'ALL')
    .map((r: any) => ({
      swimlane: r.swimlane,
      clickRate: r.impressions > 0 ? (r.clicks / r.impressions * 100) : 0,
      leadRate: r.clicks > 0 ? (r.leads_created / r.clicks * 100) : 0,
      contactRate: r.leads_created > 0 ? (r.leads_contacted / r.leads_created * 100) : 0,
      hotRate: r.leads_contacted > 0 ? (r.leads_hot / r.leads_contacted * 100) : 0,
      conversionRate: r.leads_hot > 0 ? (r.leads_converted / r.leads_hot * 100) : 0,
      overallRate: r.leads_created > 0 ? (r.leads_converted / r.leads_created * 100) : 0,
    }));

  return c.json({
    range: { since, until },
    stages,
    bySwimline,
    heatmap,
  });
});
