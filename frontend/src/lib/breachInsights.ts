export type MonitoredEmail = { id: string; email: string; breaches: number; status: string; lastCheckedAt: string | null };
export type DetectedBreach = { id: string; email: string | null; breach: string; sourceDomain: string | null; breachDate: string | null; severity: string; leakedData: string[]; action: string; isResolved: boolean };
export type BreachArchive = { id: string; name: string; date: string; affected: string; description: string; dataTypes: string[] };
export type BreachSummary = { monitoredEmails?: MonitoredEmail[]; detectedBreaches?: DetectedBreach[]; breachDatabase?: BreachArchive[]; provider?: string; scanCompleted?: boolean; skippedScans?: number };

export function getEmailReportState(email: MonitoredEmail): 'review' | 'quiet' | 'unknown' {
  if (!Number.isFinite(email.breaches) || email.breaches < 0) return 'unknown';
  if (email.breaches > 0) return 'review';
  return email.lastCheckedAt && Number.isFinite(Date.parse(email.lastCheckedAt)) ? 'quiet' : 'unknown';
}

export function getBreachCoverage(emails: MonitoredEmail[]) {
  let reported = 0, noOpenReports = 0, unchecked = 0;
  for (const email of emails) {
    const state = getEmailReportState(email);
    if (state === 'review') reported++;
    else if (state === 'quiet') noOpenReports++;
    else unchecked++;
  }
  return { total: emails.length, reported, noOpenReports, unchecked };
}

export function getBreachSource(provider: string) {
  if (provider === 'local-fallback') return { label: 'Historical example data', tone: 'warning', description: 'Some saved results were generated as examples. Run a new check to refresh them with the configured provider.' };
  if (provider === 'hibp') return { label: 'HIBP reported', tone: 'info', description: 'This summary reports HIBP as a scan source. Source metadata is summary-level, so it does not verify the origin of every individual result.' };
  return { label: 'Source not confirmed', tone: 'warning', description: 'No confirmed provider is attached to this summary. Treat these records as unverified until you check their source.' };
}

export function breachDate(value: string | null) {
  if (!value) return 'Not recorded';
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Not recorded';
}
