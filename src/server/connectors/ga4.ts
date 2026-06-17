/**
 * GA4 Data API connector.
 *
 * Uses service account JSON key (RS256 JWT) to authenticate against the
 * Google Analytics Data API v1beta. No external SDK dependency — only
 * Node.js built-in crypto + fetch.
 *
 * Credentials loaded from GA4_CREDENTIALS_PATH env var.
 * Property ID from GA4_PROPERTY_ID env var.
 *
 * Fetches daily session/pageview metrics by (date, source, medium, campaign)
 * and writes to ga4_daily with upsert semantics.
 */

import { createSign } from 'crypto';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { sqlite } from '../db/connection.js';
import { formatDate, nowIST } from '../lib/date-utils.js';

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri: string;
}

interface GA4Row {
  date: string;
  source: string;
  medium: string;
  campaign: string;
  sessions: number;
  pageviews: number;
  users: number;
  newUsers: number;
  bounceRate: number;
  avgSessionDuration: number;
}

export interface GA4RowCounts {
  rowsUpserted: number;
  dateRange: { since: string; until: string };
}

function loadServiceAccount(): ServiceAccountKey {
  const credPath = process.env.GA4_CREDENTIALS_PATH;
  if (!credPath) throw new Error('GA4_CREDENTIALS_PATH not set');
  const abs = resolve(credPath);
  const raw = readFileSync(abs, 'utf8');
  return JSON.parse(raw) as ServiceAccountKey;
}

function getPropertyId(): string {
  const id = process.env.GA4_PROPERTY_ID;
  if (!id) throw new Error('GA4_PROPERTY_ID not set');
  return id;
}

