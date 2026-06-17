import { Hono } from 'hono';
import { sqlite } from '../db/connection.js';
import { getDateRange, SQL_GLOB_ISO_DATE } from '../lib/date-utils.js';

export const budgetRoutes = new Hono();

budgetRoutes.get('/', (c) => {
  const range = c.req.query('range') || '30d';
  const { since, until } = getDateRange(range);

  // Spend by swimlane
  const allocation = sqlite.prepare(`
    SELECT
      swimlane,
      COALESCE(SUM(spend), 0) as spend,
      COALESCE(SUM(leads_created), 0) as leads,
      COALESCE(SUM(leads_hot), 0) as hot,
      COALESCE(SUM(leads_converted), 0) as converted,
      COALESCE(SUM(revenue), 0) as revenue
    FROM funnel_daily
    WHERE swimlane != 'ALL' AND date GLOB '${SQL_GLOB_ISO_DATE}' AND date >= ? AND date <= ?
    GROUP BY swimlane
    ORDER BY swimlane
  `).all(since, until) as any[];

  const totalSpend = allocation.reduce((s: number, r: any) => s + r.spend, 0);

  const efficiency = allocation.map((r: any) => {
    const qualified = (r.hot || 0) + (r.converted || 0);
    return {
      swimlane: r.swimlane,
      spend: r.spend,
      pct: totalSpend > 0 ? (r.spend / totalSpend * 100) : 0,
      leads: r.leads,
      cpl: r.leads > 0 ? r.spend / r.leads : 0,
      cpql: qualified > 0 ? r.spend / qualified : 0,
      cps: r.converted > 0 ? r.spend / r.converted : 0,
      qualified,
      converted: r.converted,
      revenue: r.revenue,
      roas: r.spend > 0 ? r.revenue / r.spend : 0,
    };
  });

  // Daily spend pacing
  const pacing = sqlite.prepare(`
    SELECT
      date,
      COALESCE(SUM(spend), 0) as spend
    FROM funnel_daily
    WHERE swimlane = 'ALL' AND date GLOB '${SQL_GLOB_ISO_DATE}' AND date >= ? AND date <= ?
    GROUP BY date
    ORDER BY date
  `).all(since, until) as any[];

  // Cumulative spend
  let cumulative = 0;
  const pacingWithCumulative = pacing.map((r: any) => {
    cumulative += r.spend;
    return { ...r, cumulative };
  });

  // Configured daily budgets
  const budgets = sqlite.prepare(`
    SELECT
      mc.swimlane,
      SUM(COALESCE(mc.daily_budget, 0)) / 100.0 as daily_budget_inr
    FROM meta_campaigns mc
    WHERE mc.effective_status = 'ACTIVE'
    GROUP BY mc.swimlane
    ORDER BY mc.swimlane
  `).all();

  // Recommendations
  const recommendations: string[] = [];
  for (const e of efficiency) {
    if (e.spend > 0 && e.leads === 0) {
      recommendations.push(`Swimlane ${e.swimlane}: spending INR ${Math.round(e.spend)} with zero leads — investigate or pause.`);
    }
    if (e.cpl > 0 && e.cpql > e.cpl * 5) {
      recommendations.push(`Swimlane ${e.swimlane}: CPQL (${Math.round(e.cpql)}) is 5x CPL (${Math.round(e.cpl)}) — lead quality issue.`);
    }
    if (e.pct > 40 && e.qualified === 0) {
      recommendations.push(`Swimlane ${e.swimlane}: consuming ${Math.round(e.pct)}% of budget with no qualified leads — reallocate.`);
    }
  }

  return c.json({
    range: { since, until },
    totalSpend,
    allocation: efficiency,
    pacing: pacingWithCumulative,
    budgets,
    recommendations,
  });
});

// Budget change history — returns one row per campaign per snapshot where the budget changed
budgetRoutes.get('/history', (c) => {
  // For each campaign, find snapshots where daily_budget or lifetime_budget differs from the prior snapshot
  const rows = sqlite.prepare(`
    WITH ranked AS (
      SELECT
        campaign_id,
        campaign_name,
        swimlane,
        effective_status,
        daily_budget,
        lifetime_budget,
        snapshotted_at,
        LAG(daily_budget)    OVER (PARTITION BY campaign_id ORDER BY snapshotted_at) as prev_daily_budget,
        LAG(lifetime_budget) OVER (PARTITION BY campaign_id ORDER BY snapshotted_at) as prev_lifetime_budget
      FROM campaign_budget_snapshots
    )
    SELECT
      campaign_id,
      campaign_name,
      swimlane,
      effective_status,
      daily_budget,
      lifetime_budget,
      prev_daily_budget,
      prev_lifetime_budget,
      snapshotted_at
    FROM ranked
    WHERE
      prev_daily_budget IS NULL OR
      prev_lifetime_budget IS NULL OR
      daily_budget != prev_daily_budget OR
      lifetime_budget != prev_lifetime_budget
    ORDER BY snapshotted_at DESC, campaign_name
  `).all() as any[];

  return c.json({ history: rows });
});
