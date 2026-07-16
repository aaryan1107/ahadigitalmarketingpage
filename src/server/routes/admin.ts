import { Hono } from 'hono';
import { rebuildFunnelDaily } from '../lib/funnel-aggregator.js';
import { sqlite } from '../db/connection.js';
import { getAllSourceFreshness, runMetaSync } from '../lib/meta-sync.js';
import { runNeodoveReconciliation } from '../lib/neodove-sync.js';

export const adminRoutes = new Hono();

async function runMetaRefresh(c: any, body: { since?: string; until?: string } = {}) {
  try {
    const since = body.since || c.req.query('since');
    const until = body.until || c.req.query('until');
    const result = await runMetaSync({ trigger: 'manual', since, until });

    return c.json({ success: true, ...result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ success: false, error: message }, 500);
  }
}

async function runFunnelRefresh(c: any) {
  try {
    const count = await rebuildFunnelDaily();
    return c.json({ success: true, rows: count });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ success: false, error: message }, 500);
  }
}

// Trigger Meta data refresh
adminRoutes.post('/refresh/meta', async (c) => {
  const body: { since?: string; until?: string } = await c.req.json<{ since?: string; until?: string }>().catch(() => ({}));
  return runMetaRefresh(c, body);
});

// Browser-friendly manual refresh: /api/admin/refresh/meta?since=2026-06-01&until=2026-07-16
adminRoutes.get('/refresh/meta', (c) => runMetaRefresh(c));

// Import NeoDove CSV
adminRoutes.post('/import/neodove', async (c) => {
  try {
    const body: { filePath?: string; directoryPath?: string } =
      await c.req.json<{ filePath?: string; directoryPath?: string }>().catch(() => ({}));
    const filePath = body.filePath;
    const directoryPath = body.directoryPath;
    const result = await runNeodoveReconciliation({ trigger: 'manual', filePath, directoryPath });

    return c.json({ success: true, ...result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ success: false, error: message }, 500);
  }
});

// Rebuild funnel aggregation
adminRoutes.post('/refresh/funnel', (c) => runFunnelRefresh(c));
adminRoutes.get('/refresh/funnel', (c) => runFunnelRefresh(c));

// Browser-friendly full dashboard refresh for Render:
// /api/admin/refresh/all?since=2026-06-01&until=2026-07-16
adminRoutes.get('/refresh/all', async (c) => {
  const metaResponse = await runMetaRefresh(c);
  if (metaResponse.status >= 400) return metaResponse;
  const funnelRows = await rebuildFunnelDaily();
  return c.json({ success: true, message: 'Meta sync and funnel rebuild completed', funnelRows });
});

// DB stats
adminRoutes.get('/stats', (c) => {
  const campaigns = (sqlite.prepare('SELECT COUNT(*) as c FROM meta_campaigns').get() as any).c;
  const adsets = (sqlite.prepare('SELECT COUNT(*) as c FROM meta_adsets').get() as any).c;
  const insights = (sqlite.prepare('SELECT COUNT(*) as c FROM meta_daily_stats').get() as any).c;
  const leads = (sqlite.prepare('SELECT COUNT(*) as c FROM neodove_leads').get() as any).c;
  const funnel = (sqlite.prepare('SELECT COUNT(*) as c FROM funnel_daily').get() as any).c;
  const webhooks = (sqlite.prepare('SELECT COUNT(*) as c FROM webhook_log').get() as any).c;

  const latestInsight = sqlite.prepare('SELECT MAX(date) as d FROM meta_daily_stats').get() as any;
  const latestLead = sqlite.prepare("SELECT MAX(creation_date) as d FROM neodove_leads WHERE creation_date GLOB '????-??-??*'").get() as any;
  const freshness = getAllSourceFreshness();

  return c.json({
    tables: { campaigns, adsets, insights, leads, funnel, webhooks },
    latest: {
      metaInsight: latestInsight?.d,
      neodoveLead: latestLead?.d,
    },
    freshness,
  });
});
