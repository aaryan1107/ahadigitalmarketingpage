import { Hono } from 'hono';
import { sqlite } from '../db/connection.js';
import { getDateRange, SQL_GLOB_ISO_DATETIME_PREFIX } from '../lib/date-utils.js';
import { NEODOVE_FLOOR_SQL } from '../lib/analysis-config.js';

export const leadRoutes = new Hono();

const WEBSITE_LEAD_STAGE_IDS = [
  'web.callback_form_completion',
  'web.billing_details_clicked',
  'web.purchase_wizard_completion_bank',
  'web.purchase_wizard_completion_razorpay',
];

function clean(value: unknown) {
  return String(value ?? '').trim();
}

function inferSwimlane(campaignName: string, source: string) {
  const value = `${campaignName} ${source}`.toLowerCase();
  if (/\b(lane[_-]?a|swimlane[_-]?a|discovery)\b/.test(value)) return 'A';
  if (/\b(lane[_-]?b|swimlane[_-]?b|consideration|compat|callback|website)\b/.test(value)) return 'B';
  if (/\b(lane[_-]?c|swimlane[_-]?c|whatsapp|conversion)\b/.test(value)) return 'C';
  if (/\b(lane[_-]?d|swimlane[_-]?d|rescue|remarket|retarget)\b/.test(value)) return 'D';
  return 'B';
}

function getMetaMessagingLeadRows(since: string, until: string) {
  return sqlite.prepare(`
    SELECT
      mds.date,
      COALESCE(mc.name, mds.campaign_name, mds.campaign_id, 'Meta campaign') as campaign_name,
      COALESCE(mc.swimlane, 'B') as swimlane,
      COALESCE(SUM(NULLIF(mds.messaging_conversations, 0)), SUM(mds.leads), 0) as count
    FROM meta_daily_stats mds
    LEFT JOIN meta_campaigns mc ON mc.id = mds.campaign_id
    WHERE mds.level = 'campaign'
      AND mds.date >= ? AND mds.date <= ?
    GROUP BY mds.date, COALESCE(mc.name, mds.campaign_name, mds.campaign_id, 'Meta campaign'), COALESCE(mc.swimlane, 'B')
    HAVING count > 0
    ORDER BY mds.date DESC
  `).all(since, until) as Array<{
    date: string;
    campaign_name: string;
    swimlane: string;
    count: number;
  }>;
}

// Website / Streamlit funnel lead ingest.
// Optional security: set LEAD_INGEST_KEY and send it as x-aha-lead-key.
leadRoutes.post('/website', async (c) => {
  const expectedKey = process.env.LEAD_INGEST_KEY;
  if (expectedKey && c.req.header('x-aha-lead-key') !== expectedKey) {
    return c.json({ error: 'Unauthorized lead ingest request' }, 401);
  }

  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'Invalid JSON body' }, 400);

  const contactName = clean(body.fullName ?? body.name);
  const contactNumber = clean(body.phone ?? body.contactNumber);
  if (!contactNumber) return c.json({ error: 'phone is required' }, 400);

  const now = new Date().toISOString();
  const utmSource = clean(body.utmSource) || 'direct';
  const utmMedium = clean(body.utmMedium);
  const utmCampaign = clean(body.utmCampaign);
  const sourceLabel = clean(body.sourceLabel) || utmSource;
  const campaignName = utmCampaign || `aha_streamlit_${utmSource || 'direct'}`;
  const swimlane = clean(body.swimlane) || inferSwimlane(campaignName, utmSource);
  const carBrand = clean(body.carBrand);
  const carName = clean(body.carModel);
  const remarks = JSON.stringify({
    city: clean(body.city),
    preferredContactTime: clean(body.preferredContactTime),
    message: clean(body.message),
    compatibilityStatus: clean(body.compatibilityStatus),
    compatibilityScore: body.compatibilityScore ?? null,
    useCase: clean(body.useCase),
    budget: clean(body.budget),
    utm: {
      source: utmSource,
      medium: utmMedium,
      campaign: utmCampaign,
      content: clean(body.utmContent),
      term: clean(body.utmTerm),
    },
  });

  sqlite.prepare(`
    INSERT INTO neodove_leads (
      contact_name, contact_number, contact_email, creation_date,
      lead_status, lead_stage, lead_tag, campaign_name, source_type, source_name,
      call_attempt_count, dispose_remarks, car_brand, car_name, car_variant,
      swimlane, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, 'Uncontacted', 'OPEN', 'website-lead', ?, 'website', ?, 0, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(contact_number) DO UPDATE SET
      contact_name = excluded.contact_name,
      contact_email = COALESCE(excluded.contact_email, neodove_leads.contact_email),
      campaign_name = excluded.campaign_name,
      source_type = excluded.source_type,
      source_name = excluded.source_name,
      dispose_remarks = excluded.dispose_remarks,
      car_brand = excluded.car_brand,
      car_name = excluded.car_name,
      car_variant = excluded.car_variant,
      swimlane = excluded.swimlane,
      updated_at = excluded.updated_at
  `).run(
    contactName || null,
    contactNumber,
    clean(body.email) || null,
    now,
    campaignName,
    `streamlit_funnel:${sourceLabel}`,
    remarks,
    carBrand || null,
    carName || null,
    clean(body.variantYear) || null,
    swimlane,
    now,
    now
  );

  const lead = sqlite.prepare(`
    SELECT id, contact_name, contact_number, creation_date, lead_status,
      campaign_name, source_type, source_name, car_brand, car_name, swimlane
    FROM neodove_leads
    WHERE contact_number = ?
  `).get(contactNumber);

  return c.json({ ok: true, lead });
});

