import Papa from 'papaparse';
import fs from 'fs';
import { eq } from 'drizzle-orm';
import { db } from '../db/connection.js';
import { neodoveLeads, webhookLog } from '../db/schema.js';
import { classifyNeodoveLead } from '../lib/swimlane-classifier.js';
import { extractIsoDatePrefix } from '../lib/date-utils.js';

interface NeodoveCsvRow {
  contact_name: string;
  contact_number: string;
  contact_email: string;
  creation_date: string;
  first_call_attempt: string;
  lead_status: string;
  lead_stage: string;
  lead_tag: string;
  assigned_to: string;
  campaign_name: string;
  source_type: string;
  source_name: string;
  last_call_date: string;
  last_call_status: string;
  lead_closed_reason: string;
  call_not_connected_reason: string;
  next_followup_date: string;
  dispose_remarks: string;
  deal_amount: string;
  call_attempt_count: string;
  'Brand - CCP': string;
  'Car Name - CCP': string;
  'Car Variant - CCP': string;
  'Transmission - CCP': string;
  'Fuel Type - CCP': string;
  'Make Year - CCP': string;
}

export interface NeodoveImportResult {
  leadsImported: number;
  since: string | null;
  until: string | null;
}

export interface NeodoveWebhookResult {
  eventType: string;
  contactNumber: string | null;
  leadsTouched: number;
  since: string | null;
  until: string | null;
}

function mergeDateRange(
  current: { since: string | null; until: string | null },
  candidate: string | null
): { since: string | null; until: string | null } {
  if (!candidate) {
    return current;
  }

  return {
    since: current.since && current.since < candidate ? current.since : candidate,
    until: current.until && current.until > candidate ? current.until : candidate,
  };
}

function normalizeFieldKey(key: string): string {
  return key.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function primitiveToString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || null;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return `${value}`;
  }

  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }

  return null;
}

function buildWebhookFieldMap(payload: Record<string, unknown>): Map<string, unknown> {
  const fields = new Map<string, unknown>();

  const setField = (key: string, value: unknown): void => {
    if (value === null || value === undefined) {
      return;
    }

    const normalizedKey = normalizeFieldKey(key);
    if (!normalizedKey || fields.has(normalizedKey)) {
      return;
    }

    fields.set(normalizedKey, value);
  };

  for (const [key, value] of Object.entries(payload)) {
    setField(key, value);
  }

  const extractPropertyGroups = (
    groupValue: unknown,
    nameKey: 'name' | 'custom_column_name',
    valueKey: 'value' | 'custom_column_value'
  ): void => {
    if (!Array.isArray(groupValue)) {
      return;
    }

    for (const group of groupValue) {
      if (!group || typeof group !== 'object') {
        continue;
      }

      const record = group as Record<string, unknown>;
      const contactListName = primitiveToString(record.contact_list_name);
      if (contactListName) {
        setField('contact_list_name', contactListName);
      }

      const properties = record.properties;
      if (!Array.isArray(properties)) {
        continue;
      }

      for (const property of properties) {
        if (!property || typeof property !== 'object') {
          continue;
        }

        const propertyRecord = property as Record<string, unknown>;
        const rawName = primitiveToString(propertyRecord[nameKey]);
        if (!rawName) {
          continue;
        }

        const rawValue = propertyRecord[valueKey];
        setField(rawName, rawValue);

        if (rawValue && typeof rawValue === 'object' && !Array.isArray(rawValue)) {
          const objectValue = rawValue as Record<string, unknown>;
          const nestedName = primitiveToString(objectValue.name);
          if (nestedName) {
            setField(`${rawName}_name`, nestedName);
          }
        }
      }
    }
  };

  extractPropertyGroups(payload.other_properties, 'name', 'value');
  extractPropertyGroups(payload.custom_contact_properties, 'custom_column_name', 'custom_column_value');

  const formResponse = payload.customer_detail_form_response;
  if (Array.isArray(formResponse)) {
    for (const item of formResponse) {
      if (!item || typeof item !== 'object') {
        continue;
      }

      const record = item as Record<string, unknown>;
      const questionText = primitiveToString(record.question_text);
      if (!questionText) {
        continue;
      }

      setField(questionText, record.answer);
    }
  }

  return fields;
}

