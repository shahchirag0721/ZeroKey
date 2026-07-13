import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';

export type ShareLinkStatus = 'active' | 'expired' | 'revoked' | 'exhausted';
export type ShareMode = 'recipient_key';

export type ShareLinkRecord = {
  id: string;
  token: string;
  itemType: string;
  itemLabel: string;
  vaultItemId: string | null;
  shareMode: ShareMode;
  shareCryptoVersion: number;
  maxViews: number;
  viewCount: number;
  remainingViews: number;
  expiresAt: string;
  revokedAt: string | null;
  lastViewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  status: ShareLinkStatus;
  active: boolean;
  hasAccessCode: boolean;
  hasRecipientEnvelope: boolean;
};

export type PublicShareMeta = {
  token: string;
  itemType: string;
  itemLabel: string;
  shareMode: ShareMode;
  shareCryptoVersion: number;
  expiresAt: string;
  maxViews: number;
  viewCount: number;
  remainingViews: number;
  requiresAccessCode: boolean;
  status: ShareLinkStatus;
};

export type PublicShareOpenPayload = {
  share: PublicShareMeta & {
    encryptedPayload: string;
    payloadNonce: string;
    sealedShareKey: string | null;
    sealedShareKeyNonce: string | null;
    recipientPublicKey: string | null;
    senderEphemeralPublicKey: string | null;
  };
};

type ShareCreatePayload = {
  vaultItemId: string | null;
  itemType: string;
  itemLabel: string;
  shareCryptoVersion?: number;
  encryptedPayload: string;
  payloadNonce: string;
  sealedShareKey?: string;
  sealedShareKeyNonce?: string;
  recipientPublicKey?: string;
  senderEphemeralPublicKey?: string;
  expiresInHours: number;
  maxViews: number;
  accessCode?: string;
};

function normalizeStatus(value: unknown): ShareLinkStatus {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (raw === 'active' || raw === 'expired' || raw === 'revoked' || raw === 'exhausted') {
    return raw;
  }
  return 'expired';
}

function normalizeShareMode(value: unknown): ShareMode {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (raw !== 'recipient_key') return 'recipient_key';
  return 'recipient_key';
}

function normalizeShareLink(raw: unknown): ShareLinkRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const id = typeof record.id === 'string' ? record.id : '';
  const token = typeof record.token === 'string' ? record.token : '';
  if (!id || !token) return null;

  const maxViews = Number(record.maxViews);
  const viewCount = Number(record.viewCount);
  const remainingViews = Number(record.remainingViews);
  const status = normalizeStatus(record.status);
  const shareMode = normalizeShareMode(record.shareMode);
  const shareCryptoVersion = Number(record.shareCryptoVersion);

  return {
    id,
    token,
    itemType: typeof record.itemType === 'string' ? record.itemType : 'login',
    itemLabel: typeof record.itemLabel === 'string' ? record.itemLabel : 'Vault item',
    vaultItemId: typeof record.vaultItemId === 'string' ? record.vaultItemId : null,
    shareMode,
    shareCryptoVersion: Number.isFinite(shareCryptoVersion) && shareCryptoVersion > 0 ? shareCryptoVersion : 1,
    maxViews: Number.isFinite(maxViews) ? maxViews : 0,
    viewCount: Number.isFinite(viewCount) ? viewCount : 0,
    remainingViews: Number.isFinite(remainingViews) ? remainingViews : 0,
    expiresAt: typeof record.expiresAt === 'string' ? record.expiresAt : new Date().toISOString(),
    revokedAt: typeof record.revokedAt === 'string' ? record.revokedAt : null,
    lastViewedAt: typeof record.lastViewedAt === 'string' ? record.lastViewedAt : null,
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date().toISOString(),
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : new Date().toISOString(),
    status,
    active: status === 'active',
    hasAccessCode: Boolean(record.hasAccessCode),
    hasRecipientEnvelope: Boolean(record.hasRecipientEnvelope),
  };
}

function normalizePublicMeta(raw: unknown): PublicShareMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const token = typeof record.token === 'string' ? record.token : '';
  if (!token) return null;
  return {
    token,
    itemType: typeof record.itemType === 'string' ? record.itemType : 'login',
    itemLabel: typeof record.itemLabel === 'string' ? record.itemLabel : 'Shared item',
    shareMode: normalizeShareMode(record.shareMode),
    shareCryptoVersion: Number(record.shareCryptoVersion) || 1,
    expiresAt: typeof record.expiresAt === 'string' ? record.expiresAt : new Date().toISOString(),
    maxViews: Number(record.maxViews) || 0,
    viewCount: Number(record.viewCount) || 0,
    remainingViews: Number(record.remainingViews) || 0,
    requiresAccessCode: Boolean(record.requiresAccessCode),
    status: normalizeStatus(record.status),
  };
}