// Pipeline summary
leadRoutes.get('/pipeline', (c) => {
  const range = c.req.query('range') || '90d';
  const { since, until } = getDateRange(range);

  const pipeline = sqlite.prepare(`
    SELECT
      lead_status,
      lead_stage,
      lead_tag,
      COUNT(*) as count
    FROM neodove_leads
    WHERE swimlane IS NOT NULL
      AND ${NEODOVE_FLOOR_SQL}
      AND creation_date IS NOT NULL
      AND creation_date GLOB '${SQL_GLOB_ISO_DATETIME_PREFIX}'
      AND substr(creation_date, 1, 10) >= ? AND substr(creation_date, 1, 10) <= ?
    GROUP BY lead_status, lead_stage, lead_tag
  `).all(since, until);

  // Aggregate into pipeline stages
  const stages: Record<string, number> = {
    uncontacted: 0,
    inProgress: 0,
    hot: 0,
    converted: 0,
    lost: 0,
  };

  for (const row of pipeline as any[]) {
    const status = (row.lead_status || '').toLowerCase();
    const stage = (row.lead_stage || '').toLowerCase();

    if (status === 'uncontacted') stages.uncontacted += row.count;
    else if (status === 'in-progress') stages.inProgress += row.count;
    else if (status === 'lost' || stage === 'lost') stages.lost += row.count;
    else if (stage === 'converted') stages.converted += row.count;

    if (row.lead_tag === 'hot-lead' || stage === 'hot lead') stages.hot += row.count;
  }

  const historicalWebsiteLeads = sqlite.prepare(`
    SELECT COUNT(*) as count
    FROM journey_sessions js
    LEFT JOIN neodove_leads nl ON nl.contact_number = js.contact_number
    WHERE nl.id IS NULL
      AND js.contact_number IS NOT NULL
      AND js.contact_number != ''
      AND js.exit_stage_id IN (${WEBSITE_LEAD_STAGE_IDS.map(() => '?').join(', ')})
      AND substr(js.started_at, 1, 10) >= ? AND substr(js.started_at, 1, 10) <= ?
  `).get(...WEBSITE_LEAD_STAGE_IDS, since, until) as { count: number };
  stages.uncontacted += historicalWebsiteLeads.count || 0;

  if (Object.values(stages).every((count) => count === 0)) {
    const metaMessagingCount = getMetaMessagingLeadRows(since, until)
      .reduce((sum, row) => sum + (row.count || 0), 0);
    stages.uncontacted += metaMessagingCount;
  }

  // Lead velocity
  const velocity = sqlite.prepare(`
    SELECT
      AVG(CASE
        WHEN first_call_attempt IS NOT NULL AND creation_date IS NOT NULL
        THEN julianday(first_call_attempt) - julianday(creation_date)
        ELSE NULL
      END) * 24 as avg_hours_to_first_contact,
      COUNT(CASE
        WHEN first_call_attempt IS NOT NULL AND creation_date IS NOT NULL
          AND (julianday(first_call_attempt) - julianday(creation_date)) <= 1
        THEN 1 ELSE NULL
      END) * 100.0 / NULLIF(COUNT(*), 0) as contact_rate_24h
    FROM neodove_leads
    WHERE swimlane IS NOT NULL
      AND ${NEODOVE_FLOOR_SQL}
      AND creation_date IS NOT NULL
      AND creation_date GLOB '${SQL_GLOB_ISO_DATETIME_PREFIX}'
      AND substr(creation_date, 1, 10) >= ? AND substr(creation_date, 1, 10) <= ?
  `).get(since, until);

  // By assignee (includes won, revenue, velocity)
  const byAssignee = sqlite.prepare(`
    SELECT
      COALESCE(assigned_to, 'Unassigned') as assignee,
      COUNT(*) as total,
      SUM(CASE WHEN lead_status = 'In-Progress' THEN 1 ELSE 0 END) as in_progress,
      SUM(CASE WHEN lead_tag = 'hot-lead' OR LOWER(lead_stage) = 'hot lead' THEN 1 ELSE 0 END) as hot,
      SUM(CASE WHEN lead_stage = 'CONVERTED' OR lead_status = 'Converted' THEN 1 ELSE 0 END) as won,
      SUM(CASE WHEN lead_status = 'Lost' OR lead_stage = 'LOST' THEN 1 ELSE 0 END) as lost,
      COALESCE(SUM(CASE WHEN deal_amount > 0 THEN deal_amount ELSE 0 END), 0) as revenue,
      AVG(CASE
        WHEN first_call_attempt IS NOT NULL AND creation_date IS NOT NULL
        THEN (julianday(first_call_attempt) - julianday(creation_date)) * 24
        ELSE NULL
      END) as avg_hours_to_first_contact,
      COUNT(CASE
        WHEN first_call_attempt IS NOT NULL AND creation_date IS NOT NULL
          AND (julianday(first_call_attempt) - julianday(creation_date)) <= 1
        THEN 1 ELSE NULL
      END) * 100.0 / NULLIF(COUNT(*), 0) as contact_rate_24h
    FROM neodove_leads
    WHERE swimlane IS NOT NULL
      AND ${NEODOVE_FLOOR_SQL}
      AND creation_date IS NOT NULL
      AND creation_date GLOB '${SQL_GLOB_ISO_DATETIME_PREFIX}'
      AND substr(creation_date, 1, 10) >= ? AND substr(creation_date, 1, 10) <= ?
    GROUP BY assigned_to
    ORDER BY total DESC
    LIMIT 20
  `).all(since, until);

  return c.json({ range: { since, until }, stages, velocity, byAssignee });
});

