import { sqliteTable, text, integer, real, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const metaCampaigns = sqliteTable('meta_campaigns', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  objective: text('objective'),
  status: text('status'),
  effectiveStatus: text('effective_status'),
  swimlane: text('swimlane'), // A, B, C, D
  dailyBudget: integer('daily_budget'),
  lifetimeBudget: integer('lifetime_budget'),
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
});

export const metaAdsets = sqliteTable('meta_adsets', {
  id: text('id').primaryKey(),
  campaignId: text('campaign_id').references(() => metaCampaigns.id),
  name: text('name').notNull(),
  status: text('status'),
  effectiveStatus: text('effective_status'),
  dailyBudget: integer('daily_budget'),
  targetingJson: text('targeting_json'),
  createdAt: text('created_at'),
});

export const metaDailyStats = sqliteTable('meta_daily_stats', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  campaignId: text('campaign_id').notNull(),
  campaignName: text('campaign_name'),
  adsetId: text('adset_id'),
  adsetName: text('adset_name'),
  adId: text('ad_id'),
  adName: text('ad_name'),
  date: text('date').notNull(), // YYYY-MM-DD
  spend: real('spend').default(0),
  impressions: integer('impressions').default(0),
  reach: integer('reach').default(0),
  clicks: integer('clicks').default(0),
  linkClicks: integer('link_clicks').default(0),
  ctr: real('ctr').default(0),
  cpc: real('cpc').default(0),
  cpm: real('cpm').default(0),
  leads: integer('leads').default(0),
  messagingConversations: integer('messaging_conversations').default(0),
  videoViews: integer('video_views').default(0),
  frequency: real('frequency').default(0),
  actionsJson: text('actions_json'),
  level: text('level').notNull(), // 'campaign' | 'adset' | 'ad'
  fetchedAt: text('fetched_at'),
}, (table) => [
  uniqueIndex('meta_daily_stats_unique').on(
    table.campaignId, table.adsetId, table.adId, table.date, table.level
  ),
]);

export const neodoveLeads = sqliteTable('neodove_leads', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  contactName: text('contact_name'),
  contactNumber: text('contact_number').unique(),
  contactEmail: text('contact_email'),
  creationDate: text('creation_date'),
  firstCallAttempt: text('first_call_attempt'),
  leadStatus: text('lead_status'), // Uncontacted, In-Progress, Lost
  leadStage: text('lead_stage'), // OPEN, LOST
  leadTag: text('lead_tag'),
  assignedTo: text('assigned_to'),
  campaignName: text('campaign_name'),
  sourceType: text('source_type'),
  sourceName: text('source_name'),
  dealAmount: real('deal_amount'),
  callAttemptCount: integer('call_attempt_count').default(0),
  lastCallDate: text('last_call_date'),
  lastCallStatus: text('last_call_status'),
  leadClosedReason: text('lead_closed_reason'),
  callNotConnectedReason: text('call_not_connected_reason'),
  nextFollowupDate: text('next_followup_date'),
  disposeRemarks: text('dispose_remarks'),
  carBrand: text('car_brand'),
  carName: text('car_name'),
  carVariant: text('car_variant'),
  transmission: text('transmission'),
  fuelType: text('fuel_type'),
  makeYear: text('make_year'),
  swimlane: text('swimlane'), // A, B, C, D
  createdAt: text('created_at'),
  updatedAt: text('updated_at'),
});

export const ga4Daily = sqliteTable('ga4_daily', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  date: text('date').notNull(),
  sessions: integer('sessions').default(0),
  pageviews: integer('pageviews').default(0),
  users: integer('users').default(0),
  newUsers: integer('new_users').default(0),
  bounceRate: real('bounce_rate'),
  avgSessionDuration: real('avg_session_duration'),
  widgetStarts: integer('widget_starts').default(0),
  widgetCompletions: integer('widget_completions').default(0),
  compatibilityChecks: integer('compatibility_checks').default(0),
  source: text('source'),
  medium: text('medium'),
  campaign: text('campaign'),
  fetchedAt: text('fetched_at'),
}, (table) => [
  uniqueIndex('ga4_daily_unique').on(table.date, table.source, table.medium, table.campaign),
]);