function readWebhookString(fields: Map<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = fields.get(normalizeFieldKey(key));
    const asString = primitiveToString(value);
    if (asString) {
      return asString;
    }
  }

  return null;
}

function readWebhookTimestamp(fields: Map<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = fields.get(normalizeFieldKey(key));
    if (value === undefined) {
      continue;
    }

    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) {
        continue;
      }

      if (/^\d{10,13}$/.test(trimmed)) {
        const numeric = Number.parseInt(trimmed, 10);
        const millis = trimmed.length === 13 ? numeric : numeric * 1000;
        if (Number.isFinite(millis)) {
          return new Date(millis).toISOString();
        }
      }

      return trimmed;
    }

    if (typeof value === 'number' && Number.isFinite(value)) {
      const millis = value > 9_999_999_999 ? value : value * 1000;
      return new Date(millis).toISOString();
    }
  }

  return null;
}

function parseNumericValue(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  const asString = primitiveToString(value);
  if (!asString) {
    return null;
  }

  const normalized = asString.replace(/[, ]+/g, '').replace(/[^\d.-]/g, '');
  if (!normalized) {
    return null;
  }

  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseAmountMultiplier(suffix: string | undefined): number {
  const normalized = (suffix || '').trim().toLowerCase();
  if (!normalized) {
    return 1;
  }

  if (normalized === 'k') {
    return 1_000;
  }

  if (normalized === 'm') {
    return 1_000_000;
  }

  if (normalized === 'lakh' || normalized === 'lakhs') {
    return 100_000;
  }

  if (normalized === 'cr' || normalized === 'crore' || normalized === 'crores') {
    return 10_000_000;
  }

  return 1;
}

function parseAmountFromFreeText(text: string | null): number | null {
  if (!text) {
    return null;
  }

  const patterns = [
    /(?:₹|rs\.?|inr)\s*([0-9]+(?:,[0-9]{2,3})*(?:\.[0-9]+)?)\s*(k|m|lakh|lakhs|cr|crore|crores)?\b/i,
    /\b(?:deal(?:\s+amount)?|amount|sold\s+for|value)\b\s*[:=-]?\s*(?:₹|rs\.?|inr)?\s*([0-9]+(?:,[0-9]{2,3})*(?:\.[0-9]+)?)\s*(k|m|lakh|lakhs|cr|crore|crores)?\b/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) {
      continue;
    }

    const numeric = Number.parseFloat(match[1].replace(/,/g, ''));
    if (!Number.isFinite(numeric)) {
      continue;
    }

    return numeric * parseAmountMultiplier(match[2]);
  }

  return null;
}

