import cron from 'node-cron';
import { refreshMetaData } from '../connectors/meta.js';
import { sqlite } from '../db/connection.js';
import { formatDate, nowIST, parseDateSafe } from './date-utils.js';
import { rebuildFunnelDaily } from './funnel-aggregator.js';

type SyncStatus = 'running' | 'success' | 'failed';
type SyncTrigger = 'manual' | 'scheduled';

interface SyncRunRow {
  id: number;
  started_at: string;
}

interface SourceFreshnessRow {
  source: string;
  last_attempted_at: string | null;
  last_succeeded_at: string | null;
  status: string | null;
  last_error_summary: string | null;
  last_row_counts_json: string | null;
  last_range_since: string | null;
  last_range_until: string | null;
  updated_at: string | null;
}

export interface MetaRowCounts {
  campaigns: number;
  adsets: number;
  campaignInsights: number;
  adsetInsights: number;
  funnelRows: number;
}

export interface SourceFreshnessRecord {
  source: string;
  lastAttemptedAt: string | null;
  lastSucceededAt: string | null;
  status: string | null;
  lastErrorSummary: string | null;
  lastRowCounts: MetaRowCounts | null;
  lastRangeSince: string | null;
  lastRangeUntil: string | null;
  updatedAt: string | null;
}

export interface MetaSyncResult extends MetaRowCounts {
  since: string;
  until: string;
  syncRunId: number;
  sourceFreshness: SourceFreshnessRecord;
}

let metaSyncTask: ReturnType<typeof cron.schedule> | null = null;

function resolveMetaSyncRange(since?: string, until?: string): { since: string; until: string } {
  const now = nowIST();
  return {
    since: since || formatDate(new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)),
    until: until || formatDate(now),
  };
}

function mapFreshnessRow(row: SourceFreshnessRow | undefined): SourceFreshnessRecord | null {
  if (!row) {
    return null;
  }

  let lastRowCounts: MetaRowCounts | null = null;
  if (row.last_row_counts_json) {
    try {
      lastRowCounts = JSON.parse(row.last_row_counts_json) as MetaRowCounts;
    } catch {
      lastRowCounts = null;
    }
  }

  return {
    source: row.source,
    lastAttemptedAt: row.last_attempted_at,
    lastSucceededAt: row.last_succeeded_at,
    status: row.status,
    lastErrorSummary: row.last_error_summary,
    lastRowCounts,
    lastRangeSince: row.last_range_since,
    lastRangeUntil: row.last_range_until,
    updatedAt: row.updated_at,
  };
}

function readFreshnessRow(source: string): SourceFreshnessRow | undefined {
  return sqlite.prepare(`
    SELECT
      source,
      last_attempted_at,
      last_succeeded_at,
      status,
      last_error_summary,
      last_row_counts_json,
      last_range_since,
      last_range_until,
      updated_at
    FROM source_freshness
    WHERE source = ?
  `).get(source) as SourceFreshnessRow | undefined;
}

