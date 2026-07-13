import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import {
  Shield,
  AlertTriangle,
  CheckCircle,
  Mail,
  RefreshCw,
  ExternalLink,
  Lock,
  Globe,
  Radio,
  Activity,
  Trash2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import AboutSection from '@/components/AboutSection';
import { getAuthToken } from '@/lib/authToken';
import { apiUrl } from '@/lib/apiBase';
import { appendLocalActivityEvent } from '@/lib/activityLocal';

type MonitoredEmail = {
  id: string;
  email: string;
  breaches: number;
  status: string;
  lastCheckedAt: string | null;
};

type DetectedBreach = {
  id: string;
  email: string | null;
  breach: string;
  sourceDomain: string | null;
  breachDate: string | null;
  severity: string;
  leakedData: string[];
  action: string;
  isResolved: boolean;
};

type BreachArchive = {
  id: string;
  name: string;
  date: string;
  affected: string;
  description: string;
  dataTypes: string[];
};

type BreachStats = {
  monitoredIds: number;
  activeLeaks: number;
  safeAccounts: number;
  atRisk: number;
};

type BreachSummary = {
  monitoredEmails?: MonitoredEmail[];
  detectedBreaches?: DetectedBreach[];
  breachDatabase?: BreachArchive[];
  stats?: BreachStats;
  provider?: string;
};

const BREACH_SUMMARY_CACHE_KEY = 'zerokey_breach_summary_cache_v1';

const EMPTY_STATS: BreachStats = {
  monitoredIds: 0,
  activeLeaks: 0,
  safeAccounts: 0,
  atRisk: 0,
};

function formatLastChecked(value: string | null) {
  if (!value) return 'Never';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';

  const diffMs = Date.now() - date.getTime();
  const diffMinutes = Math.max(0, Math.floor(diffMs / 60000));
  if (diffMinutes < 1) return 'just now';
  if (diffMinutes < 60) return `${diffMinutes} minute${diffMinutes === 1 ? '' : 's'} ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} hour${diffHours === 1 ? '' : 's'} ago`;

  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} day${diffDays === 1 ? '' : 's'} ago`;
}

function isValidEmail(value: string) {
  const normalized = String(value || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
}

function hasStorage() {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function readCachedSummary(): BreachSummary | null {
  if (!hasStorage()) return null;
  try {
    const raw = window.localStorage.getItem(BREACH_SUMMARY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as BreachSummary;
  } catch {
    return null;
  }
}

function writeCachedSummary(summary: BreachSummary) {
  if (!hasStorage()) return;
  try {
    window.localStorage.setItem(BREACH_SUMMARY_CACHE_KEY, JSON.stringify(summary));
  } catch {
    // Ignore storage errors.
  }
}

export default function BreachMonitor() {
  const navigate = useNavigate();
  const [newEmail, setNewEmail] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [provider, setProvider] = useState('unknown');
  const [monitoredEmails, setMonitoredEmails] = useState<MonitoredEmail[]>([]);
  const [detectedBreaches, setDetectedBreaches] = useState<DetectedBreach[]>([]);
  const [breachDatabase, setBreachDatabase] = useState<BreachArchive[]>([]);
  const [stats, setStats] = useState<BreachStats>(EMPTY_STATS);

  const appendBreachActivity = useCallback((
    action: string,
    {
      status = 'info',
      targetType = null,
      targetId = null,
      targetLabel = null,
      metadata = null,
    }: {
      status?: string;
      targetType?: string | null;
      targetId?: string | null;
      targetLabel?: string | null;
      metadata?: Record<string, unknown> | null;
    } = {},
  ) => {
    appendLocalActivityEvent({
      category: 'breach',
      action,
      status,
      targetType,
      targetId,
      targetLabel,
      metadata: {
        sourceFlow: 'breach_monitor',
        ...(metadata || {}),
      },
    });
  }, []);

  const applySummary = useCallback((payload: BreachSummary) => {
    setMonitoredEmails(Array.isArray(payload.monitoredEmails) ? payload.monitoredEmails : []);
    setDetectedBreaches(Array.isArray(payload.detectedBreaches) ? payload.detectedBreaches : []);
    setBreachDatabase(Array.isArray(payload.breachDatabase) ? payload.breachDatabase : []);
    setStats(payload.stats || EMPTY_STATS);
    setProvider(payload.provider || 'unknown');
  }, []);

  const getAuthConfig = useCallback(() => {
    const token = getAuthToken();
    if (!token) return null;
    return { headers: { } };
  }, []);

  const loadSummary = useCallback(async (silent = false) => {
    const authConfig = getAuthConfig();
    if (!authConfig) {
      setIsLoading(false);
      return;
    }

    try {
      if (!silent) setIsLoading(true);
      const res = await axios.get(apiUrl('/api/breach/summary'), authConfig);
      const payload = res.data || {};
      applySummary(payload);
      writeCachedSummary(payload);
    } catch {
      const cached = readCachedSummary();
      if (cached) {
        applySummary(cached);
      }
      if (!silent) {
        toast.error(
          cached
            ? 'Live breach service unavailable. Showing last synced snapshot.'
            : 'Unable to load breach monitor data.',
        );
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [applySummary, getAuthConfig]);

  useEffect(() => {
    void loadSummary(false);
  }, [loadSummary]);

  const handleAddEmail = async () => {
    const normalized = newEmail.trim().toLowerCase();
    if (!isValidEmail(normalized)) {
      toast.error('Please enter a valid email address');
      return;
    }

    const authConfig = getAuthConfig();
    if (!authConfig) {
      toast.error('Session expired. Please login again.');
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await axios.post(apiUrl('/api/breach/monitor'), { email: normalized }, authConfig);
      applySummary(res.data || {});
      setNewEmail('');
      const monitoredEntry = Array.isArray(res.data?.monitoredEmails)
        ? res.data.monitoredEmails.find((entry: MonitoredEmail) => entry.email === normalized)
        : null;
      appendBreachActivity('breach_monitor_added', {
        status: (res.data?.stats?.activeLeaks || 0) > 0 ? 'warning' : 'success',
        targetType: 'email',
        targetId: monitoredEntry?.id || null,
        targetLabel: normalized,
      });
      toast.success(`Added ${normalized} to monitoring`);
    } catch (error: unknown) {
      const message =
        axios.isAxiosError(error) && error.response?.data?.error
          ? String(error.response.data.error)
          : 'Unable to add email to monitoring.';
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const runFullScan = async () => {
    const authConfig = getAuthConfig();
    if (!authConfig) {
      toast.error('Session expired. Please login again.');
      return;
    }

    setIsScanning(true);
    setScanProgress(0);
    appendBreachActivity('breach_scan_started', {
      status: 'info',
      targetType: 'breach_monitor',
      targetLabel: 'Deep scan',
      metadata: {
        monitoredEmails: monitoredEmails.length,
      },
    });

    const progressTimer = window.setInterval(() => {
      setScanProgress((prev) => (prev < 92 ? prev + 2 : prev));
    }, 120);

    try {
      const res = await axios.post(apiUrl('/api/breach/scan'), {}, authConfig);
      applySummary(res.data || {});
      setScanProgress(100);
      appendBreachActivity('breach_scan_completed', {
        status: (res.data?.stats?.activeLeaks || 0) > 0 ? 'warning' : 'success',
        targetType: 'breach_monitor',
        targetLabel: 'Deep scan',
        metadata: {
          scannedEmails: res.data?.stats?.monitoredIds || monitoredEmails.length,
        },
      });
      toast.success('Breach scan completed.');
    } catch (error: unknown) {
      const message =
        axios.isAxiosError(error) && error.response?.data?.error
          ? String(error.response.data.error)
          : 'Unable to complete breach scan.';
      appendBreachActivity('breach_scan_failed', {
        status: 'failed',
        targetType: 'breach_monitor',
        targetLabel: 'Deep scan',
      });
      toast.error(message);
    } finally {
      window.clearInterval(progressTimer);
      window.setTimeout(() => {
        setIsScanning(false);
        setScanProgress(0);
      }, 400);
    }
  };

  const scanSingleEmail = async (emailId: string) => {
    const authConfig = getAuthConfig();
    if (!authConfig) {
      toast.error('Session expired. Please login again.');
      return;
    }

    try {
      const emailEntry = monitoredEmails.find((entry) => entry.id === emailId);
      const res = await axios.post(apiUrl('/api/breach/scan'), { emailId }, authConfig);
      applySummary(res.data || {});
      appendBreachActivity('breach_scan_completed', {
        status: (res.data?.stats?.activeLeaks || 0) > 0 ? 'warning' : 'success',
        targetType: 'email',
        targetId: emailId,
        targetLabel: emailEntry?.email || 'Monitored email',
      });
      toast.success('Email scan completed.');
    } catch {
      appendBreachActivity('breach_scan_failed', {
        status: 'failed',
        targetType: 'email',
        targetId: emailId,
      });
      toast.error('Unable to scan this email right now.');
    }
  };

  const removeEmail = async (emailId: string) => {
    const authConfig = getAuthConfig();
    if (!authConfig) {
      toast.error('Session expired. Please login again.');
      return;
    }

    try {
      const removedEntry = monitoredEmails.find((entry) => entry.id === emailId);
      const res = await axios.delete(apiUrl(`/api/breach/monitor/${emailId}`), authConfig);
      applySummary(res.data || {});
      appendBreachActivity('breach_monitor_removed', {
        status: 'warning',
        targetType: 'email',
        targetId: emailId,
        targetLabel: removedEntry?.email || 'Monitored email removed',
      });
      toast.success('Removed from monitoring.');
    } catch {
      toast.error('Unable to remove monitored email.');
    }
  };

  const resolveIncident = async (incidentId: string) => {
    const authConfig = getAuthConfig();
    if (!authConfig) {
      toast.error('Session expired. Please login again.');
      return;
    }

    try {
      const incidentEntry = detectedBreaches.find((entry) => entry.id === incidentId);
      const res = await axios.post(apiUrl(`/api/breach/incidents/${incidentId}/resolve`), {}, authConfig);
      applySummary(res.data || {});
      appendBreachActivity('breach_incident_resolved', {
        status: 'success',
        targetType: 'incident',
        targetId: incidentId,
        targetLabel: incidentEntry?.breach || 'Incident resolved',
      });
      toast.success('Incident marked as resolved.');
    } catch {
      toast.error('Unable to resolve this incident right now.');
    }
  };

  const handleChangePassword = (email: string | null) => {
    appendBreachActivity('breach_open_security_clicked', {
      status: 'warning',
      targetType: 'email',
      targetLabel: email || 'Open Security from breach card',
      metadata: {
        email: email || null,
      },
    });
    navigate('/dashboard/security');
    toast.info(`Open Security page to rotate exposed credentials${email ? ` for ${email}` : ''}.`);
  };

  const effectiveStats = useMemo(() => {
    if (stats.monitoredIds > 0 || monitoredEmails.length === 0) return stats;
    return {
      monitoredIds: monitoredEmails.length,
      activeLeaks: monitoredEmails.reduce((sum, item) => sum + item.breaches, 0),
      safeAccounts: monitoredEmails.filter((item) => item.breaches === 0).length,
      atRisk: monitoredEmails.filter((item) => item.breaches > 0).length,
    };
  }, [monitoredEmails, stats]);

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-6 px-2">
        <div>
          <h1 className="text-3xl font-black text-white tracking-tight">
            Breach Monitor
          </h1>
          <p className="text-slate-500 font-medium text-sm flex items-center gap-2 mt-1">
            <Radio className="w-4 h-4 text-rose-500" />
            Continuous monitoring for exposed identities and known breach records
          </p>
          <p className="text-[11px] text-slate-500 uppercase tracking-widest mt-2">
            Source: {
              provider === 'hibp'
                ? 'HIBP Live API (primary)'
                : provider === 'local-fallback'
                  ? 'Local backup intelligence (fallback)'
                  : 'Resolving live source'
            }
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button
            onClick={runFullScan}
            disabled={isScanning || isLoading || monitoredEmails.length === 0}
            className={`relative overflow-hidden h-12 px-6 rounded-2xl font-bold transition-all duration-300 ${isScanning
                ? 'bg-slate-800 text-slate-500 border border-white/5'
                : 'bg-gradient-to-r from-rose-600 to-orange-600 hover:scale-[1.02] text-white shadow-lg shadow-rose-500/20'
              }`}
          >
            <RefreshCw className={`w-4 h-4 mr-2.5 ${isScanning ? 'animate-spin' : ''}`} />
            {isScanning ? 'SCANNING SYSTEM...' : 'Run Deep Scan'}
          </Button>
        </div>
      </div>

      {isScanning && (
        <div className="bg-[#121620] border border-rose-500/20 rounded-[2.5rem] p-8 shadow-[0_0_50px_rgba(244,63,94,0.1)] relative overflow-hidden isolate">
          <div className="absolute top-0 right-0 w-[400px] h-[400px] bg-rose-500/10 rounded-full blur-[100px] pointer-events-none" />
          <div className="flex items-center justify-between mb-6 relative z-10">
            <div className="flex items-center gap-3">
              <Activity className="w-6 h-6 text-rose-500 animate-pulse" />
              <span className="text-[15px] font-bold text-rose-100 tracking-wide">Analyzing monitored identities...</span>
            </div>
            <span className="text-2xl font-black text-rose-400 tabular-nums">{scanProgress}%</span>
          </div>
          <div className="relative h-4 bg-white/[0.03] rounded-full overflow-hidden border border-white/5 relative z-10">
            <div
              className="absolute top-0 left-0 h-full bg-gradient-to-r from-orange-600 via-rose-500 to-pink-600 transition-all duration-300"
              style={{ width: `${scanProgress}%` }}
            />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {[
          { label: 'Monitored IDs', value: effectiveStats.monitoredIds, icon: Mail, color: 'from-blue-600 to-indigo-600', shadow: 'shadow-blue-500/20', text: 'text-blue-400' },
          { label: 'Active Leaks', value: effectiveStats.activeLeaks, icon: AlertTriangle, color: 'from-rose-500 to-red-600', shadow: 'shadow-rose-500/20', text: 'text-rose-400' },
          { label: 'Safe Accounts', value: effectiveStats.safeAccounts, icon: CheckCircle, color: 'from-emerald-500 to-teal-600', shadow: 'shadow-emerald-500/20', text: 'text-emerald-400' },
          { label: 'At Risk', value: effectiveStats.atRisk, icon: Shield, color: 'from-orange-500 to-amber-600', shadow: 'shadow-orange-500/20', text: 'text-orange-400' },
        ].map((stat, index) => (
          <div key={index} className="group relative overflow-hidden bg-[#121620] border border-white/[0.05] rounded-[2rem] p-6 hover:border-white/10 hover:-translate-y-1 hover:shadow-xl transition-all duration-300 cursor-default">
            <div className={`absolute -bottom-10 -right-10 w-32 h-32 bg-gradient-to-br ${stat.color} opacity-5 group-hover:opacity-[0.25] blur-3xl transition-all duration-700 rounded-full group-hover:scale-150`} />
            <div className="flex items-center justify-between mb-4 relative z-10">
              <div className={`p-2.5 rounded-xl bg-gradient-to-br ${stat.color} ${stat.shadow} shadow-lg shrink-0`}>
                <stat.icon className="w-5 h-5 text-white" />
              </div>
              <span className={`text-[10px] font-black uppercase tracking-widest ${stat.text}`}>{stat.label}</span>
            </div>
            <div className="flex items-end gap-2 relative z-10 pt-2">
              <p className="text-4xl font-black text-white tracking-tight">{stat.value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-8">
          <div className="bg-[#121620] border border-white/[0.05] rounded-[2.5rem] overflow-hidden shadow-2xl isolate relative">
            <div className="absolute top-0 right-0 w-[300px] h-[300px] bg-blue-500/5 rounded-full blur-[100px] pointer-events-none" />
            <div className="flex flex-col md:flex-row md:items-center justify-between p-6 gap-6 border-b border-white/[0.05] bg-white/[0.01]">
              <h2 className="text-xl font-black text-white flex items-center gap-3">
                <div className="p-2 rounded-xl bg-blue-500/10 border border-blue-500/20">
                  <Mail className="w-5 h-5 text-blue-400" />
                </div>
                Active Monitoring
              </h2>
              <span className="text-[11px] font-black text-slate-500 uppercase tracking-widest px-3 py-1.5 rounded-full bg-white/[0.02] border border-white/5">
                {monitoredEmails.length} Identities Linked
              </span>
            </div>

            <div className="divide-y divide-white/[0.03] p-2">
              {isLoading ? (
                <div className="p-6 text-slate-400 text-sm">Loading monitored identities...</div>
              ) : monitoredEmails.length === 0 ? (
                <div className="p-6 text-slate-400 text-sm">No monitored emails yet. Add one below to start scanning.</div>
              ) : (
                monitoredEmails.map((email) => (
                  <div
                    key={email.id}
                    className="group relative flex items-center justify-between p-5 mx-2 my-1 rounded-2xl hover:bg-white/[0.04] border border-transparent hover:border-white/[0.05] transition-all duration-300"
                  >
                    <div className="flex items-center gap-5 relative z-10">
                      <div className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 shadow-lg ${email.breaches > 0 ? 'bg-gradient-to-br from-rose-500 to-red-600' : 'bg-gradient-to-br from-emerald-500 to-teal-600'
                        }`}>
                        <Mail className="w-5 h-5 text-white" />
                      </div>
                      <div>
                        <p className="text-[16px] font-bold text-white group-hover:text-blue-400 transition-colors tracking-tight">{email.email}</p>
                        <p className="text-[11px] text-slate-500 font-bold mt-1 uppercase tracking-widest">
                          Last Scan: {formatLastChecked(email.lastCheckedAt)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 relative z-10">
                      {email.breaches > 0 ? (
                        <div className="hidden sm:flex items-center gap-2 px-4 py-2 rounded-full bg-rose-500/10 border border-rose-500/20 shadow-sm">
                          <div className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                          <span className="text-[10px] font-black text-rose-400 tracking-widest uppercase">{email.breaches} Leaks Found</span>
                        </div>
                      ) : (
                        <div className="hidden sm:flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-500/10 border border-emerald-500/20 shadow-sm">
                          <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          <span className="text-[10px] font-black text-emerald-400 tracking-widest uppercase">Secure</span>
                        </div>
                      )}
                      <button
                        className="p-3 rounded-xl border border-white/5 hover:border-slate-600 bg-white/[0.02] text-slate-400 hover:text-white transition-all shadow-sm"
                        onClick={() => void scanSingleEmail(email.id)}
                      >
                        <RefreshCw className="w-4 h-4" />
                      </button>
                      <button
                        className="p-3 rounded-xl border border-white/5 hover:border-rose-500/40 bg-white/[0.02] text-slate-400 hover:text-rose-300 transition-all shadow-sm"
                        onClick={() => void removeEmail(email.id)}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-[#121620] border border-white/[0.05] rounded-[2.5rem] p-8 shadow-2xl relative overflow-hidden isolate">
            <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 rounded-full blur-[80px] pointer-events-none -mt-20 -mr-20" />
            <h2 className="text-xl font-black text-white mb-2 flex items-center gap-3 relative z-10">
              Add New Identity
              <span className="text-[10px] bg-indigo-500/10 text-indigo-400 px-2.5 py-1 rounded-full border border-indigo-500/20 uppercase tracking-widest font-black">Secure</span>
            </h2>
            <p className="text-slate-400 text-[14px] mb-8 font-medium max-w-lg relative z-10">
              Add an email address to watch for public breach exposure and receive actionable risk signals.
            </p>

            <div className="flex flex-col sm:flex-row gap-4 relative z-10">
              <div className="relative flex-1 group">
                <Mail className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500 group-focus-within:text-indigo-400 transition-colors" />
                <input
                  type="email"
                  placeholder="name@example.com"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full h-14 bg-white/[0.02] border border-white/10 text-white rounded-2xl pl-14 pr-4 text-[15px] font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500/50 transition-all placeholder:text-slate-600 shadow-inner"
                />
              </div>
              <Button
                onClick={() => void handleAddEmail()}
                disabled={isSubmitting}
                className="h-14 px-8 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl font-bold transition-all shadow-lg shadow-indigo-600/20 text-[14px] tracking-wide"
              >
                <Shield className="w-4 h-4 mr-2.5" />
                {isSubmitting ? 'Saving...' : 'Enable Monitor'}
              </Button>
            </div>
          </div>
        </div>

        <div className="lg:col-span-1 space-y-6">
          <div className="bg-gradient-to-b from-[#121620] to-[#121620] border border-white/[0.05] rounded-[2.5rem] p-8 shadow-2xl relative overflow-hidden isolate h-full">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(244,63,94,0.08),transparent_50%)]" />
            <h2 className="text-xl font-black text-white mb-6 flex items-center gap-3 relative z-10">
              <div className="p-2 rounded-xl bg-orange-500/10 border border-orange-500/20">
                <AlertTriangle className="w-5 h-5 text-orange-400" />
              </div>
              Violations
            </h2>

            {detectedBreaches.length > 0 ? (
              <div className="space-y-4 relative z-10">
                {detectedBreaches.map((breach) => (
                  <div
                    key={breach.id}
                    className="group bg-white/[0.02] border border-white/[0.05] rounded-2xl p-5 hover:border-orange-500/30 transition-all duration-300"
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-[14px] font-bold text-white tracking-tight">{breach.email || 'Unknown Email'}</span>
                      <span className="text-[9px] font-black text-orange-400 uppercase tracking-widest px-2 py-1 rounded bg-orange-500/10 border border-orange-500/20">
                        {breach.severity}
                      </span>
                    </div>
                    <p className="text-[12px] text-slate-400 font-medium leading-relaxed mb-4">
                      Found in <span className="text-orange-400 font-bold">{breach.breach}</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5 mb-3">
                      {breach.leakedData.map((data, i) => (
                        <span key={i} className="px-2 py-0.5 rounded-lg bg-white/[0.05] border border-white/[0.05] text-[9px] text-slate-300 font-black uppercase tracking-widest">
                          {data}
                        </span>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        className="flex-1 bg-white/[0.02] border-white/10 hover:bg-orange-500/10 hover:border-orange-500/30 hover:text-orange-400 transition-colors h-10 rounded-xl text-[12px] font-bold"
                        onClick={() => handleChangePassword(breach.email)}
                      >
                        <Lock className="w-3.5 h-3.5 mr-2" /> Open Security
                      </Button>
                      <Button
                        variant="outline"
                        className="flex-1 bg-white/[0.02] border-white/10 hover:bg-emerald-500/10 hover:border-emerald-500/30 hover:text-emerald-300 transition-colors h-10 rounded-xl text-[12px] font-bold"
                        onClick={() => void resolveIncident(breach.id)}
                      >
                        Resolve
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-10 text-center relative z-10">
                <div className="w-16 h-16 rounded-full bg-emerald-500/10 flex items-center justify-center mb-4 border border-emerald-500/20">
                  <CheckCircle className="w-8 h-8 text-emerald-400" />
                </div>
                <p className="text-[16px] font-bold text-white mb-1">All Clear</p>
                <p className="text-[12px] text-slate-400">No active violations found in your monitored accounts.</p>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="bg-[#121620] border border-white/[0.05] rounded-[3rem] p-8 shadow-2xl relative overflow-hidden isolate mt-8 block">
        <div className="absolute -bottom-20 -left-20 w-[400px] h-[400px] bg-blue-500/5 rounded-full blur-[100px] pointer-events-none" />
        <div className="flex flex-col md:flex-row md:items-center justify-between mb-8 pb-6 border-b border-white/[0.05] gap-4 relative z-10">
          <div>
            <h2 className="text-2xl font-black text-white tracking-tight flex items-center gap-3">
              <Globe className="w-6 h-6 text-slate-400" />
              Global Archives
            </h2>
            <p className="text-slate-500 text-[13px] font-medium mt-1">Recent major leaks from threat intelligence sources</p>
          </div>
          <div className="flex items-center gap-2 bg-rose-500/10 px-4 py-2 rounded-full border border-rose-500/20">
            <div className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
            <span className="text-[11px] font-black text-rose-400 uppercase tracking-widest">Live Sync</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 relative z-10">
          {breachDatabase.map((breach) => (
            <div
              key={breach.id}
              className="group p-6 rounded-[2rem] bg-white/[0.02] border border-white/[0.05] hover:border-slate-500/30 hover:bg-white/[0.04] transition-all duration-300 hover:-translate-y-1 hover:shadow-xl relative overflow-hidden"
            >
              <div className="flex justify-between items-start mb-5">
                <div className="w-10 h-10 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center shadow-inner group-hover:bg-slate-800 transition-colors">
                  <DatabaseIcon />
                </div>
                <span className="text-[10px] font-black text-slate-500 bg-white/[0.03] px-2.5 py-1 rounded-lg tracking-widest uppercase">{breach.date}</span>
              </div>
              <h3 className="text-[18px] font-bold text-white group-hover:text-blue-400 transition-colors mb-2">{breach.name}</h3>
              <p className="text-[13px] text-slate-400 font-medium leading-relaxed min-h-[44px] mb-5">{breach.description}</p>
              <div className="flex flex-wrap gap-2 mb-6">
                {breach.dataTypes.map((type, i) => (
                  <span key={i} className="px-2.5 py-1 rounded-lg bg-[#0d1117] border border-white/5 text-[10px] text-slate-300 font-bold uppercase tracking-widest shadow-inner">
                    {type}
                  </span>
                ))}
              </div>
              <div className="pt-5 border-t border-white/[0.05]">
                <p className="text-2xl font-black text-white tracking-tight">{breach.affected}</p>
                <p className="text-[10px] text-slate-500 font-black uppercase tracking-[0.2em] mt-1">Accounts Compromised</p>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-8 relative z-10 sm:flex sm:justify-end">
          <a
            href="https://haveibeenpwned.com"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              appendBreachActivity('breach_public_registry_opened', {
                status: 'info',
                targetType: 'external_link',
                targetLabel: 'haveibeenpwned.com',
              });
            }}
            className="group flex items-center justify-center gap-2 text-slate-300 hover:text-white text-[13px] font-bold transition-all px-6 py-3 rounded-2xl bg-white/[0.03] border border-white/5 hover:bg-white/[0.08]"
          >
            Access Full Public Registry
            <ExternalLink className="w-4 h-4 group-hover:translate-x-1 group-hover:-translate-y-1 transition-transform" />
          </a>
        </div>
      </div>

      <AboutSection
        title="About Breach Monitor"
        description="Continuous scanning for exposed credentials linked to your accounts."
        bullets={[
          'Monitored emails are scanned through breach intelligence providers.',
          'High-risk incidents are flagged when leaked datasets include passwords.',
          'Resolve incidents after rotating affected credentials.',
        ]}
      />
    </div>
  );
}

function DatabaseIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-slate-400 group-hover:text-blue-400">
      <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
      <path d="M3 5V19A9 3 0 0 0 21 19V5"></path>
      <path d="M3 12A9 3 0 0 0 21 12"></path>
    </svg>
  );
}

