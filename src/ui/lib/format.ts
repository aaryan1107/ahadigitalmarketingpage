export function formatINR(amount: number): string {
  if (amount >= 10000000) return `${(amount / 10000000).toFixed(1)}Cr`;
  if (amount >= 100000) return `${(amount / 100000).toFixed(1)}L`;
  if (amount >= 1000) return `${(amount / 1000).toFixed(1)}K`;
  return amount.toFixed(0);
}

export function formatINRFull(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatNum(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return n.toFixed(0);
}

export function formatPct(n: number): string {
  return `${n.toFixed(1)}%`;
}

export function formatDateLabel(value: string | null | undefined): string {
  if (!value) return '-';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  return `${match[2]}-${match[3]}`;
}

export function formatDateOnly(value: string | null | undefined): string {
  if (!value) return '-';
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  return match ? match[1] : value;
}

export const SWIMLANE_CONFIG: Record<string, { name: string; stage: string; color: string; bg: string }> = {
  A: { name: 'Discovery', stage: 'TOFU', color: '#3b82f6', bg: 'bg-blue-50 text-blue-700 border-blue-200' },
  B: { name: 'Consideration', stage: 'MOFU', color: '#f59e0b', bg: 'bg-amber-50 text-amber-700 border-amber-200' },
  C: { name: 'Conversion', stage: 'BOFU', color: '#10b981', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  D: { name: 'Rescue', stage: 'Reactivation', color: '#f97316', bg: 'bg-orange-50 text-orange-700 border-orange-200' },
};