export const funnelDaily = sqliteTable('funnel_daily', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  date: text('date').notNull(),
  swimlane: text('swimlane').notNull(), // A, B, C, D, ALL
  spend: real('spend').default(0),
  impressions: integer('impressions').default(0),
  clicks: integer('clicks').default(0),
  websiteSessions: integer('website_sessions').default(0),
  widgetStarts: integer('widget_starts').default(0),
  widgetCompletions: integer('widget_completions').default(0),
  leadsCreated: integer('leads_created').default(0),
  leadsContacted: integer('leads_contacted').default(0),
  leadsHot: integer('leads_hot').default(0),
  leadsConverted: integer('leads_converted').default(0),
  leadsLost: integer('leads_lost').default(0),
  revenue: real('revenue').default(0),
  costPerLead: real('cost_per_lead'),
  costPerQualifiedLead: real('cost_per_qualified_lead'),
  costPerSale: real('cost_per_sale'),
}, (table) => [
  uniqueIndex('funnel_daily_unique').on(table.date, table.swimlane),
]);

export const swimlaneOverrides = sqliteTable('swimlane_overrides', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  matchType: text('match_type').notNull(), // 'campaign_id' | 'campaign_name' | 'neodove_campaign'
  matchValue: text('match_value').notNull(),
  swimlane: text('swimlane').notNull(),
  createdAt: text('created_at'),
});

export const webhookLog = sqliteTable('webhook_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  eventType: text('event_type'),
  payload: text('payload'),
  receivedAt: text('received_at'),
  processed: integer('processed').default(0),
});

export const syncRuns = sqliteTable('sync_runs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  source: text('source').notNull(),
  trigger: text('trigger').notNull(),
  status: text('status').notNull(),
  startedAt: text('started_at').notNull(),
  finishedAt: text('finished_at'),
  rangeSince: text('range_since'),
  rangeUntil: text('range_until'),
  rowCountsJson: text('row_counts_json'),
  errorSummary: text('error_summary'),
});

export const campaignBudgetSnapshots = sqliteTable('campaign_budget_snapshots', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  campaignId: text('campaign_id').notNull(),
  campaignName: text('campaign_name'),
  swimlane: text('swimlane'),
  effectiveStatus: text('effective_status'),
  dailyBudget: integer('daily_budget'),
  lifetimeBudget: integer('lifetime_budget'),
  snapshottedAt: text('snapshotted_at').notNull(),
  syncRunId: integer('sync_run_id'),
});

export const sourceFreshness = sqliteTable('source_freshness', {
  source: text('source').primaryKey(),
  lastAttemptedAt: text('last_attempted_at'),
  lastSucceededAt: text('last_succeeded_at'),
  status: text('status'),
  lastErrorSummary: text('last_error_summary'),
  lastRowCountsJson: text('last_row_counts_json'),
  lastRangeSince: text('last_range_since'),
  lastRangeUntil: text('last_range_until'),
  updatedAt: text('updated_at'),
});

export const pathEvents = sqliteTable('path_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  eventId: text('event_id').notNull(), // canonical stageId e.g. 'meta.impression'
  pathType: text('path_type'), // 'website_widget' | 'website_callback' | 'whatsapp' | 'instant_form' | 'offline'
  sessionId: text('session_id'), // journey session identifier
  campaignId: text('campaign_id'),
  campaignName: text('campaign_name'),
  swimlane: text('swimlane'), // A, B, C, D
  source: text('source').notNull(), // 'meta' | 'neodove' | 'web' | 'whatsapp' | 'ga4'
  eventDate: text('event_date').notNull(), // YYYY-MM-DD
  eventTs: text('event_ts'), // ISO timestamp if available
  pagePath: text('page_path'), // URL path for web events
  stepId: text('step_id'), // step identifier within multi-step forms/widgets
  propertiesJson: text('properties_json'), // arbitrary event properties
  createdAt: text('created_at'),
});

export const journeySessions = sqliteTable('journey_sessions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  sessionId: text('session_id').notNull().unique(),
  pathType: text('path_type'), // dominant path type for this journey
  firstTouchSource: text('first_touch_source'), // UTM source / Meta campaign at first touch
  lastTouchSource: text('last_touch_source'), // UTM source at conversion
  landingPage: text('landing_page'), // first landing page URL path
  exitStageId: text('exit_stage_id'), // last canonical stage reached before drop-off
  campaignId: text('campaign_id'),
  swimlane: text('swimlane'),
  utmSource: text('utm_source'),
  utmMedium: text('utm_medium'),
  utmCampaign: text('utm_campaign'),
  utmContent: text('utm_content'),
  contactNumber: text('contact_number'), // phone number from form submission — enables exact NeoDove lead match
  startedAt: text('started_at'),
  lastSeenAt: text('last_seen_at'),
  converted: integer('converted').default(0), // 0 | 1
  neodoveLeadId: integer('neodove_lead_id'), // FK to neodove_leads.id once stitched (TODO-006)
  createdAt: text('created_at'),
});