// Lead list (paginated)
leadRoutes.get('/', (c) => {
  const range = c.req.query('range') || '90d';
  const { since, until } = getDateRange(range);
  const page = parseInt(c.req.query('page') || '1');
  const pageSize = parseInt(c.req.query('pageSize') || '50');
  const status = c.req.query('status');
  const swimlane = c.req.query('swimlane');
  const campaign = c.req.query('campaign');
  const assignee = c.req.query('assignee');
  const offset = (page - 1) * pageSize;

  const clauses = [
    'swimlane IS NOT NULL',
    NEODOVE_FLOOR_SQL,
    'creation_date IS NOT NULL',
    `creation_date GLOB '${SQL_GLOB_ISO_DATETIME_PREFIX}'`,
    'substr(creation_date, 1, 10) >= ?',
    'substr(creation_date, 1, 10) <= ?',
  ];
  const params: Array<string | number> = [since, until];
  const sessionClauses = [
    'nl.id IS NULL',
    'js.contact_number IS NOT NULL',
    "js.contact_number != ''",
    `js.exit_stage_id IN (${WEBSITE_LEAD_STAGE_IDS.map(() => '?').join(', ')})`,
    'substr(js.started_at, 1, 10) >= ?',
    'substr(js.started_at, 1, 10) <= ?',
  ];
  const sessionParams: Array<string | number> = [...WEBSITE_LEAD_STAGE_IDS, since, until];

  if (status) {
    clauses.push('lead_status = ?');
    params.push(status);
    sessionClauses.push(status === 'Website lead' ? '1 = 1' : '1 = 0');
  }
  if (swimlane) {
    clauses.push('swimlane = ?');
    params.push(swimlane);
    sessionClauses.push('COALESCE(js.swimlane, ?) = ?');
    sessionParams.push(swimlane, swimlane);
  }
  if (campaign) {
    clauses.push('campaign_name LIKE ?');
    params.push(`%${campaign}%`);
    sessionClauses.push("COALESCE(js.utm_campaign, js.campaign_id, 'ahanexcruise.com') LIKE ?");
    sessionParams.push(`%${campaign}%`);
  }
  if (assignee) {
    clauses.push('assigned_to LIKE ?');
    params.push(`%${assignee}%`);
    sessionClauses.push('1 = 0');
  }

  const where = `WHERE ${clauses.join(' AND ')}`;
  const sessionWhere = `WHERE ${sessionClauses.join(' AND ')}`;

  const totalNeodove = (sqlite.prepare(`SELECT COUNT(*) as c FROM neodove_leads ${where}`).get(...params) as any).c;
  const totalWebsiteSessions = (sqlite.prepare(`
    SELECT COUNT(*) as c
    FROM journey_sessions js
    LEFT JOIN neodove_leads nl ON nl.contact_number = js.contact_number
    ${sessionWhere}
  `).get(...sessionParams) as any).c;
  let total = totalNeodove + totalWebsiteSessions;

  let leads = sqlite.prepare(`
    SELECT id, contact_name, contact_number, creation_date, lead_status, lead_stage,
      lead_tag, assigned_to, campaign_name, source_type, deal_amount,
      call_attempt_count, last_call_date, last_call_status, car_brand, car_name, swimlane
    FROM neodove_leads
    ${where}
    UNION ALL
    SELECT
      -js.id as id,
      NULL as contact_name,
      js.contact_number,
      js.started_at as creation_date,
      'Website lead' as lead_status,
      js.exit_stage_id as lead_stage,
      'website-lead' as lead_tag,
      NULL as assigned_to,
      COALESCE(js.utm_campaign, js.campaign_id, 'ahanexcruise.com') as campaign_name,
      'website' as source_type,
      0 as deal_amount,
      0 as call_attempt_count,
      NULL as last_call_date,
      NULL as last_call_status,
      NULL as car_brand,
      NULL as car_name,
      COALESCE(js.swimlane, 'B') as swimlane
    FROM journey_sessions js
    LEFT JOIN neodove_leads nl ON nl.contact_number = js.contact_number
    ${sessionWhere}
    ORDER BY creation_date DESC
    LIMIT ? OFFSET ?
  `).all(...params, ...sessionParams, pageSize, offset) as any[];

  if (total === 0 && !status && !swimlane && !campaign && !assignee) {
    const metaRows = getMetaMessagingLeadRows(since, until);
    const syntheticLeads = metaRows.flatMap((row, rowIndex) =>
      Array.from({ length: row.count || 0 }, (_, index) => ({
        id: -100000 - rowIndex * 1000 - index,
        contact_name: 'Meta messaging conversation',
        contact_number: 'Phone not captured',
        creation_date: `${row.date}T00:00:00.000Z`,
        lead_status: 'Meta messaging',
        lead_stage: 'MESSAGING_CONVERSATION',
        lead_tag: 'meta-messaging-lead',
        assigned_to: null,
        campaign_name: row.campaign_name,
        source_type: 'meta',
        deal_amount: null,
        call_attempt_count: 0,
        last_call_date: null,
        last_call_status: null,
        car_brand: null,
        car_name: null,
        swimlane: row.swimlane,
      }))
    );
    total = syntheticLeads.length;
    leads = syntheticLeads.slice(offset, offset + pageSize);
  }
  return c.json({
    range: { since, until },
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
    leads,
  });
});

// Loss reasons breakdown
leadRoutes.get('/loss-reasons', (c) => {
  const range = c.req.query('range') || '90d';
  const { since, until } = getDateRange(range);

  const reasons = sqlite.prepare(`
    SELECT
      COALESCE(lead_closed_reason, call_not_connected_reason, lead_tag, 'unknown') as reason,
      COUNT(*) as count
    FROM neodove_leads
    WHERE swimlane IS NOT NULL
      AND ${NEODOVE_FLOOR_SQL}
      AND (lead_status = 'Lost' OR lead_stage = 'LOST')
      AND creation_date IS NOT NULL
      AND creation_date GLOB '${SQL_GLOB_ISO_DATETIME_PREFIX}'
      AND substr(creation_date, 1, 10) >= ? AND substr(creation_date, 1, 10) <= ?
    GROUP BY reason
    ORDER BY count DESC
  `).all(since, until);

  return c.json({ range: { since, until }, reasons });
});