function getAuthConfig() {
  const token = getAuthToken();
  if (!token) return null;
  return {
    timeout: 15000,
  };
}

export async function fetchOwnedShareLinks(): Promise<ShareLinkRecord[]> {
  const authConfig = getAuthConfig();
  if (!authConfig) throw new Error('Session expired. Please login again.');

  const res = await axios.get(apiUrl('/api/share'), authConfig);
  const incoming = Array.isArray(res.data?.links) ? res.data.links : [];
  return incoming
    .map((entry: unknown) => normalizeShareLink(entry))
    .filter((entry: ShareLinkRecord | null): entry is ShareLinkRecord => Boolean(entry));
}

export async function createShareLink(payload: ShareCreatePayload): Promise<ShareLinkRecord> {
  const authConfig = getAuthConfig();
  if (!authConfig) throw new Error('Session expired. Please login again.');

  const requestBody = {
    vaultItemId: payload.vaultItemId,
    itemType: payload.itemType,
    itemLabel: payload.itemLabel,
    shareMode: 'recipient_key',
    shareCryptoVersion: payload.shareCryptoVersion || 1,
    encryptedPayload: payload.encryptedPayload,
    payloadNonce: payload.payloadNonce,
    sealedShareKey: payload.sealedShareKey,
    sealedShareKeyNonce: payload.sealedShareKeyNonce,
    recipientPublicKey: payload.recipientPublicKey,
    senderEphemeralPublicKey: payload.senderEphemeralPublicKey,
    expiresInHours: payload.expiresInHours,
    maxViews: payload.maxViews,
    accessCode: payload.accessCode,
  };

  const res = await axios.post(apiUrl('/api/share'), requestBody, authConfig);
  const normalized = normalizeShareLink(res.data?.link);
  if (!normalized) {
    throw new Error('Share link response invalid.');
  }
  return normalized;
}

export async function revokeShareLink(shareId: string): Promise<ShareLinkRecord> {
  const authConfig = getAuthConfig();
  if (!authConfig) throw new Error('Session expired. Please login again.');

  const res = await axios.post(apiUrl(`/api/share/${shareId}/revoke`), {}, authConfig);
  const normalized = normalizeShareLink(res.data?.link);
  if (!normalized) {
    throw new Error('Share revoke response invalid.');
  }
  return normalized;
}

export async function fetchPublicShareMeta(token: string): Promise<PublicShareMeta> {
  const res = await axios.get(apiUrl(`/api/share/public/${token}/meta`), {
    timeout: 15000,
  });
  const normalized = normalizePublicMeta(res.data?.share);
  if (!normalized) {
    throw new Error('Share metadata invalid.');
  }
  return normalized;
}

export async function openPublicShare(token: string, accessCode?: string): Promise<PublicShareOpenPayload> {
  const challengeRes = await axios.post(
    apiUrl(`/api/share/public/${token}/open/challenge`),
    {},
    { timeout: 15000 },
  );
  const openChallengeId = typeof challengeRes.data?.challengeId === 'string'
    ? challengeRes.data.challengeId
    : '';
  if (!openChallengeId) {
    throw new Error('Share open challenge missing.');
  }

  const res = await axios.post(
    apiUrl(`/api/share/public/${token}/open`),
    {
      accessCode: accessCode || undefined,
      openChallengeId,
    },
    { timeout: 15000 },
  );

  const meta = normalizePublicMeta(res.data?.share);
  const encryptedPayload = typeof res.data?.share?.encryptedPayload === 'string'
    ? res.data.share.encryptedPayload
    : '';
  const payloadNonce = typeof res.data?.share?.payloadNonce === 'string'
    ? res.data.share.payloadNonce
    : '';
  const sealedShareKey = typeof res.data?.share?.sealedShareKey === 'string'
    ? res.data.share.sealedShareKey
    : null;
  const sealedShareKeyNonce = typeof res.data?.share?.sealedShareKeyNonce === 'string'
    ? res.data.share.sealedShareKeyNonce
    : null;
  const recipientPublicKey = typeof res.data?.share?.recipientPublicKey === 'string'
    ? res.data.share.recipientPublicKey
    : null;
  const senderEphemeralPublicKey = typeof res.data?.share?.senderEphemeralPublicKey === 'string'
    ? res.data.share.senderEphemeralPublicKey
    : null;

  if (!meta || !encryptedPayload || !payloadNonce) {
    throw new Error('Share payload invalid.');
  }
  if (!sealedShareKey || !sealedShareKeyNonce || !senderEphemeralPublicKey || !recipientPublicKey) {
    throw new Error('Share recipient envelope is missing.');
  }

  return {
    share: {
      ...meta,
      encryptedPayload,
      payloadNonce,
      sealedShareKey,
      sealedShareKeyNonce,
      recipientPublicKey,
      senderEphemeralPublicKey,
    },
  };
}


