import fs from 'fs';
import path from 'path';
import cron from 'node-cron';
import { importNeodoveCsv, handleNeodoveWebhook } from '../connectors/neodove.js';
import { sqlite } from '../db/connection.js';
import { parseDateSafe } from './date-utils.js';
import { rebuildFunnelDaily } from './funnel-aggregator.js';

type SyncStatus = 'running' | 'success' | 'failed';
type SyncTrigger = 'manual' | 'scheduled' | 'webhook';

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

export interface NeodoveRowCounts {
  filesProcessed?: number;
  leadsImported?: number;
  webhookEvents?: number;
  leadsTouched?: number;
  funnelRows: number;
}

export interface NeodoveFreshnessRecord {
  source: string;
  lastAttemptedAt: string | null;
  lastSucceededAt: string | null;
  status: string | null;
  lastErrorSummary: string | null;
  lastRowCounts: NeodoveRowCounts | null;
  lastRangeSince: string | null;
  lastRangeUntil: string | null;
  updatedAt: string | null;
}

export interface NeodoveSyncResult {
  since: string | null;
  until: string | null;
  syncRunId: number;
  rowCounts: NeodoveRowCounts;
  sourceFreshness: NeodoveFreshnessRecord;
}

let neodoveSyncTask: ReturnType<typeof cron.schedule> | null = null;

