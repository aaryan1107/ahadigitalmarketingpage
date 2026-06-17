/**
 * Canonical end-to-end acquisition path taxonomy for AHA Automotive.
 *
 * This module is the single authoritative reference for:
 * - Path types (acquisition journey categories)
 * - Stage IDs and labels (funnel steps, ordered by depth)
 * - Data source for each stage
 * - Whether data is currently available vs a design gap awaiting TODO-005
 *
 * Stage IDs must never be renamed once assigned — drop-off calculations
 * depend on stable identifiers across time.
 */

export type PathTypeId =
  | 'website_widget'
  | 'website_callback'
  | 'whatsapp'
  | 'instant_form'
  | 'offline';

export type StageSource = 'meta' | 'neodove' | 'web' | 'whatsapp';

export interface PathType {
  id: PathTypeId;
  label: string;
  description: string;
  /** Swimlanes this path type is primarily associated with */
  primarySwimlanes: string[];
  /** Ordered list of stageIds that describe this journey */
  stageSequence: string[];
}

export interface PathStage {
  stageId: string;
  label: string;
  description: string;
  source: StageSource;
  /** Whether data exists in the current schema to populate this stage */
  available: boolean;
  /** If not available, reason / what is needed */
  gapReason?: string;
  /** SQL column/expression that produces the count for this stage, if available */
  metricExpression?: string;
  /** Which path types this stage appears in */
  pathTypes: PathTypeId[];
}

export const PATH_TYPES: PathType[] = [
  {
    id: 'website_widget',
    label: 'Website Widget',
    description: 'Meta click → landing page → widget interaction → lead created in NeoDove',
    primarySwimlanes: ['A', 'B'],
    stageSequence: [
      'meta.impression',
      'meta.link_click',
      'meta.landing_page_view',
      'web.session',
      'web.product_view',
      'web.insight_button_click',
      'web.check_compatibility_click',
      'web.device_selection_clicked',
      'web.plan_section_clicked',
      'web.dial_selection_clicked',
      'web.installation_type_clicked',
      'web.billing_details_clicked',
      'web.purchase_wizard_completion_razorpay',
      'web.purchase_wizard_completion_bank',
      'nd.lead_created',
      'nd.lead_assigned',
      'nd.first_call_attempted',
      'nd.lead_in_progress',
      'nd.lead_hot',
      'nd.lead_converted',
    ],
  },
  {
    id: 'website_callback',
    label: 'Website Callback',
    description: 'Meta click → landing page → callback request form → lead created in NeoDove',
    primarySwimlanes: ['A', 'B'],
    stageSequence: [
      'meta.impression',
      'meta.link_click',
      'meta.landing_page_view',
      'web.session',
      'web.insight_button_click',
      'web.connect_with_aha_dost_click',
      'web.callback_form_completion',
      'nd.lead_created',
      'nd.lead_assigned',
      'nd.first_call_attempted',
      'nd.lead_in_progress',
      'nd.lead_hot',
      'nd.lead_converted',
    ],
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp / Messaging',
    description: 'Meta messaging ad → WhatsApp conversation → lead created in NeoDove',
    primarySwimlanes: ['C'],
    stageSequence: [
      'meta.impression',
      'meta.click',
      'meta.messaging_start',
      'wa.conv_started',
      'wa.intent_expressed',
      'nd.lead_created',
      'nd.lead_assigned',
      'nd.first_call_attempted',
      'nd.lead_in_progress',
      'nd.lead_hot',
      'nd.lead_converted',
    ],
  },
  {
    id: 'instant_form',
    label: 'Instant Lead Form',
    description: 'Meta click → Meta native lead form → lead created in NeoDove via webhook',
    primarySwimlanes: ['B', 'C'],
    stageSequence: [
      'meta.impression',
      'meta.click',
      'meta.lead_form_open',
      'meta.lead_form_submit',
      'nd.lead_created',
      'nd.lead_assigned',
      'nd.first_call_attempted',
      'nd.lead_in_progress',
      'nd.lead_hot',
      'nd.lead_converted',
    ],
  },
  {
    id: 'offline',
    label: 'Offline / Walk-in',
    description: 'Walk-in or offline referral → NeoDove lead (no digital attribution)',
    primarySwimlanes: ['C', 'D'],
    stageSequence: [
      'nd.lead_created',
      'nd.lead_assigned',
      'nd.first_call_attempted',
      'nd.lead_in_progress',
      'nd.lead_hot',
      'nd.lead_converted',
    ],
  },
];

