import { Hono } from 'hono';
import { timingSafeEqual } from 'node:crypto';
import { runNeodoveWebhookSync } from '../lib/neodove-sync.js';

export const webhookRoutes = new Hono();
const NEODOVE_WEBHOOK_PATH_SEGMENT = 'ndv-a9c18f4e2fa5ba3d';
const NEODOVE_WEBHOOK_AUTH_HEADER = 'x-aha-neodove-secret';

function hasValidSecret(providedSecret: string, expectedSecret: string): boolean {
  const providedBuffer = Buffer.from(providedSecret);
  const expectedBuffer = Buffer.from(expectedSecret);

  if (providedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(providedBuffer, expectedBuffer);
}

function readFirstString(payload: Record<string, unknown>, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const value = payload[key];
    if (typeof value === 'string') {
      return value;
    }
  }

  return fallback;
}

function normalizeEventType(rawValue: string): string {
  const normalized = rawValue.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
  if (normalized === 'lead_dispose') {
    return 'lead_dispose';
  }
  if (normalized === 'lead_create') {
    return 'lead_create';
  }
  return normalized || 'lead_create';
}

// NeoDove webhook receiver
webhookRoutes.post(`/${NEODOVE_WEBHOOK_PATH_SEGMENT}`, async (c) => {
  try {
    const expectedSecret = process.env.NEODOVE_WEBHOOK_AUTH_SECRET || '';
    if (!expectedSecret) {
      return c.json({ success: false, error: 'NeoDove webhook auth is not configured' }, 503);
    }

    const providedSecret = c.req.header(NEODOVE_WEBHOOK_AUTH_HEADER) || '';
    if (!providedSecret || !hasValidSecret(providedSecret, expectedSecret)) {
      return c.json({ success: false, error: 'Unauthorized' }, 401);
    }

    const payload = await c.req.json<Record<string, unknown>>();
    const eventType = normalizeEventType(
      readFirstString(payload, ['event_type', 'eventType', 'event_name'], 'lead_create')
    );
    await runNeodoveWebhookSync(eventType, payload);

    return c.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Webhook error:', err);
    return c.json({ success: false, error: message }, 500);
  }
});
