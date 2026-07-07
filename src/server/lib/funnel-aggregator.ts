import { db, sqlite } from '../db/connection.js';
import { funnelDaily } from '../db/schema.js';
import { SQL_GLOB_ISO_DATE, SQL_GLOB_ISO_DATETIME_PREFIX } from './date-utils.js';
import { NEODOVE_ANALYSIS_FLOOR } from './analysis-config.js';

/**
 * Rebuild the funnel_daily table from raw data tables.
 * This is a materialized view — destroyed and rebuilt on each refresh.
 */
export async function rebuildFunnelDaily(since?: string, until?: string): Promise<number> {
  // Clear existing data for the range (or all if no range)
  if (since && until) {
    sqlite.prepare(`DELETE FROM funnel_daily WHERE date >= ? AND date <= ?`).run(since, until);
  } else {
    sqlite.prepare(`DELETE FROM funnel_daily`).run();
  }

  // Build from meta_daily_stats + neodove_leads + ga4_daily
  // This uses raw SQL for the complex aggregation
  const dateFilter = since && until
    ? `AND mds.date GLOB '${SQL_GLOB_ISO_DATE}' AND mds.date >= '${since}' AND mds.date <= '${until}'`
    : `AND mds.date GLOB '${SQL_GLOB_ISO_DATE}'`;

  // COALESCE: disposition-report imports have no creation_date; fall back to last_call_date
  const neodoveDateExpr = `COALESCE(nl.creation_date, nl.last_call_date)`;
  const neodoveDateFilter = since && until
    ? `AND ${neodoveDateExpr} GLOB '${SQL_GLOB_ISO_DATETIME_PREFIX}' AND substr(${neodoveDateExpr}, 1, 10) >= '${since}' AND substr(${neodoveDateExpr}, 1, 10) <= '${until}'`
    : `AND ${neodoveDateExpr} GLOB '${SQL_GLOB_ISO_DATETIME_PREFIX}'`;

  // Step 1: Aggregate Meta spend by swimlane per day
  const metaByDay = sqlite.prepare(`
    SELECT
      mds.date,
      mc.swimlane,
      SUM(mds.spend) as spend,
      SUM(mds.impressions) as impressions,
      SUM(mds.clicks) as clicks,
      SUM(mds.link_clicks) as link_clicks,
      SUM(mds.leads) as leads,
      SUM(mds.messaging_conversations) as messaging_conversations
    FROM meta_daily_stats mds
    JOIN meta_campaigns mc ON mds.campaign_id = mc.id
    WHERE mds.level = 'campaign'
    ${dateFilter}
    GROUP BY mds.date, mc.swimlane
  `).all() as any[];

  // Step 2: Aggregate NeoDove leads by swimlane per day
  const neodoveByDay = sqlite.prepare(`
    SELECT
      substr(${neodoveDateExpr}, 1, 10) as date,
      nl.swimlane,
      COUNT(*) as leads_created,
      SUM(CASE WHEN nl.lead_status IN ('In-Progress', 'Lost') OR nl.lead_stage = 'Contacted' THEN 1 ELSE 0 END) as leads_contacted,
      SUM(CASE WHEN nl.lead_tag = 'hot-lead' OR nl.lead_stage = 'Hot lead' THEN 1 ELSE 0 END) as leads_hot,
      SUM(CASE WHEN nl.lead_stage = 'CONVERTED' OR nl.lead_status = 'Converted' THEN 1 ELSE 0 END) as leads_converted,
      SUM(CASE WHEN nl.lead_status = 'Lost' OR nl.lead_stage = 'LOST' THEN 1 ELSE 0 END) as leads_lost,
      SUM(COALESCE(nl.deal_amount, 0)) as revenue
    FROM neodove_leads nl
    WHERE nl.swimlane IS NOT NULL
      AND substr(${neodoveDateExpr}, 1, 10) >= '${NEODOVE_ANALYSIS_FLOOR}'
      AND ${neodoveDateExpr} IS NOT NULL
    ${neodoveDateFilter}
    GROUP BY substr(${neodoveDateExpr}, 1, 10), nl.swimlane
  `).all() as any[];

  // Step 3: GA4 sessions (if available)
  const ga4ByDay = sqlite.prepare(`
    SELECT
      date,
      SUM(sessions) as sessions,
      SUM(widget_starts) as widget_starts,
      SUM(widget_completions) as widget_completions
    FROM ga4_daily
    ${since && until ? `WHERE date GLOB '${SQL_GLOB_ISO_DATE}' AND date >= '${since}' AND date <= '${until}'` : `WHERE date GLOB '${SQL_GLOB_ISO_DATE}'`}
    GROUP BY date
  `).all() as any[];

  // Build lookup maps
  const ga4Map = new Map<string, any>();
  for (const row of ga4ByDay) {
    ga4Map.set(row.date, row);
  }

  const neodoveMap = new Map<string, any>();
  for (const row of neodoveByDay) {
    const key = `${row.date}|${row.swimlane}`;
    neodoveMap.set(key, row);
  }

  // Step 4: Merge and insert
  const insertStmt = sqlite.prepare(`
    INSERT OR REPLACE INTO funnel_daily (
      date, swimlane, spend, impressions, clicks,
      website_sessions, widget_starts, widget_completions,
      leads_created, leads_contacted, leads_hot, leads_converted, leads_lost,
      revenue, cost_per_lead, cost_per_qualified_lead, cost_per_sale
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let count = 0;

  // Per-swimlane rows from Meta data
  for (const meta of metaByDay) {
    const key = `${meta.date}|${meta.swimlane}`;
    const nd = neodoveMap.get(key) || {};
    const ga4 = ga4Map.get(meta.date) || {};

    const leadsCreated = nd.leads_created > 0
      ? nd.leads_created
      : (meta.messaging_conversations > 0 ? meta.messaging_conversations : (meta.leads || 0));
    const leadsHot = nd.leads_hot || 0;
    const leadsConverted = nd.leads_converted || 0;
    const spend = meta.spend || 0;

    const costPerLead = leadsCreated > 0 ? spend / leadsCreated : null;
    const qualified = leadsHot + leadsConverted;
    const costPerQualifiedLead = qualified > 0 ? spend / qualified : null;
    const costPerSale = leadsConverted > 0 ? spend / leadsConverted : null;

    insertStmt.run(
      meta.date,
      meta.swimlane,
      spend,
      meta.impressions || 0,
      meta.clicks || 0,
      ga4.sessions || 0,
      ga4.widget_starts || 0,
      ga4.widget_completions || 0,
      leadsCreated,
      nd.leads_contacted || 0,
      leadsHot,
      leadsConverted,
      nd.leads_lost || 0,
      nd.revenue || 0,
      costPerLead,
      costPerQualifiedLead,
      costPerSale,
    );
    count++;

    // Remove from neodove map so we can catch orphan neodove-only rows
    neodoveMap.delete(key);
  }

  // Neodove-only rows (leads without matching Meta spend)
  for (const [key, nd] of neodoveMap) {
    const [date, swimlane] = key.split('|');
    if (!date || !swimlane) continue;

    insertStmt.run(
      date,
      swimlane,
      0, 0, 0, 0, 0, 0,
      nd.leads_created || 0,
      nd.leads_contacted || 0,
      nd.leads_hot || 0,
      nd.leads_converted || 0,
      nd.leads_lost || 0,
      nd.revenue || 0,
      null, null, null,
    );
    count++;
  }

  // Build ALL swimlane totals per day
  sqlite.prepare(`
    INSERT OR REPLACE INTO funnel_daily (
      date, swimlane, spend, impressions, clicks,
      website_sessions, widget_starts, widget_completions,
      leads_created, leads_contacted, leads_hot, leads_converted, leads_lost,
      revenue, cost_per_lead, cost_per_qualified_lead, cost_per_sale
    )
    SELECT
      date, 'ALL',
      SUM(spend), SUM(impressions), SUM(clicks),
      SUM(website_sessions), SUM(widget_starts), SUM(widget_completions),
      SUM(leads_created), SUM(leads_contacted), SUM(leads_hot), SUM(leads_converted), SUM(leads_lost),
      SUM(revenue),
      CASE WHEN SUM(leads_created) > 0 THEN SUM(spend) / SUM(leads_created) ELSE NULL END,
      CASE WHEN (SUM(leads_hot) + SUM(leads_converted)) > 0 THEN SUM(spend) / (SUM(leads_hot) + SUM(leads_converted)) ELSE NULL END,
      CASE WHEN SUM(leads_converted) > 0 THEN SUM(spend) / SUM(leads_converted) ELSE NULL END
    FROM funnel_daily
    WHERE swimlane != 'ALL'
    GROUP BY date
  `).run();

  return count;
}