function upsertFreshness(
  source: string,
  updates: {
    lastAttemptedAt?: string | null;
    lastSucceededAt?: string | null;
    status?: SyncStatus | null;
    lastErrorSummary?: string | null;
    lastRowCountsJson?: string | null;
    lastRangeSince?: string | null;
    lastRangeUntil?: string | null;
  }
): SourceFreshnessRecord {
  const current = readFreshnessRow(source);
  const updatedAt = new Date().toISOString();
  const hasUpdate = (key: keyof typeof updates) => Object.prototype.hasOwnProperty.call(updates, key);

  const row = {
    source,
    lastAttemptedAt: hasUpdate('lastAttemptedAt') ? updates.lastAttemptedAt ?? null : current?.last_attempted_at ?? null,
    lastSucceededAt: hasUpdate('lastSucceededAt') ? updates.lastSucceededAt ?? null : current?.last_succeeded_at ?? null,
    status: hasUpdate('status') ? updates.status ?? null : current?.status ?? null,
    lastErrorSummary: hasUpdate('lastErrorSummary') ? updates.lastErrorSummary ?? null : current?.last_error_summary ?? null,
    lastRowCountsJson: hasUpdate('lastRowCountsJson') ? updates.lastRowCountsJson ?? null : current?.last_row_counts_json ?? null,
    lastRangeSince: hasUpdate('lastRangeSince') ? updates.lastRangeSince ?? null : current?.last_range_since ?? null,
    lastRangeUntil: hasUpdate('lastRangeUntil') ? updates.lastRangeUntil ?? null : current?.last_range_until ?? null,
    updatedAt,
  };

  sqlite.prepare(`
    INSERT INTO source_freshness (
      source,
      last_attempted_at,
      last_succeeded_at,
      status,
      last_error_summary,
      last_row_counts_json,
      last_range_since,
      last_range_until,
      updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(source) DO UPDATE SET
      last_attempted_at = excluded.last_attempted_at,
      last_succeeded_at = excluded.last_succeeded_at,
      status = excluded.status,
      last_error_summary = excluded.last_error_summary,
      last_row_counts_json = excluded.last_row_counts_json,
      last_range_since = excluded.last_range_since,
      last_range_until = excluded.last_range_until,
      updated_at = excluded.updated_at
  `).run(
    row.source,
    row.lastAttemptedAt,
    row.lastSucceededAt,
    row.status,
    row.lastErrorSummary,
    row.lastRowCountsJson,
    row.lastRangeSince,
    row.lastRangeUntil,
    row.updatedAt,
  );

  return mapFreshnessRow(readFreshnessRow(source)) || {
    source,
    lastAttemptedAt: row.lastAttemptedAt,
    lastSucceededAt: row.lastSucceededAt,
    status: row.status,
    lastErrorSummary: row.lastErrorSummary,
    lastRowCounts: row.lastRowCountsJson ? JSON.parse(row.lastRowCountsJson) as MetaRowCounts : null,
    lastRangeSince: row.lastRangeSince,
    lastRangeUntil: row.lastRangeUntil,
    updatedAt,
  };
}

function hasRecentlyRunningSync(source: string): number | null {
  const row = sqlite.prepare(`
    SELECT id, started_at
    FROM sync_runs
    WHERE source = ? AND status = 'running'
    ORDER BY started_at DESC
    LIMIT 1
  `).get(source) as SyncRunRow | undefined;

  if (!row) {
    return null;
  }

  const startedAt = parseDateSafe(row.started_at);
  if (!startedAt) {
    return row.id;
  }

  const ageMs = Date.now() - startedAt.getTime();
  return ageMs < 30 * 60 * 1000 ? row.id : null;
}

function insertSyncRun(
  source: string,
  trigger: SyncTrigger,
  status: SyncStatus,
  startedAt: string,
  since: string,
  until: string
): number {
  const result = sqlite.prepare(`
    INSERT INTO sync_runs (
      source,
      trigger,
      status,
      started_at,
      range_since,
      range_until
    ) VALUES (?, ?, ?, ?, ?, ?)
  `).run(source, trigger, status, startedAt, since, until);

  return Number(result.lastInsertRowid);
}

function finishSyncRun(
  id: number,
  status: Exclude<SyncStatus, 'running'>,
  finishedAt: string,
  rowCountsJson: string | null,
  errorSummary: string | null
): void {
  sqlite.prepare(`
    UPDATE sync_runs
    SET status = ?, finished_at = ?, row_counts_json = ?, error_summary = ?
    WHERE id = ?
  `).run(status, finishedAt, rowCountsJson, errorSummary, id);
}

export function getSourceFreshness(source: string): SourceFreshnessRecord | null {
  return mapFreshnessRow(readFreshnessRow(source));
}

export function getAllSourceFreshness(): SourceFreshnessRecord[] {
  const rows = sqlite.prepare(`
    SELECT
      source,
      last_attempted_at,
      last_succeeded_at,
      status,
      last_error_summary,
      last_row_counts_json,
      last_range_since,
      last_range_until,
      updated_at
    FROM source_freshness
    ORDER BY source
  `).all() as SourceFreshnessRow[];

  return rows
    .map((row) => mapFreshnessRow(row))
    .filter((row): row is SourceFreshnessRecord => row !== null);
}

