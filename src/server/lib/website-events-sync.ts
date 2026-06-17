import cron from 'node-cron';
import { refreshWebsiteEvents } from '../connectors/website-events.js';
import { sqlite } from '../db/connection.js';
import { formatDate, nowIST } from './date-utils.js';

type SyncStatus = 'running' | 'success' | 'failed';
type SyncTrigger = 'manual' | 'scheduled';

export interface WebEventsSyncResult {
  since: string;
  until: string;
  eventsIngested: number;
  rowsUpserted: number;
  syncRunId: number;
}

let webEventsSyncTask: ReturnType<typeof cron.schedule> | null = null;

function resolveSyncRange(since?: string, until?: string): { since: string; until: string } {
  const now = nowIST();
  return {
    since: since || formatDate(new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)),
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
       VALUES ('website_events', ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      trigger, status, startedAt, nowIST().toISOString(),
      since, until,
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
    .prepare(`SELECT source FROM source_freshness WHERE source = 'website_events'`)
    .get();

  if (!existing) {
    sqlite
      .prepare(
        `INSERT INTO source_freshness
           (source, last_attempted_at, last_succeeded_at, status, last_error_summary,
            last_row_counts_json, last_range_since, last_range_until, updated_at)
         VALUES ('website_events', ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(now, status === 'success' ? now : null, status, errorSummary,
        rowCounts ? JSON.stringify(rowCounts) : null, since, until, now);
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
         WHERE source = 'website_events'`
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

export async function runWebEventsSyncSync(
  trigger: SyncTrigger,
  since?: string,
  until?: string
): Promise<WebEventsSyncResult> {
  const range = resolveSyncRange(since, until);
  const startedAt = nowIST().toISOString();

  try {
    const { eventsIngested, rowsUpserted, byEventType } = await refreshWebsiteEvents(range.since, range.until);
    const now = nowIST().toISOString();
    const rowCounts = { eventsIngested, rowsUpserted, ...byEventType };

    const syncRunId = recordSyncRun(trigger, 'success', range.since, range.until, rowCounts, null, startedAt);
    upsertFreshness('success', range.since, range.until, rowCounts, null, now);

    console.log(`[WebEvents sync] ${trigger}: ${eventsIngested} events, ${rowsUpserted} rows for ${range.since}→${range.until}`);
    return { since: range.since, until: range.until, eventsIngested, rowsUpserted, syncRunId };
  } catch (err) {
    const errorSummary = err instanceof Error ? err.message : String(err);
    const now = nowIST().toISOString();
    recordSyncRun(trigger, 'failed', range.since, range.until, null, errorSummary, startedAt);
    upsertFreshness('failed', range.since, range.until, null, errorSummary, now);
    console.error(`[WebEvents sync] ${trigger} failed:`, errorSummary);
    throw err;
  }
}

/** Hourly scheduler at :25 past each hour. */
export function startWebEventsSyncScheduler(): void {
  if (!process.env.WEB_EVENTS_API_KEY) {
    console.log('[WebEvents sync] Skipping scheduler — WEB_EVENTS_API_KEY not set');
    return;
  }

  if (webEventsSyncTask) {
    console.log('[WebEvents sync] Scheduler already running');
    return;
  }

  webEventsSyncTask = cron.schedule('25 * * * *', async () => {
    console.log('[WebEvents sync] Scheduled sync starting...');
    try {
      await runWebEventsSyncSync('scheduled');
    } catch {
      // already logged
    }
  });

  console.log('[WebEvents sync] Hourly scheduler started (at :25 past each hour)');
  void runWebEventsSyncSync('scheduled').catch(() => {/* already logged */});
}
