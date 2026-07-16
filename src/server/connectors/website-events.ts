/**
 * AHA Website Events API connector.
 *
 * Fetches events from https://ncv2.aha3d.in/api/util/website-events/
 * (the NexCruise website instrumentation backend).
 *
 * API key from WEB_EVENTS_API_KEY env var.
 *
 * Tracks two sites independently — each has its own widget/callback campaigns
 * in NeoDove, so click-to-completion funnels must never be mixed across sites:
 *   ahanexcruise.com / aha.store → nexcruise_* NeoDove campaigns
 *   ahacaros.com  → caros_* NeoDove campaigns
 *
 * Known event types (as of 2026-04-05):
 *   check_compatibility_click   → web.widget_open
 *   insight_button_click        → web.cta_click
 *   connect_with_aha_dost_click → web.callback_start
 *
 * Fetches all events per site in a date range (paginated), aggregates by
 * (site, date, event_type), and upserts into website_events_daily.
 */

import { sqlite } from '../db/connection.js';
import { nowIST } from '../lib/date-utils.js';

const BASE_URL = 'https://ncv2.aha3d.in/api/util/website-events/';
const PAGE_SIZE = 5000;

/** Sites tracked — each maps to its own NeoDove campaigns */
export const TRACKED_SITES: Record<string, { hostFilter: string; label: string }> = {
  'ahanexcruise.com': { hostFilter: 'ahanexcruise.com', label: 'ahanexcruise.com' },
  'aha.store': { hostFilter: 'aha.store', label: 'aha.store' },
  'ahacaros.com': { hostFilter: 'ahacaros.com', label: 'ahacaros.com' },
};

/**
 * Canonical map from ncv2.aha3d.in event_type → funnel stage ID.
 *
 * The web developer chose descriptive `web.<action>` IDs for their direct
 * first-party tracking (FEATURE-013). These old ncv2 API event types represent
 * the same user actions — mapping them to the same stage IDs ensures historical
 * data from website_events_daily feeds the new canonical stages at query time.
 */
export const WEBSITE_EVENT_TO_STAGE: Record<string, string> = {
  check_compatibility_click: 'web.check_compatibility_click',
  insight_button_click: 'web.insight_button_click',
  connect_with_aha_dost_click: 'web.connect_with_aha_dost_click',
};

function getApiKey(): string {
  const key = process.env.WEB_EVENTS_API_KEY;
  if (!key) throw new Error('WEB_EVENTS_API_KEY not set');
  return key;
}

interface WebEventRow {
  uid: string;
  event_type: string;
  device_type: string;
  os_type: string;
  browser: string;
  host: string;
  created: string;
}

interface WebEventsResponse {
  count: number;
  next: string | null;
  previous: string | null;
  results: WebEventRow[];
}

async function fetchPage(url: string): Promise<WebEventsResponse> {
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Website Events API error ${res.status}: ${body}`);
  }
  return res.json() as Promise<WebEventsResponse>;
}

/** Fetch all events for one host filter in a date range, paginated. */
async function fetchAllEventsForHost(hostFilter: string, since: string, until: string): Promise<WebEventRow[]> {
  const key = getApiKey();
  const params = new URLSearchParams({
    key,
    host: hostFilter,
    start_date: since,
    end_date: until,
    page_size: String(PAGE_SIZE),
    page: '1',
  });

  let url: string | null = `${BASE_URL}?${params.toString()}`;
  const allRows: WebEventRow[] = [];

  while (url) {
    const data = await fetchPage(url);
    allRows.push(...data.results);
    url = data.next;
  }

  return allRows;
}

export interface WebEventsRowCounts {
  eventsIngested: number;
  rowsUpserted: number;
  dateRange: { since: string; until: string };
  bySite: Record<string, { eventsIngested: number; rowsUpserted: number }>;
  byEventType: Record<string, number>;
}

/** Fetch and aggregate website events for all tracked sites, upsert into website_events_daily. */
export async function refreshWebsiteEvents(since: string, until: string): Promise<WebEventsRowCounts> {
  const fetchedAt = nowIST().toISOString();
  const byEventType: Record<string, number> = {};
  const bySite: Record<string, { eventsIngested: number; rowsUpserted: number }> = {};
  let totalEventsIngested = 0;
  let totalRowsUpserted = 0;

  for (const [siteKey, { hostFilter }] of Object.entries(TRACKED_SITES)) {
    const events = await fetchAllEventsForHost(hostFilter, since, until);

    // Aggregate by (date, event_type) for this site
    const daily: Record<string, Record<string, number>> = {};
    for (const ev of events) {
      // created is ISO with IST offset e.g. "2026-04-05T13:31:07.982857+05:30"
      const date = ev.created.slice(0, 10);
      if (!daily[date]) daily[date] = {};
      daily[date][ev.event_type] = (daily[date][ev.event_type] ?? 0) + 1;
    }

    let siteRowsUpserted = 0;

    const upsertAll = sqlite.transaction(() => {
      const stmt = sqlite.prepare(`
        INSERT INTO website_events_daily (site, date, event_type, count, fetched_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(site, date, event_type) DO UPDATE SET
          count = excluded.count,
          fetched_at = excluded.fetched_at
      `);
      for (const [date, typeCounts] of Object.entries(daily)) {
        for (const [eventType, count] of Object.entries(typeCounts)) {
          stmt.run(siteKey, date, eventType, count, fetchedAt);
          byEventType[eventType] = (byEventType[eventType] ?? 0) + count;
          siteRowsUpserted++;
        }
      }
    });

    upsertAll();

    bySite[siteKey] = { eventsIngested: events.length, rowsUpserted: siteRowsUpserted };
    totalEventsIngested += events.length;
    totalRowsUpserted += siteRowsUpserted;
  }

  return {
    eventsIngested: totalEventsIngested,
    rowsUpserted: totalRowsUpserted,
    dateRange: { since, until },
    bySite,
    byEventType,
  };
}

/** Query daily totals for a specific site + event_type in a date range. */
export function queryWebsiteEventCount(site: string, eventType: string, since: string, until: string): number | null {
  const row = sqlite
    .prepare(`SELECT SUM(count) as total FROM website_events_daily WHERE site = ? AND event_type = ? AND date >= ? AND date <= ?`)
    .get(site, eventType, since, until) as { total: number | null } | undefined;
  return row?.total ?? null;
}

/** Latest ingested date in website_events_daily for a given site. */
export function getWebEventsLatestDate(site?: string): string | null {
  const row = site
    ? (sqlite.prepare(`SELECT MAX(date) as d FROM website_events_daily WHERE site = ?`).get(site) as { d: string | null } | undefined)
    : (sqlite.prepare(`SELECT MAX(date) as d FROM website_events_daily`).get() as { d: string | null } | undefined);
  return row?.d ?? null;
}