function snapshotCampaignBudgets(syncRunId: number): void {
  const campaigns = sqlite.prepare(`
    SELECT id, name, swimlane, effective_status, daily_budget, lifetime_budget
    FROM meta_campaigns
  `).all() as Array<{
    id: string;
    name: string;
    swimlane: string | null;
    effective_status: string | null;
    daily_budget: number | null;
    lifetime_budget: number | null;
  }>;

  const snapshottedAt = new Date().toISOString();
  const insert = sqlite.prepare(`
    INSERT INTO campaign_budget_snapshots
      (campaign_id, campaign_name, swimlane, effective_status, daily_budget, lifetime_budget, snapshotted_at, sync_run_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertMany = sqlite.transaction(() => {
    for (const c of campaigns) {
      insert.run(c.id, c.name, c.swimlane, c.effective_status, c.daily_budget, c.lifetime_budget, snapshottedAt, syncRunId);
    }
  });
  insertMany();
}

export async function runMetaSync(options: {
  trigger?: SyncTrigger;
  since?: string;
  until?: string;
} = {}): Promise<MetaSyncResult> {
  const trigger = options.trigger || 'manual';
  const { since, until } = resolveMetaSyncRange(options.since, options.until);
  const startedAt = new Date().toISOString();
  const existingRunId = hasRecentlyRunningSync('meta');

  if (existingRunId !== null) {
    throw new Error(`Meta sync already running under sync_run ${existingRunId}`);
  }

  const syncRunId = insertSyncRun('meta', trigger, 'running', startedAt, since, until);
  upsertFreshness('meta', {
    lastAttemptedAt: startedAt,
    status: 'running',
    lastErrorSummary: null,
    lastRangeSince: since,
    lastRangeUntil: until,
  });

  try {
    const result = await refreshMetaData(since, until);
    snapshotCampaignBudgets(syncRunId);
    const funnelRows = await rebuildFunnelDaily(since, until);
    const rowCounts: MetaRowCounts = { ...result, funnelRows };
    const rowCountsJson = JSON.stringify(rowCounts);
    const finishedAt = new Date().toISOString();

    finishSyncRun(syncRunId, 'success', finishedAt, rowCountsJson, null);
    const sourceFreshness = upsertFreshness('meta', {
      lastAttemptedAt: startedAt,
      lastSucceededAt: finishedAt,
      status: 'success',
      lastErrorSummary: null,
      lastRowCountsJson: rowCountsJson,
      lastRangeSince: since,
      lastRangeUntil: until,
    });

    return {
      ...rowCounts,
      since,
      until,
      syncRunId,
      sourceFreshness,
    };
  } catch (error: unknown) {
    const finishedAt = new Date().toISOString();
    const message = error instanceof Error ? error.message : String(error);
    finishSyncRun(syncRunId, 'failed', finishedAt, null, message);
    upsertFreshness('meta', {
      lastAttemptedAt: startedAt,
      status: 'failed',
      lastErrorSummary: message,
      lastRangeSince: since,
      lastRangeUntil: until,
    });
    throw error;
  }
}

export function startMetaSyncScheduler(): void {
  if (metaSyncTask) {
    return;
  }

  const enabled = (process.env.META_SYNC_ENABLED || '1') !== '0';
  if (!enabled) {
    console.log('Meta sync scheduler disabled via META_SYNC_ENABLED=0');
    return;
  }

  const cronExpression = process.env.META_SYNC_CRON || '5 * * * *';
  if (!cron.validate(cronExpression)) {
    console.warn(`Meta sync scheduler not started because META_SYNC_CRON is invalid: ${cronExpression}`);
    return;
  }

  metaSyncTask = cron.schedule(
    cronExpression,
    () => {
      void runMetaSync({ trigger: 'scheduled' }).catch((error: unknown) => {
        console.error('Scheduled Meta sync failed:', error);
      });
    },
    { timezone: 'Asia/Kolkata' },
  );

  console.log(`Meta sync scheduler started (${cronExpression}, Asia/Kolkata)`);
}
