/**
 * Seed script: initializes SQLite DB, imports existing Meta snapshot + NeoDove CSVs.
 * Run: npx tsx scripts/seed.ts
 */
import Database from 'better-sqlite3';
import Papa from 'papaparse';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Keep the seed target in sync with src/server/db/connection.ts so seeding on a
// host writes to the same (optionally persistent-disk) DB the server reads.
function resolveDbPath(): string {
  const explicit = process.env.DASHBOARD_DB_PATH?.trim();
  if (explicit) return path.resolve(explicit);
  const dir = process.env.DATA_DIR?.trim();
  if (dir) return path.resolve(dir, 'dashboard.db');
  return path.resolve(__dirname, '../data/dashboard.db');
}

const dbPath = resolveDbPath();

// Ensure data directory exists
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const sqlite = new Database(dbPath);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

console.log('Creating tables...');

sqlite.exec(`
  CREATE TABLE IF NOT EXISTS meta_campaigns (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    objective TEXT,
    status TEXT,
    effective_status TEXT,
    swimlane TEXT,
    daily_budget INTEGER,
    lifetime_budget INTEGER,
    created_at TEXT,
    updated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS meta_adsets (
    id TEXT PRIMARY KEY,
    campaign_id TEXT REFERENCES meta_campaigns(id),
    name TEXT NOT NULL,
    status TEXT,
    effective_status TEXT,
    daily_budget INTEGER,
    targeting_json TEXT,
    created_at TEXT
  );

  CREATE TABLE IF NOT EXISTS meta_daily_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id TEXT NOT NULL,
    campaign_name TEXT,
    adset_id TEXT,
    adset_name TEXT,
    ad_id TEXT,
    ad_name TEXT,
    date TEXT NOT NULL,
    spend REAL DEFAULT 0,
    impressions INTEGER DEFAULT 0,
    reach INTEGER DEFAULT 0,
    clicks INTEGER DEFAULT 0,
    link_clicks INTEGER DEFAULT 0,
    ctr REAL DEFAULT 0,
    cpc REAL DEFAULT 0,
    cpm REAL DEFAULT 0,
    leads INTEGER DEFAULT 0,
    messaging_conversations INTEGER DEFAULT 0,
    video_views INTEGER DEFAULT 0,
    frequency REAL DEFAULT 0,
    actions_json TEXT,
    level TEXT NOT NULL,
    fetched_at TEXT
  );

  CREATE UNIQUE INDEX IF NOT EXISTS meta_daily_stats_unique
    ON meta_daily_stats(campaign_id, adset_id, ad_id, date, level);

  CREATE TABLE IF NOT EXISTS neodove_leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_name TEXT,
    contact_number TEXT UNIQUE,
    contact_email TEXT,
    creation_date TEXT,
    first_call_attempt TEXT,
    lead_status TEXT,
    lead_stage TEXT,
    lead_tag TEXT,
    assigned_to TEXT,
    campaign_name TEXT,
    source_type TEXT,
    source_name TEXT,
    deal_amount REAL,
    call_attempt_count INTEGER DEFAULT 0,
    last_call_date TEXT,
    last_call_status TEXT,
    lead_closed_reason TEXT,
    call_not_connected_reason TEXT,
    next_followup_date TEXT,
    dispose_remarks TEXT,
    car_brand TEXT,
    car_name TEXT,
    car_variant TEXT,
    transmission TEXT,
    fuel_type TEXT,
    make_year TEXT,
    swimlane TEXT,
    created_at TEXT,
    updated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS ga4_daily (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    sessions INTEGER DEFAULT 0,
    pageviews INTEGER DEFAULT 0,
    users INTEGER DEFAULT 0,
    new_users INTEGER DEFAULT 0,
    bounce_rate REAL,
    avg_session_duration REAL,
    widget_starts INTEGER DEFAULT 0,
    widget_completions INTEGER DEFAULT 0,
    compatibility_checks INTEGER DEFAULT 0,
    source TEXT,
    medium TEXT,
    campaign TEXT,
    fetched_at TEXT
  );

  CREATE UNIQUE INDEX IF NOT EXISTS ga4_daily_unique
    ON ga4_daily(date, source, medium, campaign);

  CREATE TABLE IF NOT EXISTS funnel_daily (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    swimlane TEXT NOT NULL,
    spend REAL DEFAULT 0,
    impressions INTEGER DEFAULT 0,
    clicks INTEGER DEFAULT 0,
    website_sessions INTEGER DEFAULT 0,
    widget_starts INTEGER DEFAULT 0,
    widget_completions INTEGER DEFAULT 0,
    leads_created INTEGER DEFAULT 0,
    leads_contacted INTEGER DEFAULT 0,
    leads_hot INTEGER DEFAULT 0,
    leads_converted INTEGER DEFAULT 0,
    leads_lost INTEGER DEFAULT 0,
    revenue REAL DEFAULT 0,
    cost_per_lead REAL,
    cost_per_qualified_lead REAL,
    cost_per_sale REAL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS funnel_daily_unique
    ON funnel_daily(date, swimlane);

  CREATE TABLE IF NOT EXISTS swimlane_overrides (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_type TEXT NOT NULL,
    match_value TEXT NOT NULL,
    swimlane TEXT NOT NULL,
    created_at TEXT
  );

  CREATE TABLE IF NOT EXISTS webhook_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT,
    payload TEXT,
    received_at TEXT,
    processed INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS sync_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    trigger TEXT NOT NULL,
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    range_since TEXT,
    range_until TEXT,
    row_counts_json TEXT,
    error_summary TEXT
  );

  CREATE INDEX IF NOT EXISTS sync_runs_source_started_idx
    ON sync_runs(source, started_at DESC);

  CREATE INDEX IF NOT EXISTS sync_runs_source_status_idx
    ON sync_runs(source, status);

  CREATE TABLE IF NOT EXISTS source_freshness (
    source TEXT PRIMARY KEY,
    last_attempted_at TEXT,
    last_succeeded_at TEXT,
    status TEXT,
    last_error_summary TEXT,
    last_row_counts_json TEXT,
    last_range_since TEXT,
    last_range_until TEXT,
    updated_at TEXT
  );
`);