/** Build a base64url-encoded JWT and exchange it for an access token. */
async function getAccessToken(sa: ServiceAccountKey): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const claim = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/analytics.readonly',
    aud: sa.token_uri,
    iat: now,
    exp: now + 3600,
  };

  const b64url = (buf: string | Buffer) =>
    Buffer.from(buf).toString('base64url');

  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify(claim));
  const unsigned = `${header}.${payload}`;

  const sign = createSign('RSA-SHA256');
  sign.update(unsigned);
  const signature = sign.sign(sa.private_key, 'base64url');

  const jwt = `${unsigned}.${signature}`;

  const res = await fetch(sa.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GA4 token error ${res.status}: ${body}`);
  }

  const json = await res.json() as { access_token: string };
  return json.access_token;
}

interface GA4ApiResponse {
  rows?: Array<{
    dimensionValues: Array<{ value: string }>;
    metricValues: Array<{ value: string }>;
  }>;
}

/** Query the GA4 Data API for daily sessions broken down by source/medium/campaign. */
async function fetchGA4Report(
  accessToken: string,
  propertyId: string,
  since: string,
  until: string
): Promise<GA4Row[]> {
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`;

  const body = {
    dateRanges: [{ startDate: since, endDate: until }],
    dimensions: [
      { name: 'date' },
      { name: 'sessionSource' },
      { name: 'sessionMedium' },
      { name: 'sessionCampaignName' },
    ],
    metrics: [
      { name: 'sessions' },
      { name: 'screenPageViews' },
      { name: 'totalUsers' },
      { name: 'newUsers' },
      { name: 'bounceRate' },
      { name: 'averageSessionDuration' },
    ],
    limit: 10000,
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GA4 Data API error ${res.status}: ${text}`);
  }

  const json = await res.json() as GA4ApiResponse;
  const rows: GA4Row[] = [];

  for (const row of json.rows ?? []) {
    const [rawDate, source, medium, campaign] = row.dimensionValues.map((d) => d.value);
    const [sessions, pageviews, users, newUsers, bounceRate, avgSessionDuration] =
      row.metricValues.map((m) => parseFloat(m.value));

    // GA4 date format is YYYYMMDD → convert to YYYY-MM-DD
    const date = rawDate.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');

    rows.push({
      date,
      source: source ?? '(direct)',
      medium: medium ?? '(none)',
      campaign: campaign ?? '(not set)',
      sessions: Math.round(sessions),
      pageviews: Math.round(pageviews),
      users: Math.round(users),
      newUsers: Math.round(newUsers),
      bounceRate,
      avgSessionDuration,
    });
  }

  return rows;
}

interface GA4PageRow {
  date: string;
  pagePath: string;
  sessions: number;
  pageviews: number;
}

/** Query the GA4 Data API for daily page-level sessions/pageviews by pagePath. */
async function fetchGA4PageReport(
  accessToken: string,
  propertyId: string,
  since: string,
  until: string
): Promise<GA4PageRow[]> {
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`;

  const body = {
    dateRanges: [{ startDate: since, endDate: until }],
    dimensions: [
      { name: 'date' },
      { name: 'pagePath' },
    ],
    metrics: [
      { name: 'sessions' },
      { name: 'screenPageViews' },
    ],
    limit: 50000,
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GA4 Page Report error ${res.status}: ${text}`);
  }

  const json = await res.json() as GA4ApiResponse;
  const rows: GA4PageRow[] = [];

  for (const row of json.rows ?? []) {
    const [rawDate, pagePath] = row.dimensionValues.map((d) => d.value);
    const [sessions, pageviews] = row.metricValues.map((m) => parseFloat(m.value));
    const date = rawDate.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
    rows.push({ date, pagePath: pagePath ?? '/', sessions: Math.round(sessions), pageviews: Math.round(pageviews) });
  }

  return rows;
}

function getUpsertPageStmt() {
  return sqlite.prepare(`
    INSERT INTO ga4_pages (date, page_path, sessions, pageviews, fetched_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(date, page_path) DO UPDATE SET
      sessions = excluded.sessions,
      pageviews = excluded.pageviews,
      fetched_at = excluded.fetched_at
  `);
}

const upsertStmt = sqlite.prepare(`
  INSERT INTO ga4_daily
    (date, sessions, pageviews, users, new_users, bounce_rate, avg_session_duration,
     widget_starts, widget_completions, compatibility_checks, source, medium, campaign, fetched_at)
  VALUES
    (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?)
  ON CONFLICT(date, source, medium, campaign) DO UPDATE SET
    sessions = excluded.sessions,
    pageviews = excluded.pageviews,
    users = excluded.users,
    new_users = excluded.new_users,
    bounce_rate = excluded.bounce_rate,
    avg_session_duration = excluded.avg_session_duration,
    fetched_at = excluded.fetched_at
`);

/** Fetch GA4 data for the given date range and upsert into ga4_daily and ga4_pages. */
export async function refreshGA4Data(since: string, until: string): Promise<GA4RowCounts> {
  const sa = loadServiceAccount();
  const propertyId = getPropertyId();
  const accessToken = await getAccessToken(sa);

  const [rows, pageRows] = await Promise.all([
    fetchGA4Report(accessToken, propertyId, since, until),
    fetchGA4PageReport(accessToken, propertyId, since, until),
  ]);

  const fetchedAt = nowIST().toISOString();

  sqlite.transaction(() => {
    for (const r of rows) {
      upsertStmt.run(
        r.date, r.sessions, r.pageviews, r.users, r.newUsers,
        r.bounceRate, r.avgSessionDuration,
        r.source, r.medium, r.campaign, fetchedAt
      );
    }
    const upsertPageStmt = getUpsertPageStmt();
    for (const p of pageRows) {
      upsertPageStmt.run(p.date, p.pagePath, p.sessions, p.pageviews, fetchedAt);
    }
  })();

  return { rowsUpserted: rows.length, dateRange: { since, until } };
}

/** Aggregate sessions for a date range (used by dropoff route for web.session count). */
export function queryGA4Sessions(since: string, until: string): number | null {
  const row = sqlite
    .prepare(`SELECT SUM(sessions) as total FROM ga4_daily WHERE date >= ? AND date <= ?`)
    .get(since, until) as { total: number | null } | undefined;
  return row?.total ?? null;
}

/** Aggregate pageviews for a date range (proxy for web.product_view). */
export function queryGA4Pageviews(since: string, until: string): number | null {
  const row = sqlite
    .prepare(`SELECT SUM(pageviews) as total FROM ga4_daily WHERE date >= ? AND date <= ?`)
    .get(since, until) as { total: number | null } | undefined;
  return row?.total ?? null;
}

/** Latest ingested date in ga4_daily. */
export function getGA4LatestDate(): string | null {
  const row = sqlite
    .prepare(`SELECT MAX(date) as d FROM ga4_daily`)
    .get() as { d: string | null } | undefined;
  return row?.d ?? null;
}

/**
 * GA4 source breakdown for analytics endpoint.
 * Joins campaign (numeric Meta ID) against meta_campaigns.name for resolution.
 */
export function queryGA4Sources(since: string, until: string) {
  return sqlite.prepare(`
    SELECT
      g.source,
      g.medium,
      g.campaign AS campaign_raw,
      COALESCE(mc.name, g.campaign) AS campaign_name,
      SUM(g.sessions) AS sessions,
      SUM(g.pageviews) AS pageviews,
      AVG(g.bounce_rate) AS bounce_rate,
      AVG(g.avg_session_duration) AS avg_session_duration,
      CASE WHEN SUM(g.sessions) > 0
        THEN CAST(SUM(g.pageviews) AS REAL) / SUM(g.sessions)
        ELSE NULL END AS pages_per_session
    FROM ga4_daily g
    LEFT JOIN meta_campaigns mc ON mc.id = g.campaign
    WHERE g.date >= ? AND g.date <= ?
    GROUP BY g.source, g.medium, g.campaign
    ORDER BY sessions DESC
  `).all(since, until) as Array<{
    source: string;
    medium: string;
    campaign_raw: string;
    campaign_name: string;
    sessions: number;
    pageviews: number;
    bounce_rate: number;
    avg_session_duration: number;
    pages_per_session: number;
  }>;
}

/** GA4 page-level breakdown for analytics endpoint. */
// Paths belonging to the ecosystem (members/ops) — not part of the visitor conversion journey
export const ECOSYSTEM_PAGE_PREFIXES = [
  '/super-admin',
  '/influencer-admin',
  '/merchant',
  '/subscriber',
];

const ecosystemExclude = ECOSYSTEM_PAGE_PREFIXES
  .map(() => `page_path NOT LIKE ?`)
  .join(' AND ');

export function queryGA4Pages(since: string, until: string) {
  const prefixArgs = ECOSYSTEM_PAGE_PREFIXES.map((p) => `${p}%`);
  return sqlite.prepare(`
    SELECT
      page_path,
      SUM(sessions) AS sessions,
      SUM(pageviews) AS pageviews
    FROM ga4_pages
    WHERE date >= ? AND date <= ?
      AND ${ecosystemExclude}
    GROUP BY page_path
    ORDER BY pageviews DESC
    LIMIT 100
  `).all(since, until, ...prefixArgs) as Array<{
    page_path: string;
    sessions: number;
    pageviews: number;
  }>;
}

export { formatDate };
