import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';
import { getOrCreateDeviceId } from '@/lib/deviceId';
import type { ActivityEvent } from '@/lib/activityApi';

export type DeviceStatus = 'current' | 'trusted' | 'unverified';

export type DeviceRecord = {
  id: string;
  deviceId: string;
  deviceNumber: number;
  label: string;
  userAgent: string | null;
  ipAddress: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  keyBound?: boolean;
  keyAlgorithm?: string | null;
  keyFingerprint?: string | null;
  keyRegisteredAt?: string | null;
  current: boolean;
  trusted: boolean;
  status: DeviceStatus;
};

export type DeviceStats = {
  total: number;
  trusted: number;
  unverified: number;
  remote: number;
};

type DevicesResponse = {
  devices: DeviceRecord[];
  stats: DeviceStats;
  managementApiAvailable: boolean;
};

function getAuthConfig() {
  const token = getAuthToken();
  if (!token) return null;

  return {
    headers: {
      'x-device-id': getOrCreateDeviceId(),
    },
    timeout: 15000,
  };
}

function toTimestamp(value: string) {
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function toDeviceManagementError(error: unknown, fallback: string): Error {
  if (axios.isAxiosError(error)) {
    const status = Number(error.response?.status || 0);
    const message = String(error.response?.data?.error || '').trim();
    const normalized = message.toLowerCase();

    if (status === 404) {
      return new Error('Device management API not loaded. Restart backend and retry.');
    }

    if (
      status === 401
      && (
        normalized.includes('device assertion')
        || normalized.includes('device binding')
        || normalized.includes('device key binding')
        || normalized.includes('challenge')
      )
    ) {
      return new Error('Device verification failed for this sensitive action. Login again in this browser and retry.');
    }

    if (message) return new Error(message);
  }
  return new Error(fallback);
}

function parseDeviceNumber(metadata: unknown): number | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const raw = (metadata as Record<string, unknown>).deviceNumber;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.floor(value);
}

function buildDevicesFromAuthEvents(events: ActivityEvent[], currentDeviceId: string): DeviceRecord[] {
  const map = new Map<string, DeviceRecord>();

  const sorted = [...events].sort((a, b) => toTimestamp(b.createdAt) - toTimestamp(a.createdAt));
  for (const event of sorted) {
    if (event.category !== 'auth') continue;
    if (event.targetType && event.targetType !== 'session') continue;

    const key = event.targetId
      || (event.deviceId ? `device-${event.deviceId}` : '')
      || (event.targetLabel ? `label-${String(event.targetLabel).toLowerCase()}` : '');
    if (!key) continue;

    const existing = map.get(key);
    const createdAt = event.createdAt || new Date().toISOString();
    const eventCurrent = Boolean(currentDeviceId) && event.deviceId === currentDeviceId;

    if (!existing) {
      const trusted = true;
      map.set(key, {
        id: event.targetId || key,
        deviceId: event.deviceId || key,
        deviceNumber: parseDeviceNumber(event.metadata) || map.size + 1,
        label: event.targetLabel || `Session ${map.size + 1}`,
        userAgent: event.userAgent || null,
        ipAddress: event.ipAddress || null,
        firstSeenAt: createdAt,
        lastSeenAt: createdAt,
        current: eventCurrent,
        trusted,
        status: eventCurrent ? 'current' : 'trusted',
      });
      continue;
    }

    if (toTimestamp(createdAt) < toTimestamp(existing.firstSeenAt)) {
      existing.firstSeenAt = createdAt;
    }
    if (toTimestamp(createdAt) > toTimestamp(existing.lastSeenAt)) {
      existing.lastSeenAt = createdAt;
      existing.userAgent = event.userAgent || existing.userAgent;
      existing.ipAddress = event.ipAddress || existing.ipAddress;
      existing.label = event.targetLabel || existing.label;
    }
    if (eventCurrent) {
      existing.current = true;
      existing.status = 'current';
    }
    if (!existing.deviceId && event.deviceId) {
      existing.deviceId = event.deviceId;
    }
  }

  return Array.from(map.values())
    .sort((a, b) => toTimestamp(b.lastSeenAt) - toTimestamp(a.lastSeenAt))
    .map((device, index) => ({
      ...device,
      deviceNumber: Number.isFinite(device.deviceNumber) && device.deviceNumber > 0 ? device.deviceNumber : index + 1,
    }));
}