console.log('Tables created.');

// --- Seed Meta campaigns from snapshot ---
const snapshotPath = path.resolve(
  process.env.HOME || '',
  'projects/openclaw-marketing-team/output/meta-ads/account-audit/meta-account-readonly-snapshot-act_1764423887408134.json'
);

function classifyMetaCampaign(name: string, objective: string): string {
  const n = name.toLowerCase();
  const obj = (objective || '').toUpperCase();

  if (n.startsWith('aha_')) {
    const parts = n.split('_');
    const funnel = parts[1];
    if (funnel === 'tofu') return 'A';
    if (funnel === 'mofu') return 'B';
    if (funnel === 'bofu') return 'C';
    if (funnel === 'rescue') return 'D';
  }

  if (n.includes('awareness')) return 'A';
  if (n.includes('traffic') && !n.includes('retarget') && !n.includes('lookalike')) return 'A';
  if (n.includes('retarget') || n.includes('lookalike')) return 'B';
  if (n.includes('custom audience')) return 'B';
  if (n.includes('reactivat') || n.includes('rescue')) return 'D';
  if (n.includes('whatsapp') || n.includes('wa lead') || n.includes('messaging')) return 'C';

  if (obj === 'OUTCOME_AWARENESS') return 'A';
  if (obj === 'OUTCOME_TRAFFIC') return 'A';
  if (obj === 'OUTCOME_ENGAGEMENT') return 'B';
  if (obj === 'OUTCOME_LEADS') return 'C';
  if (obj === 'OUTCOME_SALES') return 'C';
  if (obj === 'POST_ENGAGEMENT') return 'B';
  if (obj === 'LINK_CLICKS') return 'A';

  return 'A';
}

