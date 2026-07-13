import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';

export type EmergencyAccessStatus = 'pending' | 'approved' | 'declined' | 'revoked' | 'expired';

export type OutgoingEmergencyRequest = {
  id: string;
  status: EmergencyAccessStatus;
  waitHours: number;
  note: string | null;
  granteeUserId: string | null;
  granteeLinked: boolean;
  granteeEmail: string;
  granteeEmailMasked: string;
  ownerFingerprintPhrase: string | null;
  approvedAt: string | null;
  declinedAt: string | null;
  revokedAt: string | null;
  packageVersion: number;
  hasEmergencyPackage: boolean;
  emergencyPackagePreparedAt: string | null;
  emergencyPackageReleasedAt: string | null;
  unlockAt: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  canRevoke: boolean;
  eligibleNow: boolean;
};

export type IncomingEmergencyRequest = {
  id: string;
  status: EmergencyAccessStatus;
  waitHours: number;
  note: string | null;
  ownerUserId: string;
  ownerFingerprintPhrase: string | null;
  ownerEmailMasked: string | null;
  approvedAt: string | null;
  declinedAt: string | null;
  revokedAt: string | null;
  packageVersion: number;
  hasEmergencyPackage: boolean;
  emergencyPackagePreparedAt: string | null;
  emergencyPackageReleasedAt: string | null;
  unlockAt: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  canApprove: boolean;
  canDecline: boolean;
  eligibleNow: boolean;
  canFetchEmergencyPackage: boolean;
};

export type EmergencyPackagePayload = {
  requestId: string;
  packageVersion: number;
  emergencyPackageCiphertext: string;
  emergencyPackageNonce: string;
  ownerEphemeralPublicKey: string;
  granteePublicKey: string;
  preparedAt: string | null;
  releasedAt: string | null;
};

export type EmergencyAccessSnapshot = {
  outgoing: OutgoingEmergencyRequest[];
  incoming: IncomingEmergencyRequest[];
  stats: {
    outgoingPending: number;
    incomingPending: number;
    approved: number;
    eligibleNow: number;
  };
  serverTime: string | null;
};

function normalizeStatus(value: unknown): EmergencyAccessStatus {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (raw === 'pending' || raw === 'approved' || raw === 'declined' || raw === 'revoked' || raw === 'expired') {
    return raw;
  }
  return 'pending';
}

function toStringValue(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function toNullableString(value: unknown) {
  return typeof value === 'string' ? value : null;
}

function toNumberValue(value: unknown, fallback = 0) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return parsed;
}

function normalizeOutgoing(raw: unknown): OutgoingEmergencyRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const id = toStringValue(row.id);
  if (!id) return null;

  return {
    id,
    status: normalizeStatus(row.status),
    waitHours: toNumberValue(row.waitHours, 24),
    note: toNullableString(row.note),
    granteeUserId: toNullableString(row.granteeUserId),
    granteeLinked: Boolean(row.granteeLinked),
    granteeEmail: toStringValue(row.granteeEmail),
    granteeEmailMasked: toStringValue(row.granteeEmailMasked, 'hidden-email'),
    ownerFingerprintPhrase: toNullableString(row.ownerFingerprintPhrase),
    approvedAt: toNullableString(row.approvedAt),
    declinedAt: toNullableString(row.declinedAt),
    revokedAt: toNullableString(row.revokedAt),
    packageVersion: toNumberValue(row.packageVersion, 1),
    hasEmergencyPackage: Boolean(row.hasEmergencyPackage),
    emergencyPackagePreparedAt: toNullableString(row.emergencyPackagePreparedAt),
    emergencyPackageReleasedAt: toNullableString(row.emergencyPackageReleasedAt),
    unlockAt: toStringValue(row.unlockAt, new Date().toISOString()),
    expiresAt: toStringValue(row.expiresAt, new Date().toISOString()),
    createdAt: toStringValue(row.createdAt, new Date().toISOString()),
    updatedAt: toStringValue(row.updatedAt, new Date().toISOString()),
    canRevoke: Boolean(row.canRevoke),
    eligibleNow: Boolean(row.eligibleNow),
  };
}

