import type { OrganizationActivityEvent } from './organizationApi';

export type DashboardResourceState = 'loading' | 'ready' | 'error' | 'restricted';
export type DashboardResource = 'members' | 'vaults' | 'policies' | 'requests' | 'activity';
export type DashboardDataStates = Record<DashboardResource, DashboardResourceState>;

export function activityLabel(value: string) {
  const label = value.replace(/[_.-]+/g, ' ').trim();
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : 'Organization event';
}

const localDayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

function countActivityDays(events: OrganizationActivityEvent[], start: Date, length: number, now: Date) {
  const buckets = Array.from({ length }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    return { date, key: localDayKey(date), label: date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), count: 0 };
  });
  const byDay = new Map(buckets.map(bucket => [bucket.key, bucket]));
  const seen = new Set<string>();
  for (const event of events) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    const date = new Date(event.createdAt);
    if (!Number.isFinite(date.getTime()) || date > now) continue;
    const bucket = byDay.get(localDayKey(date));
    if (bucket) bucket.count += 1;
  }
  return buckets;
}

/** Count only the audit records received for each local calendar day. */
export function buildActivitySeries(events: OrganizationActivityEvent[], days: 7 | 30, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1);
  return countActivityDays(events, start, days, now);
}

export function buildActivityMonth(events: OrganizationActivityEvent[], month: Date, now = new Date()) {
  const year = month.getFullYear();
  const start = new Date(year, month.getMonth(), 1);
  const days = new Date(year, month.getMonth() + 1, 0).getDate();
  return countActivityDays(events, start, days, now);
}