if (fs.existsSync(snapshotPath)) {
  console.log('Seeding Meta campaigns from snapshot...');
  const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf-8'));
  const now = new Date().toISOString();

  const insertCampaign = sqlite.prepare(`
    INSERT OR REPLACE INTO meta_campaigns (id, name, objective, status, effective_status, swimlane, daily_budget, lifetime_budget, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertAdset = sqlite.prepare(`
    INSERT OR REPLACE INTO meta_adsets (id, campaign_id, name, status, effective_status, daily_budget, targeting_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const c of snapshot.campaigns || []) {
    const swimlane = classifyMetaCampaign(c.name, c.objective);
    insertCampaign.run(
      c.id, c.name, c.objective, c.status, c.effective_status,
      swimlane,
      c.daily_budget ? parseInt(c.daily_budget) : null,
      c.lifetime_budget ? parseInt(c.lifetime_budget) : null,
      c.created_time, now
    );
  }
  console.log(`  Imported ${snapshot.campaigns?.length || 0} campaigns`);

  for (const a of snapshot.adsets || []) {
    insertAdset.run(
      a.id, a.campaign_id, a.name, a.status, a.effective_status,
      a.daily_budget ? parseInt(a.daily_budget) : null,
      a.targeting ? JSON.stringify(a.targeting) : null,
      a.start_time
    );
  }
  console.log(`  Imported ${snapshot.adsets?.length || 0} adsets`);

  // Seed insights from snapshot if available
  const insightRows = snapshot.insights || snapshot.insights_last_30d || [];
  if (insightRows.length > 0) {
    sqlite.exec(`DELETE FROM meta_daily_stats`);
    const insertInsight = sqlite.prepare(`
      INSERT OR REPLACE INTO meta_daily_stats (
        campaign_id, campaign_name, adset_id, ad_id, date, spend, impressions, reach, clicks,
        link_clicks, ctr, cpc, cpm, leads, messaging_conversations, level, fetched_at
      ) VALUES (?, ?, '', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'campaign', ?)
    `);

    for (const ins of insightRows) {
      insertInsight.run(
        ins.campaign_id, ins.campaign_name, ins.date_start,
        parseFloat(ins.spend) || 0,
        parseInt(ins.impressions) || 0,
        parseInt(ins.reach) || 0,
        parseInt(ins.clicks) || 0,
        0, // link_clicks
        parseFloat(ins.ctr) || 0,
        parseFloat(ins.cpc) || 0,
        parseFloat(ins.cpm) || 0,
        0, 0, now
      );
    }
    console.log(`  Imported ${insightRows.length} insight rows`);
  }
} else {
  console.log(`Meta snapshot not found at ${snapshotPath}, skipping.`);
}

// --- Seed NeoDove leads from CSVs ---
const csvDir = path.resolve(
  process.env.HOME || '',
  'projects/openclaw-marketing-team/output/meta-ads/account-audit'
);

function classifyNeodoveLead(campaignName: string, sourceType: string): string {
  const c = (campaignName || '').toLowerCase();
  const s = (sourceType || '').toLowerCase();

  if (c.includes('wa api incoming')) return 'C';
  if (c.includes('reqcallbk') || c.includes('callback')) return 'B';
  if (c.includes('vehcompatenquiry') || c.includes('compatib')) return 'B';
  if (c.includes('aha home') || c.includes('ahahome')) return 'B';
  if (c.includes('zoho')) return 'B';
  if (c.includes('fluent form') || c.includes('website')) return 'A';
  if (s === 'walk_in_lead') return 'C';
  if (c.includes('offline')) return 'C';
  if (s === 'move_lead') return 'D';
  return 'C';
}

const csvFiles = ['neodove_1.csv', 'neodove_2.csv', 'neodove_3.csv', 'neodove_4.csv'];
let totalLeads = 0;

const insertLead = sqlite.prepare(`
  INSERT OR REPLACE INTO neodove_leads (
    contact_name, contact_number, contact_email, creation_date, first_call_attempt,
    lead_status, lead_stage, lead_tag, assigned_to, campaign_name,
    source_type, source_name, deal_amount, call_attempt_count,
    last_call_date, last_call_status, lead_closed_reason, call_not_connected_reason,
    next_followup_date, dispose_remarks,
    car_brand, car_name, car_variant, transmission, fuel_type, make_year,
    swimlane, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

sqlite.exec(`DELETE FROM neodove_leads`);

for (const csvFile of csvFiles) {
  const csvPath = path.join(csvDir, csvFile);
  if (!fs.existsSync(csvPath)) {
    console.log(`  ${csvFile} not found, skipping.`);
    continue;
  }

  console.log(`Seeding from ${csvFile}...`);
  const content = fs.readFileSync(csvPath, 'utf-8');
  const parsed = Papa.parse<Record<string, string>>(content, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (header) => header.trim(),
  });

  let fileCount = 0;
  const now = new Date().toISOString();

  for (const row of parsed.data) {
    const get = (field: string): string => (row[field] || '').trim();
    const number = get('contact_number');
    if (!number) continue;

    const campaignName = get('campaign_name');
    const sourceType = get('source_type');
    const swimlane = classifyNeodoveLead(campaignName, sourceType);

    try {
      insertLead.run(
        get('contact_name') || null,
        number,
        get('contact_email') || null,
        get('creation_date') || null,
        get('first_call_attempt') || null,
        get('lead_status') || null,
        get('lead_stage') || null,
        get('lead_tag') || null,
        get('assigned_to') || null,
        campaignName || null,
        sourceType || null,
        get('source_name') || null,
        get('deal_amount') ? parseFloat(get('deal_amount')) || null : null,
        get('call_attempt_count') ? parseInt(get('call_attempt_count')) || 0 : 0,
        get('last_call_date') || null,
        get('last_call_status') || null,
        get('lead_closed_reason') || null,
        get('call_not_connected_reason') || null,
        get('next_followup_date') || null,
        get('dispose_remarks') || null,
        get('Brand - CCP') || null,
        get('Car Name - CCP') || null,
        get('Car Variant - CCP') || null,
        get('Transmission - CCP') || null,
        get('Fuel Type - CCP') || null,
        get('Make Year - CCP') || null,
        swimlane,
        now, now
      );
      fileCount++;
    } catch {
      // Skip errors
    }
  }

  console.log(`  Imported ${fileCount} leads from ${csvFile}`);
  totalLeads += fileCount;
}

console.log(`\nTotal leads imported: ${totalLeads}`);

// --- Build funnel aggregation ---
console.log('Building funnel aggregation...');

sqlite.exec(`DELETE FROM funnel_daily`);

sqlite.exec(`
  INSERT OR REPLACE INTO funnel_daily (
    date, swimlane, spend, impressions, clicks,
    website_sessions, widget_starts, widget_completions,
    leads_created, leads_contacted, leads_hot, leads_converted, leads_lost,
    revenue, cost_per_lead, cost_per_qualified_lead, cost_per_sale
  )
  SELECT
    substr(nl.creation_date, 1, 10) as date,
    nl.swimlane,
    0, 0, 0, 0, 0, 0,
    COUNT(*) as leads_created,
    SUM(CASE WHEN nl.lead_status IN ('In-Progress', 'Lost') THEN 1 ELSE 0 END) as leads_contacted,
    SUM(CASE WHEN nl.lead_tag = 'hot-lead' THEN 1 ELSE 0 END) as leads_hot,
    SUM(CASE WHEN nl.lead_stage = 'CONVERTED' THEN 1 ELSE 0 END) as leads_converted,
    SUM(CASE WHEN nl.lead_status = 'Lost' OR nl.lead_stage = 'LOST' THEN 1 ELSE 0 END) as leads_lost,
    SUM(COALESCE(nl.deal_amount, 0)) as revenue,
    NULL, NULL, NULL
  FROM neodove_leads nl
  WHERE nl.creation_date GLOB '????-??-??*'
  GROUP BY substr(nl.creation_date, 1, 10), nl.swimlane
`);

// ALL totals
sqlite.exec(`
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
`);

const funnelCount = sqlite.prepare('SELECT COUNT(*) as c FROM funnel_daily').get() as any;
console.log(`Funnel aggregation: ${funnelCount.c} rows`);

// Summary
const campCount = sqlite.prepare('SELECT COUNT(*) as c FROM meta_campaigns').get() as any;
const leadCount = sqlite.prepare('SELECT COUNT(*) as c FROM neodove_leads').get() as any;
console.log(`\nSeed complete: ${campCount.c} campaigns, ${leadCount.c} leads, ${funnelCount.c} funnel rows`);

sqlite.close();
