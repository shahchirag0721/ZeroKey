import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { createPreferenceSync } from '@/lib/preferenceSync';
import { getAuthToken } from '@/lib/authToken';

export type NotificationSeverity = 'info' | 'success' | 'warning' | 'critical';
export type NotificationCategory = 'security' | 'breach' | 'system' | 'emergency' | 'share' | 'device' | 'vault' | string;

export type NotificationPreferenceState = {
  securityIncidents: boolean;
  breachRadar: boolean;
  systemUpgrades: boolean;
  emergencyAccess: boolean;
  shareActivity: boolean;
  deviceSessions: boolean;
  vaultActivity: boolean;
  updatedAt: string | null;
};

export type NotificationRecord = {
  id: string;
  category: NotificationCategory;
  type: string;
  title: string;
  message: string;
  severity: NotificationSeverity;
  entityType: string | null;
  entityId: string | null;
  payload: Record<string, unknown> | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
};

const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferenceState = {
  securityIncidents: true,
  breachRadar: true,
  systemUpgrades: true,
  emergencyAccess: true,
  shareActivity: true,
  deviceSessions: true,
  vaultActivity: false,
  updatedAt: null,
};

function getAuthConfig() {
  const token = getAuthToken();
  if (!token) return null;
  return {
    timeout: 15000,
  };
}

function toBool(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback;
}

function normalizeSeverity(value: unknown): NotificationSeverity {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (raw === 'info' || raw === 'success' || raw === 'warning' || raw === 'critical') {
    return raw;
  }
  return 'info';
}

function normalizePreferences(raw: unknown): NotificationPreferenceState {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  const value = raw as Record<string, unknown>;
  return {
    securityIncidents: toBool(value.securityIncidents, DEFAULT_NOTIFICATION_PREFERENCES.securityIncidents),
    breachRadar: toBool(value.breachRadar, DEFAULT_NOTIFICATION_PREFERENCES.breachRadar),
    systemUpgrades: toBool(value.systemUpgrades, DEFAULT_NOTIFICATION_PREFERENCES.systemUpgrades),
    emergencyAccess: toBool(value.emergencyAccess, DEFAULT_NOTIFICATION_PREFERENCES.emergencyAccess),
    shareActivity: toBool(value.shareActivity, DEFAULT_NOTIFICATION_PREFERENCES.shareActivity),
    deviceSessions: toBool(value.deviceSessions, DEFAULT_NOTIFICATION_PREFERENCES.deviceSessions),
    vaultActivity: toBool(value.vaultActivity, DEFAULT_NOTIFICATION_PREFERENCES.vaultActivity),
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : null,
  };
}

function normalizeNotification(raw: unknown): NotificationRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const id = typeof value.id === 'string' ? value.id : '';
  if (!id) return null;
  return {
    id,
    category: typeof value.category === 'string' ? value.category : 'system',
    type: typeof value.type === 'string' ? value.type : 'event',
    title: typeof value.title === 'string' ? value.title : 'Notification',
    message: typeof value.message === 'string' ? value.message : 'You have a new notification.',
    severity: normalizeSeverity(value.severity),
    entityType: typeof value.entityType === 'string' ? value.entityType : null,
    entityId: typeof value.entityId === 'string' ? value.entityId : null,
    payload: value.payload && typeof value.payload === 'object' && !Array.isArray(value.payload)
      ? value.payload as Record<string, unknown>
      : null,
    isRead: Boolean(value.isRead),
    readAt: typeof value.readAt === 'string' ? value.readAt : null,
    createdAt: typeof value.createdAt === 'string' ? value.createdAt : new Date().toISOString(),
  };
}

function isRouteMissing(error: unknown) {
  return axios.isAxiosError(error) && Number(error.response?.status) === 404;
}

type NotificationFields = Omit<NotificationPreferenceState, 'updatedAt'>;
const noticeSync = createPreferenceSync<NotificationFields>();
export const captureNotificationRead = noticeSync.captureRefresh;

export async function fetchNotificationPreferencesFromServer(): Promise<NotificationPreferenceState | null> {
  const authConfig = getAuthConfig();
  if (!authConfig) return null;
  const current = noticeSync.captureRead();
  const res = await axios.get(apiUrl('/api/preferences/notifications'), authConfig);
  return current() ? normalizePreferences(res.data?.preferences) : null;
}

export async function saveNotificationPreferencesToServer(
  changes: Partial<NotificationFields>,
): Promise<NotificationPreferenceState | null> {
  const authConfig = getAuthConfig();
  if (!authConfig) return null;
  return noticeSync.save(changes, async patch => {
    const res = await axios.put(apiUrl('/api/preferences/notifications'), {
      securityIncidents: patch.securityIncidents,
      breachRadar: patch.breachRadar,
      systemUpgrades: patch.systemUpgrades,
      emergencyAccess: patch.emergencyAccess,
      shareActivity: patch.shareActivity,
      deviceSessions: patch.deviceSessions,
      vaultActivity: patch.vaultActivity,
    }, authConfig);
    return normalizePreferences(res.data?.preferences);
  });
}

export async function fetchNotifications(params?: {
  status?: 'all' | 'unread';
  limit?: number;
  category?: string;
}): Promise<{ notifications: NotificationRecord[]; unreadCount: number }> {
  const authConfig = getAuthConfig();
  if (!authConfig) return { notifications: [], unreadCount: 0 };

  const query = new URLSearchParams();
  query.set('status', params?.status || 'all');
  if (params?.limit) query.set('limit', String(params.limit));
  if (params?.category) query.set('category', params.category);

  let res;
  try {
    res = await axios.get(
      apiUrl(`/api/notifications?${query.toString()}`),
      authConfig,
    );
  } catch (error) {
    if (isRouteMissing(error)) {
      return { notifications: [], unreadCount: 0 };
    }
    throw error;
  }

  const rows = Array.isArray(res.data?.notifications) ? res.data.notifications : [];
  return {
    notifications: rows
      .map((row: unknown) => normalizeNotification(row))
      .filter((row: NotificationRecord | null): row is NotificationRecord => Boolean(row)),
    unreadCount: Number(res.data?.unreadCount) || 0,
  };
}

export async function fetchUnreadNotificationCount(): Promise<number> {
  const authConfig = getAuthConfig();
  if (!authConfig) return 0;
  let res;
  try {
    res = await axios.get(apiUrl('/api/notifications/unread-count'), authConfig);
  } catch (error) {
    if (isRouteMissing(error)) return 0;
    throw error;
  }
  return Number(res.data?.unreadCount) || 0;
}

export async function markNotificationRead(notificationId: string): Promise<NotificationRecord | null> {
  const authConfig = getAuthConfig();
  if (!authConfig) return null;
  const safeId = String(notificationId || '').trim();
  if (!safeId) return null;
  let res;
  try {
    res = await axios.post(apiUrl(`/api/notifications/${safeId}/read`), {}, authConfig);
  } catch (error) {
    if (isRouteMissing(error)) return null;
    throw error;
  }
  return normalizeNotification(res.data?.notification);
}

export async function markAllNotificationsRead(): Promise<number> {
  const authConfig = getAuthConfig();
  if (!authConfig) return 0;
  let res;
  try {
    res = await axios.post(apiUrl('/api/notifications/read-all'), {}, authConfig);
  } catch (error) {
    if (isRouteMissing(error)) return 0;
    throw error;
  }
  return Number(res.data?.updated) || 0;
}