function normalizeIncoming(raw: unknown): IncomingEmergencyRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const id = toStringValue(row.id);
  const ownerUserId = toStringValue(row.ownerUserId);
  if (!id || !ownerUserId) return null;

  return {
    id,
    status: normalizeStatus(row.status),
    waitHours: toNumberValue(row.waitHours, 24),
    note: toNullableString(row.note),
    ownerUserId,
    ownerFingerprintPhrase: toNullableString(row.ownerFingerprintPhrase),
    ownerEmailMasked: toNullableString(row.ownerEmailMasked),
    approvedAt: toNullableString(row.approvedAt),
    declinedAt: toNullableString(row.declinedAt),
    revokedAt: toNullableString(row.revokedAt),
    packageVersion: toNumberValue(row.packageVersion, 1),
    hasEmergencyPackage: Boolean(row.hasEmergencyPackage),
    emergencyPackagePreparedAt: toNullableString(row.emergencyPackagePreparedAt),
    emergencyPackageReleasedAt: toNullableString(row.emergencyPackageReleasedAt),
    unlockAt: toStringValue(row.unlockAt, new Date().toISOString()),
    expiresAt: toStringValue(row.expiresAt, new Date().toISOString()),
    createdAt: toStringValue(row.createdAt, new Date().toISOString()),
    updatedAt: toStringValue(row.updatedAt, new Date().toISOString()),
    canApprove: Boolean(row.canApprove),
    canDecline: Boolean(row.canDecline),
    eligibleNow: Boolean(row.eligibleNow),
    canFetchEmergencyPackage: Boolean(row.canFetchEmergencyPackage),
  };
}

function normalizeEmergencyPackage(raw: unknown): EmergencyPackagePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const requestId = toStringValue(row.requestId);
  const emergencyPackageCiphertext = toStringValue(row.emergencyPackageCiphertext);
  const emergencyPackageNonce = toStringValue(row.emergencyPackageNonce);
  const ownerEphemeralPublicKey = toStringValue(row.ownerEphemeralPublicKey);
  const granteePublicKey = toStringValue(row.granteePublicKey);
  if (!requestId || !emergencyPackageCiphertext || !emergencyPackageNonce || !ownerEphemeralPublicKey || !granteePublicKey) {
    return null;
  }
  return {
    requestId,
    packageVersion: toNumberValue(row.packageVersion, 1),
    emergencyPackageCiphertext,
    emergencyPackageNonce,
    ownerEphemeralPublicKey,
    granteePublicKey,
    preparedAt: toNullableString(row.preparedAt),
    releasedAt: toNullableString(row.releasedAt),
  };
}

function getAuthConfig() {
  const token = getAuthToken();
  if (!token) return null;
  return {
    timeout: 15000,
  };
}

function normalizeSnapshot(raw: unknown): EmergencyAccessSnapshot {
  const payload = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const outgoingRaw = Array.isArray(payload.outgoing) ? payload.outgoing : [];
  const incomingRaw = Array.isArray(payload.incoming) ? payload.incoming : [];
  const statsRaw = payload.stats && typeof payload.stats === 'object'
    ? (payload.stats as Record<string, unknown>)
    : {};

  const outgoing = outgoingRaw
    .map((entry) => normalizeOutgoing(entry))
    .filter((entry): entry is OutgoingEmergencyRequest => Boolean(entry));
  const incoming = incomingRaw
    .map((entry) => normalizeIncoming(entry))
    .filter((entry): entry is IncomingEmergencyRequest => Boolean(entry));

  return {
    outgoing,
    incoming,
    stats: {
      outgoingPending: toNumberValue(statsRaw.outgoingPending, 0),
      incomingPending: toNumberValue(statsRaw.incomingPending, 0),
      approved: toNumberValue(statsRaw.approved, 0),
      eligibleNow: toNumberValue(statsRaw.eligibleNow, 0),
    },
    serverTime: toNullableString(payload.serverTime),
  };
}

