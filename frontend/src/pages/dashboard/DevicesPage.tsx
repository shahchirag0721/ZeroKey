import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import LoadingState from '@/components/LoadingState';
import axios from 'axios';
import { toast } from 'sonner';
import DevicesWorkspace from '@/components/workspace/DevicesWorkspace';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { copyTextToClipboardSecure } from '@/lib/clipboardSecurity';
import { fetchDevices, revokeAllRemoteSessions, revokeDeviceSession, setDeviceTrusted, type DeviceRecord } from '@/lib/devicesApi';
import { onUserProfileUpdated, readStoredUserProfile } from '@/lib/userProfile';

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

export default function DevicesPage() {
  const hasLoggedView = useRef(false);
  const [deviceList, setDeviceList] = useState<DeviceRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [managementApiAvailable, setManagementApiAvailable] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [asOf, setAsOf] = useState('');
  const loadVersion = useRef(0);
  const [healthMode, setHealthMode] = useState<SessionHealthMode>('balanced');
  const [fingerprintPhrase, setFingerprintPhrase] = useState(() => readStoredUserProfile().fingerprintPhrase);
  const [pendingTrust, setPendingTrust] = useState<{ device: DeviceRecord; phrase: string } | null>(null);
  const trustTrigger = useRef<HTMLElement | null>(null);

  const loadDevices = useCallback(async (silent = false): Promise<boolean> => {
    const version = ++loadVersion.current;
    if (!silent) setIsLoading(true);
    try {
      const payload = await fetchDevices();
      if (version !== loadVersion.current) return false;
      setDeviceList(Array.isArray(payload.devices) ? payload.devices : []);
      setManagementApiAvailable(payload.managementApiAvailable !== false);
      setHasLoaded(true);
      setLoadError('');
      setAsOf(new Date().toISOString());
      return true;
    } catch (error) {
      if (version === loadVersion.current) {
        setLoadError(getActionError(error, 'Unable to load devices right now.'));
        setManagementApiAvailable(false);
      }
      return false;
    } finally {
      if (version === loadVersion.current) setIsLoading(false);
    }
  }, []);
  const invalidateRequests = useCallback(() => { loadVersion.current++; }, []);
  useEffect(() => { void loadDevices(); return invalidateRequests; }, [loadDevices, invalidateRequests]);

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
      toast.success('Device list refreshed.');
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
    if (busyKey || isLoading || isRefreshing || loadError) return;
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

  const handleTrust = async (device: DeviceRecord, confirmedPhrase = '') => {
    if (busyKey || isLoading || isRefreshing || loadError) return;
    if (!managementApiAvailable) {
      toast.error('Device trust update is unavailable in fallback mode. Start backend with /api/devices.');
      return;
    }

    const phrase = fingerprintPhrase.trim();
    if (phrase && phrase !== confirmedPhrase) {
      trustTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setPendingTrust({ device, phrase });
      return;
    }

    const nextTrusted = !device.trusted;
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
          fingerprintVerifiedPrompt: Boolean(confirmedPhrase),
        },
      });
    } catch (error) {
      toast.error(getActionError(error, 'Unable to update device trust status.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleLogoutAll = async () => {
    if (busyKey || isLoading || isRefreshing || loadError) return;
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

  if (!hasLoaded && isLoading) return <LoadingState workspace title="Opening Devices" description="Loading your account’s active sessions." />;
  return (
    <>
      <DevicesWorkspace devices={deviceList} loading={isLoading} refreshing={isRefreshing} loaded={hasLoaded}
        managementAvailable={managementApiAvailable} error={loadError} busyKey={busyKey} asOf={asOf}
        fingerprint={fingerprintPhrase} onCopyFingerprint={() => void copyFingerprintPhrase()} onRefresh={() => void refreshSessions()}
        onTrust={device => void handleTrust(device)} onRevoke={device => void handleLogout(device)} onRevokeRemote={() => void handleLogoutAll()}
        health={sessionHealth} healthMode={healthMode} onHealthMode={setHealthMode} />
      <AlertDialog open={pendingTrust !== null} onOpenChange={(open) => { if (!open) setPendingTrust(null); }}>
        <AlertDialogContent onCloseAutoFocus={(event) => {
          if (trustTrigger.current?.isConnected) {
            event.preventDefault();
            trustTrigger.current.focus();
          }
          trustTrigger.current = null;
        }}>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm device trust change</AlertDialogTitle>
            <AlertDialogDescription>
              Compare this fingerprint phrase using a trusted channel before continuing.
              <span className="mt-2 block break-words font-mono text-foreground">{pendingTrust?.phrase}</span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              if (pendingTrust) void handleTrust(pendingTrust.device, pendingTrust.phrase);
            }}>
              {pendingTrust?.device.trusted ? 'Mark as unverified' : 'Trust device'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