export const PATH_STAGES: PathStage[] = [
  // ── Meta Delivery Stages ──────────────────────────────────────────────────
  {
    stageId: 'meta.impression',
    label: 'Impression Served',
    description: 'Ad shown to a user on Meta (Facebook/Instagram)',
    source: 'meta',
    available: true,
    metricExpression: 'SUM(impressions)',
    pathTypes: ['website_widget', 'website_callback', 'whatsapp', 'instant_form'],
  },
  {
    stageId: 'meta.reach',
    label: 'Unique Reach',
    description: 'Number of unique users who saw the ad',
    source: 'meta',
    available: true,
    metricExpression: 'SUM(reach)',
    pathTypes: ['website_widget', 'website_callback', 'whatsapp', 'instant_form'],
  },
  {
    stageId: 'meta.click',
    label: 'Ad Click (All)',
    description: 'Any click on the ad (includes page likes, reactions)',
    source: 'meta',
    available: true,
    metricExpression: 'SUM(clicks)',
    pathTypes: ['website_widget', 'website_callback', 'whatsapp', 'instant_form'],
  },
  {
    stageId: 'meta.link_click',
    label: 'Link Click',
    description: 'Click on the ad link (website destination or WhatsApp)',
    source: 'meta',
    available: true,
    metricExpression: 'SUM(link_clicks)',
    pathTypes: ['website_widget', 'website_callback', 'instant_form'],
  },
  {
    stageId: 'meta.messaging_start',
    label: 'Messaging Conversation Started',
    description: 'User started a WhatsApp or Messenger conversation from the ad',
    source: 'meta',
    available: true,
    metricExpression: 'SUM(messaging_conversations)',
    pathTypes: ['whatsapp'],
  },
  {
    stageId: 'meta.lead_form_open',
    label: 'Lead Form Opened',
    description: 'User opened a Meta Instant Lead Form',
    source: 'meta',
    available: false,
    gapReason: 'Requires extracting leadgen action from actionsJson — not yet computed in funnel_daily',
    pathTypes: ['instant_form'],
  },
  {
    stageId: 'meta.lead_form_submit',
    label: 'Lead Form Submitted',
    description: 'User submitted a Meta Instant Lead Form',
    source: 'meta',
    available: true,
    metricExpression: 'SUM(leads)',
    pathTypes: ['instant_form'],
  },
  {
    stageId: 'meta.landing_page_view',
    label: 'Landing Page View (Meta-measured)',
    description: 'Meta confirmed the user loaded the landing page URL',
    source: 'meta',
    available: true,
    pathTypes: ['website_widget', 'website_callback'],
  },

  // ── Website Path Stages (design gap — awaiting TODO-005) ──────────────────
  {
    stageId: 'web.session',
    label: 'Website Session',
    description: 'User arrived at the website and started a session',
    source: 'web',
    available: false,
    gapReason: 'Requires first-party tracking or GA4 (TODO-005)',
    pathTypes: ['website_widget', 'website_callback'],
  },
  {
    stageId: 'web.product_view',
    label: 'Product Page View',
    description: 'User viewed a vehicle detail or product page',
    source: 'web',
    available: false,
    gapReason: 'Requires first-party tracking or GA4 (TODO-005)',
    pathTypes: ['website_widget', 'website_callback'],
  },
  {
    stageId: 'web.cta_click',
    label: 'CTA Clicked (legacy)',
    description: 'Superseded by web.insight_button_click — kept for backward compat only',
    source: 'web',
    available: false,
    gapReason: 'Superseded by web.insight_button_click (first-party direct tracking)',
    pathTypes: ['website_widget', 'website_callback'],
  },
  {
    stageId: 'web.widget_open',
    label: 'Widget Opened (legacy)',
    description: 'Superseded by web.check_compatibility_click — kept for backward compat only',
    source: 'web',
    available: false,
    gapReason: 'Superseded by web.check_compatibility_click (first-party direct tracking)',
    pathTypes: ['website_widget'],
  },
  {
    stageId: 'web.widget_step_1',
    label: 'Widget Step 1 (legacy)',
    description: 'Generic step — superseded by named steps from first-party tracking',
    source: 'web',
    available: false,
    gapReason: 'Superseded by web.device_selection_clicked',
    pathTypes: ['website_widget'],
  },
  {
    stageId: 'web.widget_step_2',
    label: 'Widget Step 2 (legacy)',
    description: 'Generic step — superseded by named steps from first-party tracking',
    source: 'web',
    available: false,
    gapReason: 'Superseded by web.plan_section_clicked',
    pathTypes: ['website_widget'],
  },
  {
    stageId: 'web.widget_complete',
    label: 'Widget Completed (NeoDove-inferred)',
    description: 'Inferred from NeoDove leads in vehCompatEnquiry campaigns — used until first-party purchase completion events accumulate',
    source: 'web',
    available: true,
    metricExpression: "COUNT(*) WHERE campaign_name IN ('nexcruise_vehCompatEnquiry', 'caros_vehCompatEnquiry')",
    pathTypes: ['website_widget'],
  },
  {
    stageId: 'web.callback_start',
    label: 'Callback Started (legacy)',
    description: 'Superseded by web.connect_with_aha_dost_click — kept for backward compat only',
    source: 'web',
    available: false,
    gapReason: 'Superseded by web.connect_with_aha_dost_click (first-party direct tracking)',
    pathTypes: ['website_callback'],
  },
  {
    stageId: 'web.callback_submit',
    label: 'Callback Submitted (legacy)',
    description: 'Superseded by web.callback_form_completion — kept for backward compat only',
    source: 'web',
    available: false,
    gapReason: 'Superseded by web.callback_form_completion (first-party direct tracking)',
    pathTypes: ['website_callback'],
  },
  // ── First-party website stages (web developer direct tracking) ────────────
  {
    stageId: 'web.insight_button_click',
    label: 'Insights Button Clicked',
    description: 'User opened the detailed insights/savings dialog — first-party from web developer',
    source: 'web',
    available: true,
    pathTypes: ['website_widget', 'website_callback'],
  },
  {
    stageId: 'web.check_compatibility_click',
    label: 'Check Compatibility Clicked',
    description: 'User clicked to check car compatibility (stage 1 of widget) — first-party from web developer',
    source: 'web',
    available: true,
    pathTypes: ['website_widget'],
  },
  {
    stageId: 'web.connect_with_aha_dost_click',
    label: 'Connect with Aha Dost Clicked',
    description: 'User submitted city/Aha Dost connect action to initiate callback — first-party',
    source: 'web',
    available: true,
    pathTypes: ['website_callback'],
  },
  {
    stageId: 'web.device_selection_clicked',
    label: 'Device Selected',
    description: 'User moved past device selection step in the purchase widget — first-party',
    source: 'web',
    available: true,
    pathTypes: ['website_widget'],
  },
  {
    stageId: 'web.plan_section_clicked',
    label: 'Plan Selected',
    description: 'User moved past plan selection step in the purchase widget — first-party',
    source: 'web',
    available: true,
    pathTypes: ['website_widget'],
  },
  {
    stageId: 'web.dial_selection_clicked',
    label: 'Dial Selected',
    description: 'User continued from dial selection step in the purchase widget — first-party',
    source: 'web',
    available: true,
    pathTypes: ['website_widget'],
  },
  {
    stageId: 'web.installation_type_clicked',
    label: 'Installation Type Selected',
    description: 'User continued from installation type into billing — measures checkout intent — first-party',
    source: 'web',
    available: true,
    pathTypes: ['website_widget'],
  },
  {
    stageId: 'web.billing_details_clicked',
    label: 'Billing Details Entered',
    description: 'User proceeded from billing to payment modal — measures payment-entry rate — first-party',
    source: 'web',
    available: true,
    pathTypes: ['website_widget'],
  },
  {
    stageId: 'web.purchase_wizard_completion_razorpay',
    label: 'Purchase Completed (Razorpay)',
    description: 'Purchase wizard fully completed via Razorpay payment — final conversion event — first-party',
    source: 'web',
    available: true,
    pathTypes: ['website_widget'],
  },
  {
    stageId: 'web.purchase_wizard_completion_bank',
    label: 'Purchase Completed (Bank/UPI)',
    description: 'Purchase wizard fully completed via direct bank/UPI payment — final conversion event — first-party',
    source: 'web',
    available: true,
    pathTypes: ['website_widget'],
  },
  {
    stageId: 'web.callback_form_completion',
    label: 'Callback Form Submitted',
    description: 'Callback form successfully submitted — lead conversion from callback flow — first-party',
    source: 'web',
    available: true,
    pathTypes: ['website_callback'],
  },
  {
    stageId: 'web.form_start',
    label: 'Enquiry Form Started',
    description: 'User started filling in a general contact / enquiry form',
    source: 'web',
    available: false,
    gapReason: 'Requires first-party tracking or GA4 (TODO-005)',
    pathTypes: ['website_widget', 'website_callback'],
  },
  {
    stageId: 'web.form_submit',
    label: 'Enquiry Form Submitted',
    description: 'User submitted a general contact / enquiry form',
    source: 'web',
    available: false,
    gapReason: 'Requires first-party tracking or GA4 (TODO-005)',
    pathTypes: ['website_widget', 'website_callback'],
  },

  // ── WhatsApp Stages ───────────────────────────────────────────────────────
  {
    stageId: 'wa.conv_started',
    label: 'WhatsApp Conversation Started',
    description: 'User initiated a WhatsApp chat (captured as daily aggregate via Meta API)',
    source: 'whatsapp',
    available: true,
    metricExpression: 'SUM(messaging_conversations)',
    pathTypes: ['whatsapp'],
  },
  {
    stageId: 'wa.intent_expressed',
    label: 'Intent Expressed in Chat',
    description: 'User expressed buying intent during WhatsApp conversation',
    source: 'whatsapp',
    available: false,
    gapReason: 'Requires WhatsApp Business API or manual CRM tagging (TODO-005)',
    pathTypes: ['whatsapp'],
  },

  // ── NeoDove CRM Stages ────────────────────────────────────────────────────
  {
    stageId: 'nd.lead_created',
    label: 'NeoDove Lead Created',
    description: 'Lead record created in NeoDove CRM',
    source: 'neodove',
    available: true,
    metricExpression: 'COUNT(*)',
    pathTypes: ['website_widget', 'website_callback', 'whatsapp', 'instant_form', 'offline'],
  },
  {
    stageId: 'nd.lead_assigned',
    label: 'Lead Assigned to Agent',
    description: 'Lead was assigned to a sales agent',
    source: 'neodove',
    available: true,
    metricExpression: 'COUNT(CASE WHEN assigned_to IS NOT NULL THEN 1 END)',
    pathTypes: ['website_widget', 'website_callback', 'whatsapp', 'instant_form', 'offline'],
  },
  {
    stageId: 'nd.first_call_attempted',
    label: 'First Call Attempted',
    description: 'Agent made a first call attempt to the lead',
    source: 'neodove',
    available: true,
    metricExpression: 'COUNT(CASE WHEN first_call_attempt IS NOT NULL THEN 1 END)',
    pathTypes: ['website_widget', 'website_callback', 'whatsapp', 'instant_form', 'offline'],
  },
  {
    stageId: 'nd.lead_in_progress',
    label: 'Lead In Progress',
    description: 'Lead is actively being worked — at least one call connected',
    source: 'neodove',
    available: true,
    metricExpression: "COUNT(CASE WHEN lead_status = 'In-Progress' THEN 1 END)",
    pathTypes: ['website_widget', 'website_callback', 'whatsapp', 'instant_form', 'offline'],
  },
  {
    stageId: 'nd.lead_hot',
    label: 'Lead Qualified / Hot',
    description: 'Lead marked as hot or qualified — high purchase intent confirmed',
    source: 'neodove',
    available: true,
    metricExpression: "COUNT(CASE WHEN lead_tag = 'hot-lead' OR lead_stage = 'Hot lead' THEN 1 END)",
    pathTypes: ['website_widget', 'website_callback', 'whatsapp', 'instant_form', 'offline'],
  },
  {
    stageId: 'nd.lead_converted',
    label: 'Lead Converted (Deal)',
    description: 'Lead closed — vehicle sold or deal completed',
    source: 'neodove',
    available: true,
    metricExpression: "COUNT(CASE WHEN lead_stage = 'CONVERTED' OR lead_status = 'Converted' THEN 1 END)",
    pathTypes: ['website_widget', 'website_callback', 'whatsapp', 'instant_form', 'offline'],
  },
  {
    stageId: 'nd.lead_lost',
    label: 'Lead Lost',
    description: 'Lead marked as lost — not going to convert',
    source: 'neodove',
    available: true,
    metricExpression: "COUNT(CASE WHEN lead_status = 'Lost' OR lead_stage = 'LOST' THEN 1 END)",
    pathTypes: ['website_widget', 'website_callback', 'whatsapp', 'instant_form', 'offline'],
  },
];

/** Index by stageId for O(1) lookup */
export const STAGE_BY_ID: Record<string, PathStage> = Object.fromEntries(
  PATH_STAGES.map((s) => [s.stageId, s])
);

/** Stages that have data available today */
export const AVAILABLE_STAGES = PATH_STAGES.filter((s) => s.available);

/** Stages that are design gaps (no data yet) */
export const GAP_STAGES = PATH_STAGES.filter((s) => !s.available);

/** Stages indexed by source system */
export const STAGES_BY_SOURCE: Record<StageSource, PathStage[]> = {
  meta: PATH_STAGES.filter((s) => s.source === 'meta'),
  neodove: PATH_STAGES.filter((s) => s.source === 'neodove'),
  web: PATH_STAGES.filter((s) => s.source === 'web'),
  whatsapp: PATH_STAGES.filter((s) => s.source === 'whatsapp'),
};
