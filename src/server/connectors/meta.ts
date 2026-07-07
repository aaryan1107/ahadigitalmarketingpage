import { db } from '../db/connection.js';
import { metaCampaigns, metaAdsets, metaDailyStats } from '../db/schema.js';
import { classifyMetaCampaign } from '../lib/swimlane-classifier.js';
import { formatDate, nowIST } from '../lib/date-utils.js';
const META_API_VERSION = 'v25.0';
const BASE_URL = `https://graph.facebook.com/${META_API_VERSION}`;

function getToken(): string {
  return process.env.META_ACCESS_TOKEN || '';
}

function getAccountId(): string {
  return process.env.META_AD_ACCOUNT_ID || 'act_1764423887408134';
}

async function metaFetch(endpoint: string, params: Record<string, string> = {}): Promise<any> {
  const url = new URL(`${BASE_URL}/${endpoint}`);
  url.searchParams.set('access_token', getToken());
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }

  const res = await fetch(url.toString());
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Meta API error ${res.status}: ${body}`);
  }
  return res.json();
}

interface MetaPagedResponse<T> {
  data?: T[];
  paging?: {
    next?: string;
  };
}

async function fetchAllPages<T extends Record<string, unknown>>(endpoint: string, params: Record<string, string>): Promise<T[]> {
  let results: T[] = [];
  let url: string | null = null;

  // First request
  const firstUrl = new URL(`${BASE_URL}/${endpoint}`);
  firstUrl.searchParams.set('access_token', getToken());
  for (const [k, v] of Object.entries(params)) {
    firstUrl.searchParams.set(k, v);
  }
  url = firstUrl.toString();

  while (url) {
    const res: Response = await fetch(url);
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Meta API error ${res.status}: ${body}`);
    }
    const json = await res.json() as MetaPagedResponse<T>;
    results = results.concat(json.data || []);
    url = json.paging?.next || null;
  }

  return results;
}

function logMetaRequest(label: string, url: URL): void {
  const safeUrl = new URL(url.toString());
  safeUrl.searchParams.delete('access_token');
  console.log(`[meta] ${label}: ${safeUrl.toString()}`);
}

export async function syncMetaCampaigns(): Promise<number> {
  const accountId = getAccountId();
  const data = await fetchAllPages<{
    id: string;
    name: string;
    objective?: string;
    status?: string;
    effective_status?: string;
    daily_budget?: string;
    lifetime_budget?: string;
    created_time?: string;
  }>(`${accountId}/campaigns`, {
    fields: 'id,name,status,effective_status,objective,daily_budget,lifetime_budget,created_time,start_time,stop_time',
    limit: '100',
  });

  let count = 0;
  for (const c of data) {
    const swimlane = classifyMetaCampaign({ name: c.name, objective: c.objective });
    const now = new Date().toISOString();

    await db.insert(metaCampaigns).values({
      id: c.id,
      name: c.name,
      objective: c.objective,
      status: c.status,
      effectiveStatus: c.effective_status,
      swimlane,
      dailyBudget: c.daily_budget ? parseInt(c.daily_budget) : null,
      lifetimeBudget: c.lifetime_budget ? parseInt(c.lifetime_budget) : null,
      createdAt: c.created_time,
      updatedAt: now,
    }).onConflictDoUpdate({
      target: metaCampaigns.id,
      set: {
        name: c.name,
        status: c.status,
        effectiveStatus: c.effective_status,
        swimlane,
        dailyBudget: c.daily_budget ? parseInt(c.daily_budget) : null,
        updatedAt: now,
      },
    });
    count++;
  }

  return count;
}

export async function syncMetaAdsets(): Promise<number> {
  const accountId = getAccountId();
  const data = await fetchAllPages<{
    id: string;
    campaign_id?: string;
    name: string;
    status?: string;
    effective_status?: string;
    daily_budget?: string;
    start_time?: string;
    targeting?: unknown;
  }>(`${accountId}/adsets`, {
    fields: 'id,name,campaign_id,status,effective_status,daily_budget,optimization_goal,billing_event,start_time,targeting',
    filtering: JSON.stringify([{ field: 'effective_status', operator: 'IN', value: ['ACTIVE'] }]),
    limit: '100',
  });

  let count = 0;
  for (const a of data) {
    await db.insert(metaAdsets).values({
      id: a.id,
      campaignId: a.campaign_id,
      name: a.name,
      status: a.status,
      effectiveStatus: a.effective_status,
      dailyBudget: a.daily_budget ? parseInt(a.daily_budget) : null,
      targetingJson: a.targeting ? JSON.stringify(a.targeting) : null,
      createdAt: a.start_time,
    }).onConflictDoUpdate({
      target: metaAdsets.id,
      set: {
        name: a.name,
        status: a.status,
        effectiveStatus: a.effective_status,
        dailyBudget: a.daily_budget ? parseInt(a.daily_budget) : null,
      },
    });
    count++;
  }

  return count;
}

function extractActionValue(actions: Array<{ action_type?: string; value?: string }> | undefined, actionType: string): number {
  if (!actions) return 0;
  const action = actions.find((a) => a.action_type === actionType);
  return action?.value ? parseInt(action.value) || 0 : 0;
}

