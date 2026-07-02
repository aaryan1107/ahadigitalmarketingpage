import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { ensureRuntimeSchema } from './db/bootstrap.js';

// Load .env
import { config } from 'dotenv';
config();
ensureRuntimeSchema();

const { overviewRoutes } = await import('./routes/overview.js');
const { funnelRoutes } = await import('./routes/funnel.js');
const { swimlaneRoutes } = await import('./routes/swimlanes.js');
const { leadRoutes } = await import('./routes/leads.js');
const { budgetRoutes } = await import('./routes/budget.js');
const { campaignRoutes } = await import('./routes/campaigns.js');
const { pathRoutes } = await import('./routes/path.js');
const { trackRoutes } = await import('./routes/track.js');
const { attributionRoutes } = await import('./routes/attribution.js');
const { analyticsRoutes } = await import('./routes/analytics.js');
const { sanityRoutes } = await import('./routes/sanity.js');
const { adminRoutes } = await import('./routes/admin.js');
const { webhookRoutes } = await import('./routes/webhooks.js');
const { ensureDashboardTunnel } = await import('./lib/dashboard-tunnel.js');
const { startMetaSyncScheduler } = await import('./lib/meta-sync.js');
const { startNeodoveSyncScheduler } = await import('./lib/neodove-sync.js');
const { startGA4SyncScheduler } = await import('./lib/ga4-sync.js');
const { startWebEventsSyncScheduler } = await import('./lib/website-events-sync.js');

const app = new Hono();

app.use('/*', cors());

// Health check
app.get('/api/health', (c) => c.json({ status: 'ok', timestamp: new Date().toISOString() }));

// Mount routes
app.route('/api/overview', overviewRoutes);
app.route('/api/funnel', funnelRoutes);
app.route('/api/swimlanes', swimlaneRoutes);
app.route('/api/leads', leadRoutes);
app.route('/api/budget', budgetRoutes);
app.route('/api/campaigns', campaignRoutes);
app.route('/api/admin', adminRoutes);
app.route('/api/source-ingress', webhookRoutes);
app.route('/api/path', pathRoutes);
app.route('/api/track', trackRoutes);
app.route('/api/attribution', attributionRoutes);
app.route('/api/analytics', analyticsRoutes);
app.route('/api/sanity', sanityRoutes);

// Production: serve the built React dashboard from the same Node service as the API.
// Vite dev still handles the UI locally via npm run dev:ui.
app.use('/assets/*', serveStatic({ root: './dist/ui' }));
app.get('*', serveStatic({ path: './dist/ui/index.html' }));

const port = parseInt(process.env.PORT || '3200');
console.log(`Aha Marketing Dashboard API starting on port ${port}...`);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`API running at http://localhost:${info.port}`);
  void ensureDashboardTunnel();
  startMetaSyncScheduler();
  startNeodoveSyncScheduler();
  startGA4SyncScheduler();
  startWebEventsSyncScheduler();
});
