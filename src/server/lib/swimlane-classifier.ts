export type Swimlane = 'A' | 'B' | 'C' | 'D';

export interface CampaignInput {
  name: string;
  objective?: string;
}

export interface LeadInput {
  campaignName?: string;
  sourceType?: string;
  contactName?: string;
}

/**
 * Classify a Meta campaign into a swimlane.
 *
 * Swimlane A = TOFU: cold traffic to website
 * Swimlane B = MOFU: pixel retargeting (impressions or engagement)
 * Swimlane C = BOFU: warm pixel leads with WhatsApp CTA
 * Swimlane D = Rescue/Reactivation
 */
export function classifyMetaCampaign(campaign: CampaignInput): Swimlane {
  const name = campaign.name.toLowerCase();
  const obj = (campaign.objective || '').toUpperCase();

  // Rule 1: AHA_ naming convention (AHA_TOFU / AHA_MOFU / AHA_BOFU / AHA_RESCUE)
  if (name.startsWith('aha_')) {
    const parts = name.split('_');
    const funnel = parts[1];
    if (funnel === 'tofu') return 'A';
    if (funnel === 'mofu') return 'B';
    if (funnel === 'bofu') return 'C';
    if (funnel === 'rescue' || funnel === 'reactivation') return 'D';
  }

  // Rule 2: Known legacy campaign names (exact business semantics)
  // "Traffic campaign" = cold audience to website = TOFU
  if (name.includes('traffic') && !name.includes('retarget') && !name.includes('lookalike')) return 'A';
  // "Awareness campaign" = pixel retargeting, impressions only, no CTA = MOFU
  if (name.includes('awareness')) return 'B';
  // "Custom Audience" = pixelled leads with WhatsApp CTA = BOFU
  if (name.includes('custom audience')) return 'C';
  // "Whatsapp Leads" = cold leads sent direct to WhatsApp = TOFU (bypasses website)
  if (name.includes('whatsapp leads') || name.includes('wa lead')) return 'A';
  // Retargeting / lookalike = MOFU
  if (name.includes('retarget') || name.includes('lookalike')) return 'B';
  // WhatsApp messaging campaigns = BOFU
  if (name.includes('whatsapp') || name.includes('messaging')) return 'C';
  // Reactivation
  if (name.includes('reactivat') || name.includes('rescue') || name.includes('re-engage')) return 'D';

  // Rule 3: Objective-based fallback
  if (obj === 'OUTCOME_AWARENESS') return 'B';
  if (obj === 'OUTCOME_TRAFFIC') return 'A';
  if (obj === 'OUTCOME_ENGAGEMENT') return 'B';
  if (obj === 'OUTCOME_LEADS') return 'C';
  if (obj === 'OUTCOME_SALES') return 'C';
  if (obj === 'POST_ENGAGEMENT') return 'B';
  if (obj === 'LINK_CLICKS') return 'A';

  return 'A'; // default TOFU
}

/**
 * Classify a NeoDove lead into a swimlane, or return null if the pipeline
 * is excluded from analysis.
 *
 * Only the following pipelines are counted:
 *   A (TOFU)  — WA API incoming leads with real customer name (cold WhatsApp leads)
 *   B (MOFU)  — nexcruise_*, caros_*, ZOHO-campaign (website widget / chatbot leads)
 *   C (BOFU)  — WA API incoming leads as "AHA 3D INNOVATIONS PRIVATE LIMITED" (warm pixel),
 *               Incoming Call (direct prospect calls)
 *   null      — everything else is excluded from all analysis
 */
export function classifyNeodoveLead(lead: LeadInput): Swimlane | null {
  const campaign = (lead.campaignName || '').toLowerCase().trim();
  const contactName = (lead.contactName || '').trim();

  // WA API incoming leads — split by contact name
  // Corporate name = warm lead from "Custom Audience" BOFU campaign
  // Real name = cold lead from "Whatsapp Leads" TOFU campaign
  if (campaign === 'wa api incoming leads') {
    return contactName === 'AHA 3D INNOVATIONS PRIVATE LIMITED' ? 'C' : 'A';
  }

  // nexcruise_* and caros_* — website widget leads (ahanexcruise.com/aha.store + ahacaros.com)
  // MOFU regardless of specific pipeline name or source_type
  if (campaign.startsWith('nexcruise_') || campaign.startsWith('caros_')) return 'B';

  // ZOHO-campaign — chatbot leads that didn't hit any other widget
  if (campaign === 'zoho-campaign') return 'B';

  // Incoming Call — direct prospect calls, high intent
  if (campaign === 'incoming call') return 'C';

  // All other pipelines are excluded from analysis
  return null;
}

export const SWIMLANE_LABELS: Record<Swimlane, { name: string; stage: string; color: string }> = {
  A: { name: 'Discovery', stage: 'TOFU', color: '#3b82f6' },
  B: { name: 'Consideration', stage: 'MOFU', color: '#f59e0b' },
  C: { name: 'Conversion', stage: 'BOFU', color: '#10b981' },
  D: { name: 'Rescue', stage: 'Reactivation', color: '#f97316' },
};
