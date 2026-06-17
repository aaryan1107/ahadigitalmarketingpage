import { sqlite } from './connection.js';

export function ensureRuntimeSchema(): void {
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

    CREATE TABLE IF NOT EXISTS campaign_budget_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id TEXT NOT NULL,
      campaign_name TEXT,
      swimlane TEXT,
      effective_status TEXT,
      daily_budget INTEGER,
      lifetime_budget INTEGER,
      snapshotted_at TEXT NOT NULL,
      sync_run_id INTEGER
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

    CREATE TABLE IF NOT EXISTS path_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT NOT NULL,
      path_type TEXT,
      session_id TEXT,
      campaign_id TEXT,
      campaign_name TEXT,
      swimlane TEXT,
      source TEXT NOT NULL,
      event_date TEXT NOT NULL,
      event_ts TEXT,
      page_path TEXT,
      step_id TEXT,
      properties_json TEXT,
      created_at TEXT
    );

    CREATE INDEX IF NOT EXISTS path_events_event_date_idx
      ON path_events(event_date DESC);

    CREATE INDEX IF NOT EXISTS path_events_event_id_date_idx
      ON path_events(event_id, event_date DESC);

    CREATE INDEX IF NOT EXISTS path_events_swimlane_date_idx
      ON path_events(swimlane, event_date DESC);

    CREATE TABLE IF NOT EXISTS journey_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL UNIQUE,
      path_type TEXT,
      first_touch_source TEXT,
      last_touch_source TEXT,
      landing_page TEXT,
      exit_stage_id TEXT,
      campaign_id TEXT,
      swimlane TEXT,
      utm_source TEXT,
      utm_medium TEXT,
      utm_campaign TEXT,
      utm_content TEXT,
      started_at TEXT,
      last_seen_at TEXT,
      converted INTEGER DEFAULT 0,
      neodove_lead_id INTEGER,
      created_at TEXT
    );

    CREATE INDEX IF NOT EXISTS journey_sessions_campaign_idx
      ON journey_sessions(campaign_id);

    CREATE INDEX IF NOT EXISTS journey_sessions_swimlane_idx
      ON journey_sessions(swimlane);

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

    CREATE INDEX IF NOT EXISTS ga4_daily_date_idx
      ON ga4_daily(date DESC);

    CREATE TABLE IF NOT EXISTS website_events_daily (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      site TEXT NOT NULL,
      date TEXT NOT NULL,
      event_type TEXT NOT NULL,
      count INTEGER DEFAULT 0,
      fetched_at TEXT
    );

    CREATE UNIQUE INDEX IF NOT EXISTS website_events_daily_unique
      ON website_events_daily(site, date, event_type);

    CREATE INDEX IF NOT EXISTS website_events_daily_date_idx
      ON website_events_daily(site, date DESC);

    CREATE TABLE IF NOT EXISTS ga4_pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      page_path TEXT NOT NULL,
      sessions INTEGER DEFAULT 0,
      pageviews INTEGER DEFAULT 0,
      fetched_at TEXT
    );

    CREATE UNIQUE INDEX IF NOT EXISTS ga4_pages_unique
      ON ga4_pages(date, page_path);

    CREATE INDEX IF NOT EXISTS ga4_pages_date_idx
      ON ga4_pages(date DESC);
  `);

  // Migrations: add columns that may not exist in older DB instances
  addColumnIfMissing('journey_sessions', 'contact_number', 'TEXT');
  addColumnIfMissing('journey_sessions', 'neodove_lead_id', 'INTEGER');
  addColumnIfMissing('journey_sessions', 'attribution_confidence', 'TEXT DEFAULT \'swimlane\'');
}

function addColumnIfMissing(table: string, column: string, colDef: string): void {
  const cols = sqlite
    .prepare(`PRAGMA table_info(${table})`)
    .all() as Array<{ name: string }>;
  if (!cols.find((c) => c.name === column)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${colDef}`);
  }
}