function titleCaseWords(value: string): string {
  return value
    .toLowerCase()
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function normalizeLeadStatus(eventType: string, fields: Map<string, unknown>, leadStage: string | null): string | null {
  const leadStatusName = readWebhookString(fields, ['lead_status_name']);
  if (leadStatusName) {
    return leadStatusName;
  }

  const rawLeadStatus = readWebhookString(fields, ['lead_status']);
  if (rawLeadStatus && !/^\d+$/.test(rawLeadStatus)) {
    return rawLeadStatus;
  }

  if (leadStage) {
    return titleCaseWords(leadStage);
  }

  if (eventType === 'lead_dispose') {
    return 'Disposed';
  }

  if (eventType === 'lead_create') {
    return 'Open';
  }

  return null;
}

function extractDealAmount(fields: Map<string, unknown>): number | null {
  const explicitKeys = [
    'deal_amount',
    'dealamount',
    'deal_value',
    'dealvalue',
    'ticket_size',
    'ticketsize',
    'ticket_amount',
    'ticketamount',
  ];

  for (const key of explicitKeys) {
    const parsed = parseNumericValue(fields.get(normalizeFieldKey(key)));
    if (parsed !== null) {
      return parsed;
    }
  }

  for (const [key, value] of fields.entries()) {
    const looksLikeDealField =
      key.includes('deal_amount') ||
      key.includes('deal_value') ||
      key.includes('ticket_size') ||
      key.includes('ticket_amount') ||
      (key.includes('deal') && key.includes('amount')) ||
      (key.includes('ticket') && key.includes('amount'));

    if (!looksLikeDealField) {
      continue;
    }

    const parsed = parseNumericValue(value);
    if (parsed !== null) {
      return parsed;
    }
  }

  const inferredFromRemarks = parseAmountFromFreeText(
    readWebhookString(fields, ['dispose_remarks', 'lead_closed_reason', 'remark', 'remarks'])
  );
  if (inferredFromRemarks !== null) {
    return inferredFromRemarks;
  }

  return null;
}

function nullToUndefined<T>(value: T | null): T | undefined {
  return value === null ? undefined : value;
}

/**
 * Normalize a date string to ISO format (YYYY-MM-DD HH:MM:SS).
 * Handles ISO, "M/D/YYYY, H:MM:SS AM/PM", and "DD-MM-YYYY" (Indian format).
 */
function normalizeDateToIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  // Already ISO-like: YYYY-MM-DD...
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed;
  // Indian date format: DD-MM-YYYY or DD-MM-YYYY HH:MM:SS
  const indianMatch = trimmed.match(/^(\d{2})-(\d{2})-(\d{4})(?:\s+(.+))?$/);
  if (indianMatch) {
    const [, dd, mm, yyyy, time] = indianMatch;
    return time ? `${yyyy}-${mm}-${dd} ${time}` : `${yyyy}-${mm}-${dd}`;
  }
  // Locale format: M/D/YYYY, H:MM:SS AM/PM
  const d = new Date(trimmed);
  if (!isNaN(d.getTime())) return d.toISOString().replace('T', ' ').slice(0, 19);
  return trimmed;
}

