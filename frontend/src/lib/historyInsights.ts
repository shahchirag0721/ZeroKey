export type HistoryStatus = 'all' | 'success' | 'info' | 'warning' | 'failed';
export type HistoryRecord = {
  id: string; action: string; title: string; target: string; reason: string; status: string;
  createdAt: string; ipAddress: string | null; source: 'local' | 'inferred' | 'activity';
  previous: string; current: string;
};

export function getHistoryInsights(records: HistoryRecord[], asOf: string) {
  const now = Date.parse(asOf);
  if (!Number.isFinite(now)) return { days: [], recent: 0, rotations: 0, additions: 0, resets: 0, inferred: 0, attention: 0 };
  const end = new Date(now);
  const start = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()) - 29 * 86400000;
  const days = Array.from({ length: 30 }, (_, index) => ({ date: new Date(start + index * 86400000).toISOString().slice(0, 10), count: 0 }));
  const recent = records.filter(record => { const time = Date.parse(record.createdAt); return time >= start && time <= now; });
  for (const record of recent) days[Math.floor((Date.parse(record.createdAt) - start) / 86400000)].count++;
  const confirmed = recent.filter(record => record.source !== 'inferred');
  return {
    days, recent: recent.length,
    rotations: confirmed.filter(record => record.action === 'vault_password_changed').length,
    additions: confirmed.filter(record => record.action === 'vault_item_created').length,
    resets: confirmed.filter(record => record.action === 'recovery_reset_success').length,
    inferred: recent.filter(record => record.source === 'inferred').length,
    attention: recent.filter(record => record.status === 'warning' || record.status === 'failed').length,
  };
}

export function filterHistory(records: HistoryRecord[], { status, query, period, asOf }: { status: HistoryStatus; query: string; period: number; asOf: string }) {
  const now = Date.parse(asOf);
  return records.filter(record => {
    const time = Date.parse(record.createdAt);
    if (status !== 'all' && record.status !== status) return false;
    if (period && (!Number.isFinite(time) || time < now - period * 86400000 || time > now)) return false;
    return `${record.title} ${record.target} ${record.reason}`.toLowerCase().includes(query.trim().toLowerCase());
  });
}
