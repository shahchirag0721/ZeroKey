import { useCallback, useEffect, useRef, useState } from 'react';
import LoadingState from '@/components/LoadingState';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import BreachWorkspace from '@/components/workspace/BreachWorkspace';
import { getAuthToken } from '@/lib/authToken';
import { apiUrl } from '@/lib/apiBase';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import type { BreachSummary } from '@/lib/breachInsights';

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim().toLowerCase());
}
function errorMessage(error: unknown, fallback: string) {
  return axios.isAxiosError(error) && error.response?.data?.error
    ? String(error.response.data.error) : fallback;
}

export default function BreachMonitor() {
  const navigate = useNavigate();
  const [newEmail, setNewEmail] = useState('');
  const [summary, setSummary] = useState<BreachSummary>({});
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadedAt, setLoadedAt] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef<string | null>(null);
  const mounted = useRef(true);
  const revision = useRef(0);

  const recordActivity = (action: string, status: string, targetType: string, targetLabel: string, targetId: string | null = null) => {
    appendLocalActivityEvent({ category: 'breach', action, status, targetType, targetId, targetLabel, metadata: { sourceFlow: 'breach_monitor' } });
  };
  const applySummary = useCallback((payload: BreachSummary) => {
    if (!Array.isArray(payload.monitoredEmails) || !Array.isArray(payload.detectedBreaches) || !Array.isArray(payload.breachDatabase)) {
      throw new Error('The breach service returned an incomplete summary.');
    }
    setSummary({
      monitoredEmails: Array.isArray(payload.monitoredEmails) ? payload.monitoredEmails : [],
      detectedBreaches: Array.isArray(payload.detectedBreaches) ? payload.detectedBreaches : [],
      breachDatabase: Array.isArray(payload.breachDatabase) ? payload.breachDatabase : [],
      provider: payload.provider || 'unknown',
    });
    setLoaded(true);
    setLoadedAt(new Date().toISOString());
    setError('');
  }, []);

  const loadSummary = useCallback(async () => {
    if (busyRef.current) return;
    if (!getAuthToken()) {
      setSummary({});
      setLoaded(false);
      setLoading(false);
      setError('Session expired. Sign in again to load your breach records.');
      return;
    }
    const requestId = ++revision.current;
    busyRef.current = 'refresh';
    setBusy('refresh');
    setLoading(true);
    try {
      const response = await axios.get<BreachSummary>(apiUrl('/api/breach/summary'), { timeout: 20000 });
      if (mounted.current && requestId === revision.current) applySummary(response.data || {});
    } catch (failure) {
      if (mounted.current && requestId === revision.current) {
        setError(errorMessage(failure, 'The breach summary could not be refreshed.'));
      }
    } finally {
      if (mounted.current && requestId === revision.current) {
        setLoading(false);
        setBusy(null);
        busyRef.current = null;
      }
    }
  }, [applySummary]);

  useEffect(() => {
    const requests = revision;
    mounted.current = true;
    void loadSummary();
    return () => { mounted.current = false; requests.current++; busyRef.current = null; };
  }, [loadSummary]);

  // Keep snapshots in this mounted account view, never in an unscoped browser
  // cache that could accidentally show a previous user's monitored addresses.
  const runAction = async (
    key: string,
    request: () => Promise<{ data: BreachSummary }>,
    onSuccess: (payload: BreachSummary) => void,
  ) => {
    if (busyRef.current || !loaded || error) return;
    if (!getAuthToken()) {
      toast.error('Session expired. Please sign in again.');
      return;
    }
    const requestId = ++revision.current;
    busyRef.current = key;
    setBusy(key);
    if (key === 'scan' || key.startsWith('scan:')) {
      recordActivity('breach_scan_started', 'info', 'breach_monitor', 'Email check');
    }
    try {
      const response = await request();
      if (!mounted.current || requestId !== revision.current) return;
      applySummary(response.data || {});
      onSuccess(response.data || {});
    } catch (failure) {
      if (!mounted.current || requestId !== revision.current) return;
      const message = errorMessage(failure, 'The request could not be completed. Refresh the summary before trying again.');
      setError(message);
      if (key === 'scan' || key.startsWith('scan:')) recordActivity('breach_scan_failed', 'failed', 'breach_monitor', 'Email check');
      toast.error(message);
    } finally {
      if (mounted.current && requestId === revision.current) {
        busyRef.current = null;
        setBusy(null);
      }
    }
  };

  const handleAddEmail = async () => {
    const email = newEmail.trim().toLowerCase();
    if (!isValidEmail(email)) { toast.error('Please enter a valid email address.'); return; }
    await runAction('add', () => axios.post<BreachSummary>(apiUrl('/api/breach/monitor'), { email }), payload => {
      setNewEmail('');
      const row = payload.monitoredEmails?.find(entry => entry.email === email);
      recordActivity('breach_monitor_added', row?.breaches ? 'warning' : 'success', 'email', email, row?.id || null);
      if (payload.scanCompleted === false) toast.warning('Email added. A breach check could not be completed.');
      else toast.success('Email added. Review the reported source and results.');
    });
  };
  const runFullScan = () => runAction('scan', () => axios.post<BreachSummary>(apiUrl('/api/breach/scan'), {}), payload => {
    recordActivity('breach_scan_completed', payload.detectedBreaches?.length ? 'warning' : 'success', 'breach_monitor', 'Email check');
    if (payload.skippedScans) toast.warning(`${payload.skippedScans} address(es) could not be checked.`);
    else toast.success('Check completed. Review the reported source and results.');
  });
  const scanSingleEmail = (emailId: string) => runAction('scan:' + emailId, () => axios.post<BreachSummary>(apiUrl('/api/breach/scan'), { emailId }), payload => {
    const entry = payload.monitoredEmails?.find(row => row.id === emailId);
    recordActivity('breach_scan_completed', entry?.breaches ? 'warning' : 'success', 'email', entry?.email || 'Monitored email', emailId);
    toast.success('Email check completed.');
  });
  const removeEmail = (emailId: string) => runAction('remove:' + emailId, () => axios.delete<BreachSummary>(apiUrl('/api/breach/monitor/' + encodeURIComponent(emailId))), () => {
    recordActivity('breach_monitor_removed', 'warning', 'email', summary.monitoredEmails?.find(row => row.id === emailId)?.email || 'Monitored email removed', emailId);
    toast.success('Removed from monitoring.');
  });
  const resolveIncident = (incidentId: string) => runAction('resolve:' + incidentId, () => axios.post<BreachSummary>(apiUrl('/api/breach/incidents/' + encodeURIComponent(incidentId) + '/resolve'), {}), () => {
    recordActivity('breach_incident_resolved', 'success', 'incident', summary.detectedBreaches?.find(row => row.id === incidentId)?.breach || 'Incident reviewed', incidentId);
    toast.success('Record marked reviewed in ZeroKey.');
  });
  const handleChangePassword = (email: string | null) => {
    recordActivity('breach_open_security_clicked', 'info', 'email', email || 'Open Security from breach report');
    navigate('/dashboard/security');
  };

  if (!loaded && loading) return <LoadingState workspace title="Opening Breach Monitor" description="Loading your monitoring summary." />;
  return <BreachWorkspace
    loaded={loaded} loading={loading} error={error} busy={busy}
    provider={summary.provider || 'unknown'} loadedAt={loadedAt}
    emails={summary.monitoredEmails || []} incidents={summary.detectedBreaches || []} archive={summary.breachDatabase || []}
    newEmail={newEmail} onEmail={setNewEmail} onAdd={() => void handleAddEmail()}
    onRefresh={() => void loadSummary()} onScan={() => void runFullScan()}
    onScanEmail={id => void scanSingleEmail(id)} onRemove={id => void removeEmail(id)}
    onResolve={id => void resolveIncident(id)} onSecurity={handleChangePassword}
    onRegistry={() => recordActivity('breach_public_registry_opened', 'info', 'external_link', 'haveibeenpwned.com')}
  />;
}