export async function importNeodoveCsv(filePath: string): Promise<NeodoveImportResult> {
  // Map "Lead Disposition Report" column names → internal names used by NeodoveCsvRow
  const DISPOSITION_REPORT_HEADERS: Record<string, string> = {
    user_assigned: 'assigned_to',
    date_disposed: 'last_call_date',
    call_connected_status: 'last_call_status',
    call_attempt_serial: 'call_attempt_count',
  };

  const content = fs.readFileSync(filePath, 'utf-8');
  const parsed = Papa.parse<NeodoveCsvRow>(content, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => {
      const trimmed = h.trim();
      return DISPOSITION_REPORT_HEADERS[trimmed] ?? trimmed;
    },
  });

  if (parsed.errors.length > 0) {
    console.warn(`CSV parse warnings for ${filePath}:`, parsed.errors.slice(0, 5));
  }

  const now = new Date().toISOString();
  let count = 0;
  let dateRange = { since: null as string | null, until: null as string | null };

  for (const row of parsed.data) {
    const number = (row.contact_number || '').trim();
    if (!number) continue;

    const swimlane = classifyNeodoveLead({
      campaignName: row.campaign_name,
      sourceType: row.source_type,
      contactName: (row.contact_name || '').trim(),
    });

    try {
      await db.insert(neodoveLeads).values({
        contactName: (row.contact_name || '').trim() || null,
        contactNumber: number,
        contactEmail: (row.contact_email || '').trim() || null,
        creationDate: normalizeDateToIso((row.creation_date || row.last_call_date || '').trim() || null),
        firstCallAttempt: normalizeDateToIso((row.first_call_attempt || '').trim() || null),
        leadStatus: (row.lead_status || '').trim() || null,
        leadStage: (row.lead_stage || '').trim() || null,
        leadTag: (row.lead_tag || '').trim() || null,
        assignedTo: (row.assigned_to || '').trim() || null,
        campaignName: (row.campaign_name || '').trim() || null,
        sourceType: (row.source_type || '').trim() || null,
        sourceName: (row.source_name || '').trim() || null,
        dealAmount: row.deal_amount ? parseFloat(row.deal_amount) || null : null,
        callAttemptCount: row.call_attempt_count ? parseInt(row.call_attempt_count) || 0 : 0,
        lastCallDate: normalizeDateToIso((row.last_call_date || '').trim() || null),
        lastCallStatus: (row.last_call_status || '').trim() || null,
        leadClosedReason: (row.lead_closed_reason || '').trim() || null,
        callNotConnectedReason: (row.call_not_connected_reason || '').trim() || null,
        nextFollowupDate: normalizeDateToIso((row.next_followup_date || '').trim() || null),
        disposeRemarks: (row.dispose_remarks || '').trim() || null,
        carBrand: (row['Brand - CCP'] || '').trim() || null,
        carName: (row['Car Name - CCP'] || '').trim() || null,
        carVariant: (row['Car Variant - CCP'] || '').trim() || null,
        transmission: (row['Transmission - CCP'] || '').trim() || null,
        fuelType: (row['Fuel Type - CCP'] || '').trim() || null,
        makeYear: (row['Make Year - CCP'] || '').trim() || null,
        swimlane,
        createdAt: now,
        updatedAt: now,
      }).onConflictDoUpdate({
        target: neodoveLeads.contactNumber,
        set: {
          contactName: (row.contact_name || '').trim() || null,
          campaignName: (row.campaign_name || '').trim() || null,
          sourceType: (row.source_type || '').trim() || null,
          sourceName: (row.source_name || '').trim() || null,
          leadStatus: (row.lead_status || '').trim() || null,
          leadStage: (row.lead_stage || '').trim() || null,
          leadTag: (row.lead_tag || '').trim() || null,
          assignedTo: (row.assigned_to || '').trim() || null,
          dealAmount: row.deal_amount ? parseFloat(row.deal_amount) || null : null,
          callAttemptCount: row.call_attempt_count ? parseInt(row.call_attempt_count) || 0 : 0,
          lastCallDate: normalizeDateToIso((row.last_call_date || '').trim() || null),
          lastCallStatus: (row.last_call_status || '').trim() || null,
          callNotConnectedReason: (row.call_not_connected_reason || '').trim() || null,
          disposeRemarks: (row.dispose_remarks || '').trim() || null,
          swimlane,
          updatedAt: now,
        },
      });
      count++;
      dateRange = mergeDateRange(dateRange, extractIsoDatePrefix((row.creation_date || '').trim() || null));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      // Skip duplicates or other errors silently
      if (!message.includes('UNIQUE constraint')) {
        console.warn(`Failed to insert lead ${number}:`, message);
      }
    }
  }

  return {
    leadsImported: count,
    since: dateRange.since,
    until: dateRange.until,
  };
}