async function fetchDevicesFromActivityFallback(authConfig: ReturnType<typeof getAuthConfig>): Promise<DevicesResponse> {
  const res = await axios.get(apiUrl('/api/activity'), {
    ...authConfig,
    params: {
      category: 'auth',
      limit: 500,
    },
  });
  const events = Array.isArray(res.data?.events) ? (res.data.events as ActivityEvent[]) : [];
  const currentDeviceId = getOrCreateDeviceId();
  const devices = buildDevicesFromAuthEvents(events, currentDeviceId);
  return {
    devices,
    stats: {
      total: devices.length,
      trusted: devices.filter((device) => device.trusted).length,
      unverified: devices.filter((device) => !device.current && !device.trusted).length,
      remote: devices.filter((device) => !device.current).length,
    },
    managementApiAvailable: false,
  };
}

export async function fetchDevices(): Promise<DevicesResponse> {
  const authConfig = getAuthConfig();
  if (!authConfig) {
    throw new Error('Session expired. Please login again.');
  }

  try {
    const res = await axios.get(apiUrl('/api/devices'), authConfig);
    const payload = res.data || {};
    const currentDeviceId = getOrCreateDeviceId();
    const incomingDevices: DeviceRecord[] = Array.isArray(payload.devices) ? payload.devices : [];
    let devices = incomingDevices;

    // Compatibility fallback: some older backend tokens may not tag "current" correctly.
    if (!incomingDevices.some((device) => Boolean(device?.current)) && currentDeviceId) {
      devices = incomingDevices.map((device: DeviceRecord) => {
        const isCurrent = device?.deviceId === currentDeviceId;
        if (!isCurrent) return device;
        return {
          ...device,
          current: true,
          status: 'current',
        };
      });
    }

    const stats = {
      total: devices.length,
      trusted: devices.filter((device: DeviceRecord) => Boolean(device.trusted)).length,
      unverified: devices.filter((device: DeviceRecord) => !device.current && !device.trusted).length,
      remote: devices.filter((device: DeviceRecord) => !device.current).length,
    };

    return {
      devices,
      stats,
      managementApiAvailable: true,
    };
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      return fetchDevicesFromActivityFallback(authConfig);
    }
    throw error;
  }
}

export async function setDeviceTrusted(deviceId: string, trusted: boolean): Promise<void> {
  const authConfig = getAuthConfig();
  if (!authConfig) {
    throw new Error('Session expired. Please login again.');
  }

  try {
    await axios.patch(apiUrl(`/api/devices/${deviceId}/trust`), { trusted }, authConfig);
  } catch (error) {
    throw toDeviceManagementError(error, 'Unable to update device trust status.');
  }
}

export async function revokeDeviceSession(deviceId: string): Promise<void> {
  const authConfig = getAuthConfig();
  if (!authConfig) {
    throw new Error('Session expired. Please login again.');
  }

  try {
    await axios.delete(apiUrl(`/api/devices/${deviceId}`), authConfig);
  } catch (error) {
    throw toDeviceManagementError(error, 'Unable to terminate device session.');
  }
}

export async function revokeAllRemoteSessions(): Promise<number> {
  const authConfig = getAuthConfig();
  if (!authConfig) {
    throw new Error('Session expired. Please login again.');
  }

  try {
    const res = await axios.post(apiUrl('/api/devices/revoke-remote'), {}, authConfig);
    return Number(res.data?.revokedCount) || 0;
  } catch (error) {
    throw toDeviceManagementError(error, 'Unable to revoke remote sessions.');
  }
}

