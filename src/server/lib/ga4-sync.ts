import cron from 'node-cron';
import { refreshGA4Data } from '../connectors/ga4.js';
import { sqlite } from '../db/connection.js';
import { formatDate, nowIST } from './date-utils.js';
import { ANALYSIS_FLOOR } from './analysis-config.js';

type SyncStatus = 'running' | 'success' | 'failed';
type SyncTrigger = 'manual' | 'scheduled';

export interface GA4SyncResult {
  since: string;
  until: string;
  rowsUpserted: number;
  syncRunId: number;
}

let ga4SyncTask: ReturnType<typeof cron.schedule> | null = null;

function resolveSyncRange(since?: string, until?: string): { since: string; until: string } {
  const now = nowIST();
  const rawSince = since || formatDate(new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000));
  return {
    since: rawSince < ANALYSIS_FLOOR ? ANALYSIS_FLOOR : rawSince,
    until: until || formatDate(now),
  };
}

function recordSyncRun(
  trigger: SyncTrigger,
  status: SyncStatus,
  since: string,
  until: string,
  rowCounts: Record<string, number> | null,
  errorSummary: string | null,
  startedAt: string
): number {
  const result = sqlite
    .prepare(
      `INSERT INTO sync_runs
         (source, trigger, status, started_at, finished_at, range_since, range_until, row_counts_json, error_summary)
       VALUES ('ga4', ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      trigger,
      status,
      startedAt,
      nowIST().toISOString(),
      since,
      until,
      rowCounts ? JSON.stringify(rowCounts) : null,
      errorSummary
    );
  return result.lastInsertRowid as number;
}

function upsertFreshness(
  status: SyncStatus,
  since: string,
  until: string,
  rowCounts: Record<string, number> | null,
  errorSummary: string | null,
  now: string
): void {
  const existing = sqlite
    .prepare(`SELECT source FROM source_freshness WHERE source = 'ga4'`)
    .get();

  if (!existing) {
    sqlite
      .prepare(
        `INSERT INTO source_freshness
           (source, last_attempted_at, last_succeeded_at, status, last_error_summary,
            last_row_counts_json, last_range_since, last_range_until, updated_at)
         VALUES ('ga4', ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        now,
        status === 'success' ? now : null,
        status,
        errorSummary,
        rowCounts ? JSON.stringify(rowCounts) : null,
        since,
        until,
        now
      );
  } else {
    sqlite
      .prepare(
        `UPDATE source_freshness SET
           last_attempted_at = ?,
           last_succeeded_at = CASE WHEN ? = 'success' THEN ? ELSE last_succeeded_at END,
           status = ?,
           last_error_summary = ?,
           last_row_counts_json = CASE WHEN ? = 'success' THEN ? ELSE last_row_counts_json END,
           last_range_since = CASE WHEN ? = 'success' THEN ? ELSE last_range_since END,
           last_range_until = CASE WHEN ? = 'success' THEN ? ELSE last_range_until END,
           updated_at = ?
         WHERE source = 'ga4'`
      )
      .run(
        now,
        status, now,
        status,
        errorSummary,
        status, rowCounts ? JSON.stringify(rowCounts) : null,
        status, since,
        status, until,
        now
      );
  }
}

export async function runGA4Sync(
  trigger: SyncTrigger,
  since?: string,
  until?: string
): Promise<GA4SyncResult> {
  const range = resolveSyncRange(since, until);
  const startedAt = nowIST().toISOString();

  try {
    const { rowsUpserted } = await refreshGA4Data(range.since, range.until);
    const now = nowIST().toISOString();
    const rowCounts = { rowsUpserted };

    const syncRunId = recordSyncRun(trigger, 'success', range.since, range.until, rowCounts, null, startedAt);
    upsertFreshness('success', range.since, range.until, rowCounts, null, now);

    console.log(`[GA4 sync] ${trigger}: ${rowsUpserted} rows upserted for ${range.since}→${range.until}`);
    return { since: range.since, until: range.until, rowsUpserted, syncRunId };
  } catch (err) {
    const errorSummary = err instanceof Error ? err.message : String(err);
    const now = nowIST().toISOString();
    recordSyncRun(trigger, 'failed', range.since, range.until, null, errorSummary, startedAt);
    upsertFreshness('failed', range.since, range.until, null, errorSummary, now);
    console.error(`[GA4 sync] ${trigger} failed:`, errorSummary);
    throw err;
  }
}

/** Start hourly GA4 sync scheduler. Runs at :15 past each hour in IST. */
export function startGA4SyncScheduler(): void {
  if (!process.env.GA4_PROPERTY_ID || !process.env.GA4_CREDENTIALS_PATH) {
    console.log('[GA4 sync] Skipping scheduler — GA4_PROPERTY_ID or GA4_CREDENTIALS_PATH not set');
    return;
  }

  if (ga4SyncTask) {
    console.log('[GA4 sync] Scheduler already running');
    return;
  }

  ga4SyncTask = cron.schedule('15 * * * *', async () => {
    console.log('[GA4 sync] Scheduled sync starting...');
    try {
      await runGA4Sync('scheduled');
    } catch {
      // already logged in runGA4Sync
    }
  });

  console.log('[GA4 sync] Hourly scheduler started (at :15 past each hour IST)');

  // Run immediately on startup
  void runGA4Sync('scheduled').catch(() => {/* already logged */});
}