function extractFirstActionValue(
  actions: Array<{ action_type?: string; value?: string }> | undefined,
  actionTypes: string[],
): number {
  for (const actionType of actionTypes) {
    const value = extractActionValue(actions, actionType);
    if (value > 0) return value;
  }
  return 0;
}

function parseIntSafe(value: string | undefined): number {
  return value ? parseInt(value) || 0 : 0;
}

function parseFloatSafe(value: string | undefined): number {
  return value ? parseFloat(value) || 0 : 0;
}

export async function syncMetaInsights(
  level: 'campaign' | 'adset' | 'ad',
  since: string,
  until: string
): Promise<number> {
  if (level !== 'campaign') {
    console.log(`[meta] skipping ${level} insights; campaign-level sync is the supported production path`);
    return 0;
  }

  const accountId = getAccountId();
  const fields = 'campaign_id,campaign_name,spend,impressions,clicks,actions,date_start,date_stop';

  const firstUrl = new URL(`${BASE_URL}/${accountId}/insights`);
  firstUrl.searchParams.set('access_token', getToken());
  firstUrl.searchParams.set('fields', fields);
  firstUrl.searchParams.set('level', 'campaign');
  firstUrl.searchParams.set('time_range', JSON.stringify({ since, until }));
  firstUrl.searchParams.set('limit', '500');
  logMetaRequest('campaign insights request', firstUrl);

  const data: Array<{
    campaign_id: string;
    campaign_name?: string;
    date_start: string;
    date_stop?: string;
    spend?: string;
    impressions?: string;
    clicks?: string;
    actions?: Array<{ action_type?: string; value?: string }>;
  }> = [];

  let nextUrl: string | null = firstUrl.toString();
  while (nextUrl) {
    const res = await fetch(nextUrl);
    if (!res.ok) {
      const body = await res.text();
      console.error(`[meta] campaign insights failed ${res.status}: ${body}`);
      throw new Error(`Meta API error ${res.status}: ${body}`);
    }
    const json = await res.json() as MetaPagedResponse<Record<string, unknown>>;
    data.push(...((json.data || []) as typeof data));
    nextUrl = json.paging?.next || null;
  }

  const totals = data.reduce(
    (acc, row) => {
      acc.spend += parseFloatSafe(row.spend);
      acc.impressions += parseIntSafe(row.impressions);
      acc.clicks += parseIntSafe(row.clicks);
      return acc;
    },
    { spend: 0, impressions: 0, clicks: 0 },
  );
  console.log(
    `[meta] campaign insights rows=${data.length} totals spend=${totals.spend.toFixed(2)} impressions=${totals.impressions} clicks=${totals.clicks}`,
  );

  const now = new Date().toISOString();
  let count = 0;

  for (const row of data) {
    const leads = extractActionValue(row.actions, 'lead') +
      extractActionValue(row.actions, 'onsite_conversion.lead_grouped') +
      extractActionValue(row.actions, 'offsite_conversion.fb_pixel_lead');
    const messagingConvos = extractFirstActionValue(row.actions, [
      'onsite_conversion.messaging_conversation_started_7d',
      'onsite_conversion.total_messaging_connection',
      'onsite_conversion.messaging_first_reply',
    ]);
    const linkClicks = extractActionValue(row.actions, 'link_click');

    await db.insert(metaDailyStats).values({
      campaignId: row.campaign_id,
      campaignName: row.campaign_name,
      adsetId: '',
      adsetName: null,
      adId: '',
      adName: null,
      date: row.date_stop || row.date_start,
      spend: parseFloatSafe(row.spend),
      impressions: parseIntSafe(row.impressions),
      reach: 0,
      clicks: parseIntSafe(row.clicks),
      linkClicks,
      ctr: 0,
      cpc: 0,
      cpm: 0,
      leads,
      messagingConversations: messagingConvos,
      videoViews: 0,
      frequency: 0,
      actionsJson: row.actions ? JSON.stringify(row.actions) : null,
      level,
      fetchedAt: now,
    }).onConflictDoUpdate({
      target: [metaDailyStats.campaignId, metaDailyStats.adsetId, metaDailyStats.adId, metaDailyStats.date, metaDailyStats.level],
      set: {
        spend: parseFloatSafe(row.spend),
        impressions: parseIntSafe(row.impressions),
        reach: 0,
        clicks: parseIntSafe(row.clicks),
        linkClicks,
        ctr: 0,
        cpc: 0,
        cpm: 0,
        leads,
        messagingConversations: messagingConvos,
        videoViews: 0,
        frequency: 0,
        actionsJson: row.actions ? JSON.stringify(row.actions) : null,
        fetchedAt: now,
      },
    });
    count++;
  }

  return count;
}

export async function refreshMetaData(since?: string, until?: string): Promise<{
  campaigns: number;
  adsets: number;
  campaignInsights: number;
  adsetInsights: number;
}> {
  const now = nowIST();
  const s = since || formatDate(new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000));
  const u = until || formatDate(now);

  const campaigns = await syncMetaCampaigns();
  // Adset reads are not required for the overview KPIs and have triggered
  // transient Meta API failures in production. Keep this first-pass sync aligned
  // with the manually verified campaign-level insights request.
  const adsets = 0;
  const campaignInsights = await syncMetaInsights('campaign', s, u);
  const adsetInsights = 0;

  return { campaigns, adsets, campaignInsights, adsetInsights };
}