function mapFreshnessRow(row: SourceFreshnessRow | undefined): NeodoveFreshnessRecord | null {
  if (!row) {
    return null;
  }

  let lastRowCounts: NeodoveRowCounts | null = null;
  if (row.last_row_counts_json) {
    try {
      lastRowCounts = JSON.parse(row.last_row_counts_json) as NeodoveRowCounts;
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
): NeodoveFreshnessRecord {
  const current = readFreshnessRow(source);
  const updatedAt = new Date().toISOString();
  const row = {
    source,
    lastAttemptedAt: updates.lastAttemptedAt ?? current?.last_attempted_at ?? null,
    lastSucceededAt: updates.lastSucceededAt ?? current?.last_succeeded_at ?? null,
    status: updates.status ?? current?.status ?? null,
    lastErrorSummary: updates.lastErrorSummary ?? current?.last_error_summary ?? null,
    lastRowCountsJson: updates.lastRowCountsJson ?? current?.last_row_counts_json ?? null,
    lastRangeSince: updates.lastRangeSince ?? current?.last_range_since ?? null,
    lastRangeUntil: updates.lastRangeUntil ?? current?.last_range_until ?? null,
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
    lastRowCounts: row.lastRowCountsJson ? JSON.parse(row.lastRowCountsJson) as NeodoveRowCounts : null,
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
  since: string | null,
  until: string | null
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
  rangeSince: string | null,
  rangeUntil: string | null,
  rowCountsJson: string | null,
  errorSummary: string | null
): void {
  sqlite.prepare(`
    UPDATE sync_runs
    SET status = ?, finished_at = ?, range_since = ?, range_until = ?, row_counts_json = ?, error_summary = ?
    WHERE id = ?
  `).run(status, finishedAt, rangeSince, rangeUntil, rowCountsJson, errorSummary, id);
}

function mergeDateRange(
  current: { since: string | null; until: string | null },
  candidate: { since: string | null; until: string | null }
): { since: string | null; until: string | null } {
  const since =
    current.since && candidate.since
      ? (current.since < candidate.since ? current.since : candidate.since)
      : (current.since || candidate.since);
  const until =
    current.until && candidate.until
      ? (current.until > candidate.until ? current.until : candidate.until)
      : (current.until || candidate.until);

  return { since, until };
}

function resolveReconciliationDirectory(explicitDirectory?: string): string {
  if (explicitDirectory) {
    return path.resolve(explicitDirectory);
  }

  return path.resolve(
    process.env.NEODOVE_RECONCILIATION_DIR ||
      path.resolve(process.env.HOME || '', 'projects/openclaw-marketing-team/output/meta-ads/account-audit')
  );
}

function resolveReconciliationFiles(directoryPath: string): string[] {
  const entries = fs.readdirSync(directoryPath)
    .filter((entry) => entry.toLowerCase().startsWith('neodove') && entry.toLowerCase().endsWith('.csv'))
    .map((entry) => path.join(directoryPath, entry));

  return entries.sort((left, right) => {
    const leftStat = fs.statSync(left);
    const rightStat = fs.statSync(right);
    if (leftStat.mtimeMs === rightStat.mtimeMs) {
      return left.localeCompare(right);
    }
    return leftStat.mtimeMs - rightStat.mtimeMs;
  });
}

export function getNeodoveFreshness(): NeodoveFreshnessRecord | null {
  return mapFreshnessRow(readFreshnessRow('neodove'));
}

export async function runNeodoveReconciliation(options: {
  trigger?: Exclude<SyncTrigger, 'webhook'>;
  filePath?: string;
  directoryPath?: string;
} = {}): Promise<NeodoveSyncResult> {
  const trigger = options.trigger || 'manual';
  const startedAt = new Date().toISOString();
  const existingRunId = hasRecentlyRunningSync('neodove');

  if (existingRunId !== null) {
    throw new Error(`NeoDove sync already running under sync_run ${existingRunId}`);
  }

  const filePaths = options.filePath
    ? [path.resolve(options.filePath)]
    : resolveReconciliationFiles(resolveReconciliationDirectory(options.directoryPath));

  if (filePaths.length === 0) {
    throw new Error('No NeoDove reconciliation CSV files found');
  }

  const syncRunId = insertSyncRun('neodove', trigger, 'running', startedAt, null, null);
  upsertFreshness('neodove', {
    lastAttemptedAt: startedAt,
    status: 'running',
    lastErrorSummary: null,
    lastRangeSince: null,
    lastRangeUntil: null,
  });

  try {
    let leadsImported = 0;
    let range = { since: null as string | null, until: null as string | null };

    for (const filePath of filePaths) {
      const result = await importNeodoveCsv(filePath);
      leadsImported += result.leadsImported;
      range = mergeDateRange(range, { since: result.since, until: result.until });
    }

    const funnelRows = range.since && range.until
      ? await rebuildFunnelDaily(range.since, range.until)
      : await rebuildFunnelDaily();
    const rowCounts: NeodoveRowCounts = {
      filesProcessed: filePaths.length,
      leadsImported,
      funnelRows,
    };
    const rowCountsJson = JSON.stringify(rowCounts);
    const finishedAt = new Date().toISOString();

    finishSyncRun(syncRunId, 'success', finishedAt, range.since, range.until, rowCountsJson, null);
    const sourceFreshness = upsertFreshness('neodove', {
      lastAttemptedAt: startedAt,
      lastSucceededAt: finishedAt,
      status: 'success',
      lastErrorSummary: null,
      lastRowCountsJson: rowCountsJson,
      lastRangeSince: range.since,
      lastRangeUntil: range.until,
    });

    runExactAttributionJoin();

    return {
      since: range.since,
      until: range.until,
      syncRunId,
      rowCounts,
      sourceFreshness,
    };
  } catch (error: unknown) {
    const finishedAt = new Date().toISOString();
    const message = error instanceof Error ? error.message : String(error);
    finishSyncRun(syncRunId, 'failed', finishedAt, null, null, null, message);
    upsertFreshness('neodove', {
      lastAttemptedAt: startedAt,
      status: 'failed',
      lastErrorSummary: message,
      lastRangeSince: null,
      lastRangeUntil: null,
    });
    throw error;
  }
}

export async function runNeodoveWebhookSync(
  eventType: string,
  payload: Record<string, unknown>
): Promise<NeodoveSyncResult> {
  const startedAt = new Date().toISOString();
  const syncRunId = insertSyncRun('neodove', 'webhook', 'running', startedAt, null, null);

  upsertFreshness('neodove', {
    lastAttemptedAt: startedAt,
    status: 'running',
    lastErrorSummary: null,
    lastRangeSince: null,
    lastRangeUntil: null,
  });

  try {
    const webhookResult = await handleNeodoveWebhook(eventType, payload);
    const funnelRows = webhookResult.since && webhookResult.until
      ? await rebuildFunnelDaily(webhookResult.since, webhookResult.until)
      : await rebuildFunnelDaily();
    const rowCounts: NeodoveRowCounts = {
      webhookEvents: 1,
      leadsTouched: webhookResult.leadsTouched,
      funnelRows,
    };
    const rowCountsJson = JSON.stringify(rowCounts);
    const finishedAt = new Date().toISOString();

    finishSyncRun(syncRunId, 'success', finishedAt, webhookResult.since, webhookResult.until, rowCountsJson, null);
    const sourceFreshness = upsertFreshness('neodove', {
      lastAttemptedAt: startedAt,
      lastSucceededAt: finishedAt,
      status: 'success',
      lastErrorSummary: null,
      lastRowCountsJson: rowCountsJson,
      lastRangeSince: webhookResult.since,
      lastRangeUntil: webhookResult.until,
    });

    runExactAttributionJoin();

    return {
      since: webhookResult.since,
      until: webhookResult.until,
      syncRunId,
      rowCounts,
      sourceFreshness,
    };
  } catch (error: unknown) {
    const finishedAt = new Date().toISOString();
    const message = error instanceof Error ? error.message : String(error);
    finishSyncRun(syncRunId, 'failed', finishedAt, null, null, null, message);
    upsertFreshness('neodove', {
      lastAttemptedAt: startedAt,
      status: 'failed',
      lastErrorSummary: message,
      lastRangeSince: null,
      lastRangeUntil: null,
    });
    throw error;
  }
}

/**
 * Exact attribution join engine.
 * Matches journey_sessions.contact_number = neodove_leads.contact_number.
 * Writes neodove_lead_id back to journey_sessions and sets confidence = 'exact'.
 * Run after every NeoDove ingestion (webhook or reconciliation).
 */
export function runExactAttributionJoin(): number {
  const result = sqlite.prepare(`
    UPDATE journey_sessions
    SET
      neodove_lead_id = (
        SELECT nl.id FROM neodove_leads nl
        WHERE nl.contact_number = journey_sessions.contact_number
        ORDER BY nl.creation_date DESC
        LIMIT 1
      ),
      attribution_confidence = 'exact',
      swimlane = COALESCE(
        swimlane,
        (
          SELECT nl.swimlane FROM neodove_leads nl
          WHERE nl.contact_number = journey_sessions.contact_number
            AND nl.swimlane IS NOT NULL
          ORDER BY nl.creation_date DESC
          LIMIT 1
        )
      )
    WHERE
      contact_number IS NOT NULL
      AND contact_number != ''
      AND neodove_lead_id IS NULL
      AND EXISTS (
        SELECT 1 FROM neodove_leads nl
        WHERE nl.contact_number = journey_sessions.contact_number
      )
  `).run();
  return result.changes;
}

export function startNeodoveSyncScheduler(): void {
  if (neodoveSyncTask) {
    return;
  }

  const enabled = (process.env.NEODOVE_SYNC_ENABLED || '1') !== '0';
  if (!enabled) {
    console.log('NeoDove sync scheduler disabled via NEODOVE_SYNC_ENABLED=0');
    return;
  }

  const cronExpression = process.env.NEODOVE_SYNC_CRON || '20 * * * *';
  if (!cron.validate(cronExpression)) {
    console.warn(`NeoDove sync scheduler not started because NEODOVE_SYNC_CRON is invalid: ${cronExpression}`);
    return;
  }

  neodoveSyncTask = cron.schedule(
    cronExpression,
    () => {
      void runNeodoveReconciliation({ trigger: 'scheduled' }).catch((error: unknown) => {
        console.error('Scheduled NeoDove sync failed:', error);
      });
    },
    { timezone: 'Asia/Kolkata' },
  );

  console.log(`NeoDove sync scheduler started (${cronExpression}, Asia/Kolkata)`);
}
