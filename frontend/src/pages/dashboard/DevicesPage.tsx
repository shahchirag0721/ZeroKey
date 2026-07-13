import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import {
  Smartphone,
  Laptop,
  Tablet,
  Globe,
  CheckCircle,
  MapPin,
  Clock,
  LogOut,
  Shield,
  RefreshCw,
  Signal,
  Activity,
  Lock,
  Info,
  AlertTriangle,
  Copy,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import AboutSection from '@/components/AboutSection';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { copyTextToClipboardSecure } from '@/lib/clipboardSecurity';
import {
  fetchDevices,
  revokeAllRemoteSessions,
  revokeDeviceSession,
  setDeviceTrusted,
  type DeviceRecord,
} from '@/lib/devicesApi';
import { onUserProfileUpdated, readStoredUserProfile } from '@/lib/userProfile';

function getRelativeTime(timestamp: string) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'Unknown';

  const diffMs = Date.now() - date.getTime();
  const diffMinutes = Math.max(0, Math.floor(diffMs / 60000));
  if (diffMinutes < 1) return 'Active now';
  if (diffMinutes < 60) return `${diffMinutes} min ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} hr ago`;

  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} day${diffDays === 1 ? '' : 's'} ago`;
}

function getDeviceIcon(userAgent: string | null) {
  const ua = String(userAgent || '').toLowerCase();
  if (ua.includes('ipad') || ua.includes('tablet')) return Tablet;
  if (ua.includes('iphone') || ua.includes('android') || ua.includes('mobile')) return Smartphone;
  if (ua.includes('windows') || ua.includes('macintosh') || ua.includes('mac os') || ua.includes('linux')) return Laptop;
  return Globe;
}

function getBrowserName(userAgent: string | null) {
  const ua = String(userAgent || '');
  if (!ua) return 'Browser';
  if (ua.includes('Edg/')) return 'Edge';
  if (ua.includes('Chrome/')) return 'Chrome';
  if (ua.includes('Firefox/')) return 'Firefox';
  if (ua.includes('Safari/')) return 'Safari';
  return 'Browser';
}

function getOsName(userAgent: string | null) {
  const ua = String(userAgent || '');
  if (!ua) return 'Unknown OS';
  if (ua.includes('Windows')) return 'Windows';
  if (ua.includes('Macintosh') || ua.includes('Mac OS')) return 'macOS';
  if (ua.includes('iPhone')) return 'iOS';
  if (ua.includes('Android')) return 'Android';
  if (ua.includes('Linux')) return 'Linux';
  return 'Unknown OS';
}

function buildDeviceName(device: DeviceRecord) {
  const label = String(device.label || '').trim();
  if (label) return label;
  return `${getBrowserName(device.userAgent)} on ${getOsName(device.userAgent)}`;
}

function getLocationLabel(ipAddress: string | null) {
  const ip = String(ipAddress || '').trim();
  if (!ip) return 'Unknown location';
  if (ip === '127.0.0.1' || ip === '::1') return 'Localhost';
  return `IP ${ip}`;
}

function getActionError(error: unknown, fallback: string) {
  if (axios.isAxiosError(error) && error.response?.data?.error) {
    return String(error.response.data.error);
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

type SessionHealthLevel = 'excellent' | 'good' | 'warning' | 'critical';
type SessionHealthMode = 'balanced' | 'strict';

const STALE_REMOTE_HOURS = 24 * 7;
const HEALTH_SCORING: Record<SessionHealthMode, {
  remotePenalty: number;
  remotePenaltyCap: number;
  unverifiedPenalty: number;
  stalePenalty: number;
  unknownIpPenalty: number;
  noCurrentPenalty: number;
  fallbackPenalty: number;
}> = {
  balanced: {
    remotePenalty: 5,
    remotePenaltyCap: 35,
    unverifiedPenalty: 20,
    stalePenalty: 10,
    unknownIpPenalty: 5,
    noCurrentPenalty: 35,
    fallbackPenalty: 15,
  },
  strict: {
    remotePenalty: 7,
    remotePenaltyCap: 45,
    unverifiedPenalty: 26,
    stalePenalty: 14,
    unknownIpPenalty: 8,
    noCurrentPenalty: 45,
    fallbackPenalty: 20,
  },
};

function getSessionHealthPalette(level: SessionHealthLevel) {
  switch (level) {
    case 'excellent':
      return {
        badge: 'text-emerald-300 border-emerald-400/30 bg-emerald-500/10',
        label: 'EXCELLENT',
        ring: 'bg-emerald-500',
        card: 'border-emerald-500/20 bg-emerald-500/10',
        body: 'text-emerald-200/80',
      };
    case 'good':
      return {
        badge: 'text-indigo-300 border-indigo-400/30 bg-indigo-500/10',
        label: 'GOOD',
        ring: 'bg-indigo-500',
        card: 'border-indigo-500/20 bg-indigo-500/10',
        body: 'text-indigo-200/75',
      };
    case 'warning':
      return {
        badge: 'text-amber-300 border-amber-400/30 bg-amber-500/10',
        label: 'WARNING',
        ring: 'bg-amber-500',
        card: 'border-amber-500/20 bg-amber-500/10',
        body: 'text-amber-200/80',
      };
    default:
      return {
        badge: 'text-red-300 border-red-400/30 bg-red-500/10',
        label: 'CRITICAL',
        ring: 'bg-red-500',
        card: 'border-red-500/20 bg-red-500/10',
        body: 'text-red-200/80',
      };
  }
}

export default function DevicesPage() {
  const hasLoggedView = useRef(false);
  const [deviceList, setDeviceList] = useState<DeviceRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [managementApiAvailable, setManagementApiAvailable] = useState(true);
  const [healthMode, setHealthMode] = useState<SessionHealthMode>('balanced');
  const [fingerprintPhrase, setFingerprintPhrase] = useState(() => readStoredUserProfile().fingerprintPhrase);

  const loadDevices = useCallback(async (silent = false): Promise<boolean> => {
    if (!silent) {
      setIsLoading(true);
    }

    try {
      const payload = await fetchDevices();
      setDeviceList(Array.isArray(payload.devices) ? payload.devices : []);
      setManagementApiAvailable(payload.managementApiAvailable !== false);
      return true;
    } catch (error) {
      setManagementApiAvailable(false);
      if (!silent) {
        toast.error(getActionError(error, 'Unable to load devices right now.'));
      }
      return false;
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadDevices(false);
  }, [loadDevices]);

  useEffect(() => {
    if (hasLoggedView.current) return;
    appendLocalActivityEvent({
      category: 'security',
      action: 'devices_page_opened',
      status: 'info',
      targetType: 'session',
      targetLabel: 'Devices page',
    });
    hasLoggedView.current = true;
  }, []);

  useEffect(() => onUserProfileUpdated(() => {
    setFingerprintPhrase(readStoredUserProfile().fingerprintPhrase);
  }), []);

  const stats = useMemo(() => {
    const total = deviceList.length;
    const trusted = deviceList.filter((device) => device.trusted).length;
    const remote = deviceList.filter((device) => !device.current).length;
    return { total, trusted, remote };
  }, [deviceList]);

  const sessionHealth = useMemo(() => {
    if (deviceList.length === 0) {
      return {
        score: 0,
        level: 'critical' as SessionHealthLevel,
        remoteCount: 0,
        unverifiedCount: 0,
        staleRemoteCount: 0,
        unknownIpCount: 0,
        hasCurrent: false,
      };
    }

    const now = Date.now();
    const remoteDevices = deviceList.filter((device) => !device.current);
    const unverifiedCount = remoteDevices.filter((device) => !device.trusted).length;
    const staleRemoteCount = remoteDevices.filter((device) => {
      const timestamp = new Date(device.lastSeenAt).getTime();
      if (Number.isNaN(timestamp)) return true;
      const ageHours = Math.max(0, (now - timestamp) / 3600000);
      return ageHours >= STALE_REMOTE_HOURS;
    }).length;
    const unknownIpCount = remoteDevices.filter((device) => {
      const ip = String(device.ipAddress || '').trim().toLowerCase();
      return !ip || ip === 'unknown';
    }).length;
    const hasCurrent = deviceList.some((device) => device.current);
    const profile = HEALTH_SCORING[healthMode];

    let score = 100;
    score -= Math.min(profile.remotePenaltyCap, remoteDevices.length * profile.remotePenalty);
    score -= unverifiedCount * profile.unverifiedPenalty;
    score -= staleRemoteCount * profile.stalePenalty;
    score -= unknownIpCount * profile.unknownIpPenalty;
    if (!hasCurrent) score -= profile.noCurrentPenalty;
    if (!managementApiAvailable) score -= profile.fallbackPenalty;
    score = Math.max(0, Math.min(100, Math.round(score)));

    const level: SessionHealthLevel = score >= 85
      ? 'excellent'
      : score >= 70
        ? 'good'
        : score >= 45
          ? 'warning'
          : 'critical';

    return {
      score,
      level,
      remoteCount: remoteDevices.length,
      unverifiedCount,
      staleRemoteCount,
      unknownIpCount,
      hasCurrent,
      mode: healthMode,
    };
  }, [deviceList, healthMode, managementApiAvailable]);

  const sessionHealthPalette = useMemo(
    () => getSessionHealthPalette(sessionHealth.level),
    [sessionHealth.level],
  );

  const sessionTips = useMemo(() => {
    const tips: Array<{ title: string; desc: string }> = [];

    if (!managementApiAvailable) {
      tips.push({
        title: 'Device controls are in fallback mode',
        desc: 'Start backend with /api/devices for trust/untrust and remote revoke actions.',
      });
    }

    tips.push({
      title: `Health mode: ${sessionHealth.mode === 'strict' ? 'Strict' : 'Balanced'}`,
      desc: sessionHealth.mode === 'strict'
        ? 'Strict mode applies higher penalties for remote, unknown IP, and unverified sessions.'
        : 'Balanced mode is less aggressive and better for normal multi-device usage.',
    });

    if (sessionHealth.unverifiedCount > 0) {
      tips.push({
        title: `Verify ${sessionHealth.unverifiedCount} unverified session${sessionHealth.unverifiedCount === 1 ? '' : 's'}`,
        desc: 'Only keep your own devices trusted. Revoke unknown unverified sessions immediately.',
      });
    }

    if (sessionHealth.staleRemoteCount > 0) {
      tips.push({
        title: `Review ${sessionHealth.staleRemoteCount} stale remote session${sessionHealth.staleRemoteCount === 1 ? '' : 's'}`,
        desc: 'Sessions inactive for 7+ days should be revoked if no longer in use.',
      });
    }

    if (sessionHealth.unknownIpCount > 0) {
      tips.push({
        title: `${sessionHealth.unknownIpCount} session${sessionHealth.unknownIpCount === 1 ? '' : 's'} without IP metadata`,
        desc: 'Run sync and confirm these sessions from a known browser/device before keeping them.',
      });
    }

    if (sessionHealth.remoteCount > 0) {
      tips.push({
        title: 'Use Revoke Remote when uncertain',
        desc: 'One click signout from all non-current sessions to reset your active footprint.',
      });
    }

    if (tips.length === 0) {
      tips.push({
        title: 'Session posture looks healthy',
        desc: 'Current session is active and no risky remote sessions are detected.',
      });
    }

    return tips.slice(0, 4);
  }, [managementApiAvailable, sessionHealth]);

  const refreshSessions = async () => {
    appendLocalActivityEvent({
      category: 'security',
      action: 'devices_sync_clicked',
      status: 'info',
      targetType: 'session',
      targetLabel: 'Sync sessions',
    });
    setIsRefreshing(true);
    const ok = await loadDevices(true);
    setIsRefreshing(false);
    if (ok) {
      if (managementApiAvailable) {
        toast.success('Device sessions synchronized.');
      } else {
        toast.info('Session list synced from activity logs. Device management actions are unavailable.');
      }
    } else {
      toast.error('Unable to sync sessions right now.');
    }
  };

  const copyFingerprintPhrase = async () => {
    if (!fingerprintPhrase.trim()) {
      toast.error('Fingerprint phrase unavailable.');
      return;
    }
    const copied = await copyTextToClipboardSecure(fingerprintPhrase.trim());
    if (!copied) {
      toast.error('Unable to copy fingerprint phrase.');
      return;
    }
    toast.success('Fingerprint phrase copied.');
  };

  const handleLogout = async (device: DeviceRecord) => {
    if (!managementApiAvailable) {
      toast.error('Device management is unavailable in fallback mode. Start backend with /api/devices.');
      return;
    }

    if (device.current) {
      toast.error('Current device session cannot be terminated here.');
      return;
    }

    const key = `logout-${device.id}`;
    setBusyKey(key);
    try {
      await revokeDeviceSession(device.id);
      await loadDevices(true);
      toast.success(`Session terminated: ${buildDeviceName(device)}`);
    } catch (error) {
      toast.error(getActionError(error, 'Unable to terminate this session.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleTrust = async (device: DeviceRecord) => {
    if (!managementApiAvailable) {
      toast.error('Device trust update is unavailable in fallback mode. Start backend with /api/devices.');
      return;
    }

    const nextTrusted = !device.trusted;
    if (fingerprintPhrase.trim()) {
      const approved = window.confirm(
        `Verify this fingerprint phrase on trusted channel before proceeding:\n\n${fingerprintPhrase.trim()}\n\nContinue to ${nextTrusted ? 'trust' : 'unverify'} this device?`,
      );
      if (!approved) return;
    }

    const key = `trust-${device.id}`;
    setBusyKey(key);
    try {
      await setDeviceTrusted(device.id, nextTrusted);
      setDeviceList((prev) => prev.map((entry) => (
        entry.id === device.id
          ? {
            ...entry,
            trusted: nextTrusted,
            status: entry.current ? 'current' : nextTrusted ? 'trusted' : 'unverified',
          }
          : entry
      )));
      toast.success(nextTrusted ? 'Device marked as trusted.' : 'Device marked as unverified.');
      appendLocalActivityEvent({
        category: 'security',
        action: nextTrusted ? 'device_trusted' : 'device_unverified',
        status: 'success',
        targetType: 'session',
        targetLabel: buildDeviceName(device),
        metadata: {
          deviceId: device.id,
          fingerprintVerifiedPrompt: Boolean(fingerprintPhrase.trim()),
        },
      });
    } catch (error) {
      toast.error(getActionError(error, 'Unable to update device trust status.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleLogoutAll = async () => {
    if (!managementApiAvailable) {
      toast.error('Remote revoke is unavailable in fallback mode. Start backend with /api/devices.');
      return;
    }

    setBusyKey('logout-all');
    try {
      const revokedCount = await revokeAllRemoteSessions();
      await loadDevices(true);
      toast.success(
        revokedCount > 0
          ? `Terminated ${revokedCount} remote session${revokedCount === 1 ? '' : 's'}.`
          : 'No remote sessions found.',
      );
    } catch (error) {
      toast.error(getActionError(error, 'Unable to terminate remote sessions.'));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="max-w-[1300px] mx-auto space-y-7 pb-12 px-2">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 px-1">
        <div>
          <h1 className="text-[24px] font-bold text-white tracking-tight">Active Devices</h1>
          <p className="text-slate-400 text-[11px] font-medium tracking-wide flex items-center gap-2">
            <Signal className="w-3 h-3 text-emerald-500/50" />
            Session synchronization: {stats.total} registered device{stats.total === 1 ? '' : 's'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refreshSessions()}
            disabled={isRefreshing}
            className="bg-[#0b0e14]/40 border-white/5 h-9.5 px-5 rounded-xl text-[10px] font-black uppercase tracking-widest text-slate-400 hover:text-white"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
            Sync Sessions
          </Button>
          <Button
            onClick={() => void handleLogoutAll()}
            disabled={busyKey === 'logout-all'}
            className="bg-red-500/10 border border-red-500/20 h-9.5 px-5 rounded-xl text-[10px] font-black uppercase tracking-widest text-red-500 hover:bg-red-500 hover:text-white transition-all"
            title={!managementApiAvailable ? 'Device management API unavailable' : undefined}
          >
            <LogOut className="w-3.5 h-3.5 mr-2" />
            Revoke Remote
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { label: 'ACTIVE_NODES', value: stats.total, icon: Activity },
          { label: 'SECURE_ASSETS', value: stats.trusted, icon: Shield },
          { label: 'REMOTE_SESSIONS', value: stats.remote, icon: Lock },
        ].map((stat) => (
          <div key={stat.label} className="bg-[#0b0e14]/40 border border-white/5 rounded-2xl p-5 flex items-center justify-between group hover:border-white/10 hover:-translate-y-1 hover:shadow-[0_8px_30px_rgba(99,102,241,0.1)] transition-all duration-300 cursor-default">
            <div>
              <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">{stat.label}</p>
              <p className="text-3xl font-bold text-white tabular-nums tracking-tighter">{stat.value}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-white/[0.02] border border-white/5 flex items-center justify-center">
              <stat.icon className="w-5 h-5 text-slate-400" />
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-cyan-500/20 bg-cyan-500/10 p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-cyan-300 font-bold">Device Verification Phrase</p>
          {fingerprintPhrase ? (
            <p className="text-cyan-100 font-mono text-xs mt-1 break-all">{fingerprintPhrase}</p>
          ) : (
            <p className="text-amber-200 text-xs mt-1">Unavailable. Re-login once to refresh fingerprint phrase.</p>
          )}
          <p className="text-cyan-200/80 text-[11px] mt-1">
            Use this phrase to manually verify trust/untrust actions.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => void copyFingerprintPhrase()}
          className="border-cyan-400/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-100"
          disabled={!fingerprintPhrase.trim()}
        >
          <Copy className="w-3.5 h-3.5 mr-2" />
          Copy Phrase
        </Button>
      </div>

      <div className="bg-[#0b0e14]/40 backdrop-blur-3xl border border-white/5 rounded-3xl p-6">
        <div className="flex items-center justify-between mb-7">
          <h2 className="text-[11px] font-black text-slate-400 uppercase tracking-[0.25em] flex items-center gap-3">
            <div className="w-1 h-3 bg-indigo-500 rounded-full" />
            Session Registry
          </h2>
          <div className="flex gap-1.5">
            <div className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse" />
            <div className="w-1.5 h-1.5 rounded-full bg-indigo-500/40" />
          </div>
        </div>

        <div className="space-y-3.5">
          {!isLoading && !managementApiAvailable ? (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3">
              <p className="text-[11px] font-semibold text-amber-300">
                Device management API unavailable. Showing session list from activity logs only.
              </p>
            </div>
          ) : null}
          {isLoading ? (
            <div className="text-center py-10 border border-white/5 border-dashed rounded-2xl">
              <RefreshCw className="w-8 h-8 text-slate-500 mx-auto mb-3 animate-spin" />
              <p className="text-[12px] font-bold text-slate-400 uppercase tracking-widest">Loading Devices</p>
            </div>
          ) : deviceList.length === 0 ? (
            <div className="text-center py-10 border border-white/5 border-dashed rounded-2xl">
              <AlertTriangle className="w-8 h-8 text-slate-500 mx-auto mb-3" />
              <p className="text-[12px] font-bold text-slate-400 uppercase tracking-widest">No Devices Found</p>
              <p className="text-[11px] text-slate-500 mt-1">Sign in from a device to register its session.</p>
            </div>
          ) : (
            deviceList.map((device) => {
              const DeviceIcon = getDeviceIcon(device.userAgent);
              const isTrustBusy = busyKey === `trust-${device.id}`;
              const isLogoutBusy = busyKey === `logout-${device.id}`;
              return (
                <div
                  key={device.id}
                  className={`group relative p-5 px-6 rounded-2xl border transition-all duration-300 ${device.current
                      ? 'bg-indigo-500/[0.03] border-indigo-500/30 shadow-[0_4px_20px_rgba(99,102,241,0.1)]'
                      : 'bg-white/[0.01] border-white/5 hover:bg-white/[0.03] hover:border-white/10 hover:-translate-y-0.5 hover:shadow-lg'
                    }`}
                >
                  <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-6">
                    <div className="flex items-center gap-5 xl:min-w-[280px]">
                      <div className={`w-13 h-13 rounded-xl flex items-center justify-center transition-all ${device.current
                          ? 'bg-indigo-500 text-white shadow-[0_5px_15px_rgba(79,70,229,0.2)]'
                          : 'bg-[#1a202c]/40 text-slate-400 border border-white/5'
                        }`}>
                        <DeviceIcon className="w-6.5 h-6.5" />
                      </div>
                      <div>
                        <h3 className="text-white font-bold text-[17px] tracking-tight mb-0.5">{buildDeviceName(device)}</h3>
                        <div className="flex items-center gap-2">
                          <div className={`w-1.5 h-1.5 rounded-full ${device.current ? 'bg-emerald-500 animate-pulse' : 'bg-gray-700'}`} />
                          <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">
                            DEVICE #{device.deviceNumber}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex-1 grid grid-cols-2 md:grid-cols-4 gap-8 xl:gap-6 px-3 border-l border-white/5 mx-1">
                      <div className="space-y-1">
                        <p className="text-[9px] font-black text-slate-500 uppercase tracking-tighter">Location</p>
                        <span className="flex items-center gap-2 text-[12.5px] font-bold text-slate-300">
                          <MapPin className="w-3.5 h-3.5 text-indigo-500/30" />
                          {getLocationLabel(device.ipAddress)}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[9px] font-black text-slate-500 uppercase tracking-tighter">IP Address</p>
                        <span className="flex items-center gap-2 text-[12.5px] font-bold text-slate-300 tabular-nums">
                          <Globe className="w-3.5 h-3.5 text-indigo-500/30" />
                          {device.ipAddress || 'Unknown'}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[9px] font-black text-slate-500 uppercase tracking-tighter">Last Active</p>
                        <span className="flex items-center gap-2 text-[12.5px] font-bold text-slate-300 uppercase tracking-tighter">
                          <Clock className="w-3.5 h-3.5 text-indigo-500/30" />
                          {getRelativeTime(device.lastSeenAt)}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[9px] font-black text-slate-500 uppercase tracking-tighter">Status</p>
                        <div className="flex items-center gap-2">
                          {device.current ? (
                            <span className="text-[9px] font-black text-indigo-400 border border-indigo-400/20 bg-indigo-400/10 px-2.5 py-0.5 rounded uppercase">Current</span>
                          ) : device.trusted ? (
                            <span className="text-[9px] font-black text-emerald-400 border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-0.5 rounded uppercase">Trusted</span>
                          ) : (
                            <span className="text-[9px] font-black text-amber-500 border border-amber-500/20 bg-amber-500/10 px-2.5 py-0.5 rounded uppercase">Unverified</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3.5 xl:pl-8 xl:border-l border-white/5">
                      {!device.current ? (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isTrustBusy}
                            className={`h-10 rounded-xl px-5 text-[10px] font-black uppercase tracking-widest transition-all ${device.trusted
                                ? 'text-emerald-500 hover:bg-emerald-500/5'
                                : 'text-slate-400 hover:text-white hover:bg-white/5 border border-white/5'
                              }`}
                            onClick={() => void handleTrust(device)}
                            title={!managementApiAvailable ? 'Device management API unavailable' : undefined}
                          >
                            {isTrustBusy ? <RefreshCw className="w-3.5 h-3.5 mr-2 animate-spin" /> : <Shield className="w-3.5 h-3.5 mr-2" />}
                            {device.trusted ? 'Unverify' : 'Trust'}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isLogoutBusy}
                            className="h-10 w-10 p-0 rounded-xl text-slate-500 hover:text-red-500 hover:bg-red-500/10 transition-all border border-transparent hover:border-red-500/10"
                            onClick={() => void handleLogout(device)}
                            title={!managementApiAvailable ? 'Device management API unavailable' : undefined}
                          >
                            {isLogoutBusy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
                          </Button>
                        </>
                      ) : (
                        <div className="flex items-center gap-3 px-6 py-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20">
                          <CheckCircle className="w-4 h-4 text-indigo-400" />
                          <span className="text-[11px] font-black text-indigo-400 tracking-[0.15em] uppercase">Current Session</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-5 px-1">
        <div className="bg-[#0b0e14]/40 border border-white/5 rounded-3xl p-7 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="w-11 h-11 rounded-xl bg-indigo-500/5 border border-indigo-500/10 flex items-center justify-center shadow-inner">
                <Activity className="w-5.5 h-5.5 text-indigo-500/50" />
              </div>
              <div>
                <h3 className="text-white font-bold text-[17px]">Session Health</h3>
                <p className="text-[10px] text-slate-500 font-medium uppercase tracking-widest">Real-time device registry</p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-[22px] font-black text-white tabular-nums">{sessionHealth.score}</p>
              <p className="text-[9px] font-black text-indigo-500/40 uppercase tracking-widest">Health Score</p>
            </div>
          </div>

          <div className="mt-5 space-y-3">
            <div className="flex items-center justify-end gap-2">
              {(['balanced', 'strict'] as const).map((mode) => (
                <Button
                  key={mode}
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setHealthMode(mode)}
                  className={`h-7 rounded-lg px-3 text-[9px] font-black uppercase tracking-widest border ${healthMode === mode
                      ? 'text-white border-white/20 bg-white/10'
                      : 'text-slate-400 border-white/5 hover:text-white hover:border-white/15'
                    }`}
                >
                  {mode}
                </Button>
              ))}
            </div>
            <div className="flex items-center justify-between">
              <span className={`text-[9px] font-black px-2.5 py-1 rounded border uppercase tracking-widest ${sessionHealthPalette.badge}`}>
                {sessionHealthPalette.label}
              </span>
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                {sessionHealth.remoteCount} remote / {sessionHealth.unverifiedCount} unverified
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-white/5 overflow-hidden">
              <div
                className={`h-full transition-all duration-500 ${sessionHealthPalette.ring}`}
                style={{ width: `${sessionHealth.score}%` }}
              />
            </div>
          </div>

          <div className={`mt-6 p-4 rounded-2xl border flex gap-4 items-start ${sessionHealthPalette.card}`}>
            <Info className="w-5 h-5 shrink-0 mt-0.5 text-white/50" />
            <div className="space-y-1.5">
              <p className={`text-[11px] font-semibold leading-relaxed tracking-tight ${sessionHealthPalette.body}`}>
                {sessionHealth.hasCurrent
                  ? 'Session health is calculated from active, remote, and trust risk factors.'
                  : 'No current session was detected in registry. Refresh sync and verify your login session.'}
              </p>
              <p className="text-[10px] text-slate-400 font-medium">
                Stale remote threshold: {STALE_REMOTE_HOURS / 24} days. Unknown IP and unverified sessions reduce score.
              </p>
            </div>
          </div>
        </div>

        <div className="bg-[#0b0e14]/40 border border-white/5 rounded-3xl p-7">
          <h3 className="text-[11px] font-black text-slate-500 uppercase tracking-widest mb-6 flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-indigo-500/40" />
            Session Tips
          </h3>
          <div className="space-y-4">
            {sessionTips.map((tip) => (
              <div key={tip.title} className="flex gap-4">
                <div className="w-1 h-1 rounded-full bg-indigo-500/30 mt-1.5" />
                <div>
                  <p className="text-[13px] font-bold text-slate-200 leading-none mb-1">{tip.title}</p>
                  <p className="text-[10px] text-slate-500 font-medium">{tip.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <AboutSection
        title="About Devices"
        description="Review and revoke device access to keep your vault secure."
        bullets={[
          'Sign out unknown or inactive devices.',
          'Each device shows last seen IP and time.',
          'Terminate all remote sessions with one action.',
        ]}
      />
    </div>
  );
}