export async function fetchEmergencyAccessSnapshot(): Promise<EmergencyAccessSnapshot> {
  const authConfig = getAuthConfig();
  if (!authConfig) throw new Error('Session expired. Please login again.');

  const res = await axios.get(apiUrl('/api/emergency-access'), authConfig);
  return normalizeSnapshot(res.data);
}

export async function createEmergencyAccessRequest(payload: {
  granteeEmail: string;
  waitHours: number;
  note?: string;
}): Promise<OutgoingEmergencyRequest> {
  const authConfig = getAuthConfig();
  if (!authConfig) throw new Error('Session expired. Please login again.');

  const res = await axios.post(
    apiUrl('/api/emergency-access/request'),
    {
      granteeEmail: payload.granteeEmail,
      waitHours: payload.waitHours,
      note: payload.note || undefined,
    },
    authConfig,
  );

  const normalized = normalizeOutgoing(res.data?.request);
  if (!normalized) {
    throw new Error('Emergency request response invalid.');
  }
  return normalized;
}

export async function approveEmergencyAccessRequest(requestId: string): Promise<IncomingEmergencyRequest> {
  const authConfig = getAuthConfig();
  if (!authConfig) throw new Error('Session expired. Please login again.');

  const res = await axios.post(apiUrl(`/api/emergency-access/${requestId}/approve`), {}, authConfig);
  const normalized = normalizeIncoming(res.data?.request);
  if (!normalized) {
    throw new Error('Emergency approve response invalid.');
  }
  return normalized;
}

export async function declineEmergencyAccessRequest(requestId: string): Promise<IncomingEmergencyRequest> {
  const authConfig = getAuthConfig();
  if (!authConfig) throw new Error('Session expired. Please login again.');

  const res = await axios.post(apiUrl(`/api/emergency-access/${requestId}/decline`), {}, authConfig);
  const normalized = normalizeIncoming(res.data?.request);
  if (!normalized) {
    throw new Error('Emergency decline response invalid.');
  }
  return normalized;
}

export async function revokeEmergencyAccessRequest(requestId: string): Promise<OutgoingEmergencyRequest> {
  const authConfig = getAuthConfig();
  if (!authConfig) throw new Error('Session expired. Please login again.');

  const res = await axios.post(apiUrl(`/api/emergency-access/${requestId}/revoke`), {}, authConfig);
  const normalized = normalizeOutgoing(res.data?.request);
  if (!normalized) {
    throw new Error('Emergency revoke response invalid.');
  }
  return normalized;
}

export async function upsertEmergencyAccessPackage(requestId: string, payload: {
  packageVersion?: number;
  emergencyPackageCiphertext: string;
  emergencyPackageNonce: string;
  ownerEphemeralPublicKey: string;
  granteePublicKey: string;
}): Promise<OutgoingEmergencyRequest> {
  const authConfig = getAuthConfig();
  if (!authConfig) throw new Error('Session expired. Please login again.');

  const res = await axios.post(
    apiUrl(`/api/emergency-access/${requestId}/package`),
    {
      packageVersion: payload.packageVersion || 1,
      emergencyPackageCiphertext: payload.emergencyPackageCiphertext,
      emergencyPackageNonce: payload.emergencyPackageNonce,
      ownerEphemeralPublicKey: payload.ownerEphemeralPublicKey,
      granteePublicKey: payload.granteePublicKey,
    },
    authConfig,
  );
  const normalized = normalizeOutgoing(res.data?.request);
  if (!normalized) {
    throw new Error('Emergency package update response invalid.');
  }
  return normalized;
}

export async function fetchEmergencyAccessPackage(requestId: string): Promise<EmergencyPackagePayload> {
  const authConfig = getAuthConfig();
  if (!authConfig) throw new Error('Session expired. Please login again.');

  const res = await axios.get(apiUrl(`/api/emergency-access/${requestId}/package`), authConfig);
  const normalized = normalizeEmergencyPackage(res.data?.package);
  if (!normalized) {
    throw new Error('Emergency package response invalid.');
  }
  return normalized;
}