export async function handleNeodoveWebhook(eventType: string, payload: Record<string, unknown>): Promise<NeodoveWebhookResult> {
  const now = new Date().toISOString();
  const fields = buildWebhookFieldMap(payload);
  const contactNumber = readWebhookString(fields, ['contact_number', 'mobile']);
  const contactName = readWebhookString(fields, ['contact_name', 'name']);
  const contactEmail = readWebhookString(fields, ['contact_email', 'email']);
  const creationDate = readWebhookTimestamp(fields, ['creation_date', 'creationdate', 'time']) || now;
  const leadStage = readWebhookString(fields, ['lead_stage_name', 'lead_stage']);
  const leadStatus = normalizeLeadStatus(eventType, fields, leadStage);
  const leadTag = readWebhookString(fields, ['lead_tag_name', 'lead_tag']);
  const assignedTo = readWebhookString(fields, ['assigned_to', 'agent_name', 'agent_email']);
  const campaignName = readWebhookString(fields, ['campaign_name']);
  const sourceType = readWebhookString(fields, ['source_type', 'contact_list_name']);
  const sourceName = readWebhookString(fields, ['source_name', 'topic']);
  const dealAmount = extractDealAmount(fields);
  const lastCallStatus = readWebhookString(fields, ['last_call_status', 'call_connected']);
  const nextFollowupDate = readWebhookTimestamp(fields, ['next_followup_date', 'follow_up_date']);
  const disposeRemarks = readWebhookString(fields, ['dispose_remarks']);
  const leadClosedReason = readWebhookString(fields, ['lead_closed_reason']) || disposeRemarks;

  // Log raw webhook
  await db.insert(webhookLog).values({
    eventType,
    payload: JSON.stringify(payload),
    receivedAt: now,
    processed: 0,
  });

  // Process based on event type
  if (eventType === 'lead_create' && contactNumber) {
    const swimlane = classifyNeodoveLead({
      campaignName: nullToUndefined(campaignName),
      sourceType: nullToUndefined(sourceType),
      contactName: contactName || undefined,
    });

    await db.insert(neodoveLeads).values({
      contactName,
      contactNumber,
      contactEmail,
      creationDate,
      leadStatus: leadStatus || 'Open',
      leadStage: leadStage || 'OPEN',
      leadTag,
      assignedTo,
      campaignName,
      sourceType: sourceType || 'NeoDove Webhook',
      sourceName,
      dealAmount,
      lastCallStatus,
      nextFollowupDate,
      disposeRemarks,
      leadClosedReason,
      swimlane,
      createdAt: now,
      updatedAt: now,
    }).onConflictDoUpdate({
      target: neodoveLeads.contactNumber,
      set: {
        contactName: nullToUndefined(contactName),
        contactEmail: nullToUndefined(contactEmail),
        leadTag: nullToUndefined(leadTag),
        assignedTo: nullToUndefined(assignedTo),
        campaignName: nullToUndefined(campaignName),
        sourceType: nullToUndefined(sourceType),
        sourceName: nullToUndefined(sourceName),
        dealAmount: dealAmount ?? undefined,
        lastCallStatus: nullToUndefined(lastCallStatus),
        nextFollowupDate: nullToUndefined(nextFollowupDate),
        disposeRemarks: nullToUndefined(disposeRemarks),
        leadClosedReason: nullToUndefined(leadClosedReason),
        leadStatus: nullToUndefined(leadStatus),
        leadStage: nullToUndefined(leadStage),
        updatedAt: now,
      },
    });
  } else if (eventType === 'lead_dispose' && contactNumber) {
    await db.update(neodoveLeads)
      .set({
        contactName: nullToUndefined(contactName),
        contactEmail: nullToUndefined(contactEmail),
        leadTag: nullToUndefined(leadTag),
        assignedTo: nullToUndefined(assignedTo),
        campaignName: nullToUndefined(campaignName),
        sourceType: nullToUndefined(sourceType),
        sourceName: nullToUndefined(sourceName),
        dealAmount: dealAmount ?? undefined,
        lastCallStatus: nullToUndefined(lastCallStatus),
        nextFollowupDate: nullToUndefined(nextFollowupDate),
        disposeRemarks: nullToUndefined(disposeRemarks),
        leadStatus: leadStatus || 'Disposed',
        leadStage: leadStage || 'LOST',
        leadClosedReason: nullToUndefined(leadClosedReason),
        updatedAt: now,
      })
      .where(eq(neodoveLeads.contactNumber, contactNumber));
  }

  const affectedDate = extractIsoDatePrefix(creationDate);
  return {
    eventType,
    contactNumber,
    leadsTouched: contactNumber ? 1 : 0,
    since: affectedDate,
    until: affectedDate,
  };
}
