import { format, subDays, startOfDay, endOfDay, parseISO } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';

const IST = 'Asia/Kolkata';
const ISO_DATE_PREFIX_RE = /^(\d{4}-\d{2}-\d{2})/;

export const SQL_GLOB_ISO_DATE = '????-??-??';
export const SQL_GLOB_ISO_DATETIME_PREFIX = '????-??-??*';

export function nowIST(): Date {
  return toZonedTime(new Date(), IST);
}

export function formatDate(date: Date): string {
  return format(date, 'yyyy-MM-dd');
}

export function getDateRange(range: string): { since: string; until: string } {
  const now = nowIST();
  const until = formatDate(now);

  switch (range) {
    case 'today':
      return { since: until, until };
    case '7d':
      return { since: formatDate(subDays(now, 7)), until };
    case '30d':
      return { since: formatDate(subDays(now, 30)), until };
    case '90d':
      return { since: formatDate(subDays(now, 90)), until };
    case 'all':
      return { since: '2025-01-01', until };
    default: {
      // Custom range: "2026-03-01,2026-03-25"
      const [since, til] = range.split(',');
      return { since: since || formatDate(subDays(now, 30)), until: til || until };
    }
  }
}

export function parseDateSafe(dateStr: string | null | undefined): Date | null {
  if (!dateStr) return null;
  try {
    return parseISO(dateStr);
  } catch {
    return null;
  }
}

export function extractIsoDatePrefix(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = ISO_DATE_PREFIX_RE.exec(value);
  return match ? match[1] : null;
}
