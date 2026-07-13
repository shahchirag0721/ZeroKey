import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';
import { getOrCreateDeviceId } from '@/lib/deviceId';
import { getDeviceKeyRegistrationPayload } from '@/lib/deviceAssertion';

export type StoredPasskeyRecord = {
  id: string;
  credentialId: string;
  nickname: string;
  transports: string[];
  createdAt: string;
  lastUsedAt: string | null;
};

type RegisterOptionsResponse = {
  challengeId: string;
  expiresAt: string;
  publicKey: {
    challenge: string;
    rp: {
      id: string;
      name: string;
    };
    user: {
      id: string;
      name: string;
      displayName: string;
    };
    pubKeyCredParams: { type: 'public-key'; alg: number }[];
    timeout?: number;
    attestation?: AttestationConveyancePreference;
    authenticatorSelection?: AuthenticatorSelectionCriteria;
    excludeCredentials?: {
      id: string;
      type: 'public-key';
      transports?: string[];
    }[];
  };
};

type AssertionOptionsResponse = {
  challengeId: string;
  expiresAt: string;
  publicKey: {
    challenge: string;
    rpId: string;
    timeout?: number;
    userVerification?: UserVerificationRequirement;
    allowCredentials?: {
      id: string;
      type: 'public-key';
      transports?: string[];
    }[];
  };
};

function authConfigOrThrow() {
  const token = getAuthToken();
  if (!token) {
    throw new Error('Session expired. Please login again.');
  }
  return {
    headers: {
      'x-device-id': getOrCreateDeviceId(),
    },
    timeout: 15000,
  };
}

function toBase64Url(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value: string) {
  const normalized = String(value || '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4 || 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function credentialToRegistrationPayload(
  credential: PublicKeyCredential,
  challengeId: string,
  nickname: string,
) {
  const response = credential.response as AuthenticatorAttestationResponse;
  const publicKey = typeof response.getPublicKey === 'function' ? response.getPublicKey() : null;
  const authenticatorData = typeof response.getAuthenticatorData === 'function'
    ? response.getAuthenticatorData()
    : null;
  if (!publicKey || !authenticatorData) {
    throw new Error('Browser does not provide required passkey registration data.');
  }

  const transports = typeof response.getTransports === 'function'
    ? response.getTransports().map((item) => String(item || ''))
    : [];

  return {
    challengeId,
    credentialId: credential.id,
    rawId: toBase64Url(new Uint8Array(credential.rawId)),
    clientDataJSON: toBase64Url(new Uint8Array(response.clientDataJSON)),
    authenticatorData: toBase64Url(new Uint8Array(authenticatorData)),
    publicKey: toBase64Url(new Uint8Array(publicKey)),
    transports,
    nickname,
  };
}

export function credentialToAssertionPayload(
  credential: PublicKeyCredential,
  challengeId: string,
) {
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    challengeId,
    credentialId: credential.id,
    rawId: toBase64Url(new Uint8Array(credential.rawId)),
    authenticatorData: toBase64Url(new Uint8Array(response.authenticatorData)),
    clientDataJSON: toBase64Url(new Uint8Array(response.clientDataJSON)),
    signature: toBase64Url(new Uint8Array(response.signature)),
  };
}

export function toNavigatorCreateOptions(input: RegisterOptionsResponse['publicKey']): PublicKeyCredentialCreationOptions {
  const excludeCredentials = (Array.isArray(input.excludeCredentials) ? input.excludeCredentials : [])
    .map((entry) => ({
      type: 'public-key' as const,
      id: fromBase64Url(entry.id),
      transports: Array.isArray(entry.transports)
        ? entry.transports as AuthenticatorTransport[]
        : undefined,
    }));

  return {
    challenge: fromBase64Url(input.challenge),
    rp: input.rp,
    user: {
      id: fromBase64Url(input.user.id),
      name: input.user.name,
      displayName: input.user.displayName,
    },
    pubKeyCredParams: input.pubKeyCredParams,
    timeout: input.timeout,
    attestation: input.attestation,
    authenticatorSelection: input.authenticatorSelection,
    excludeCredentials,
  };
}

export function toNavigatorAssertionOptions(input: AssertionOptionsResponse['publicKey']): PublicKeyCredentialRequestOptions {
  const allowCredentials = (Array.isArray(input.allowCredentials) ? input.allowCredentials : [])
    .map((entry) => ({
      type: 'public-key' as const,
      id: fromBase64Url(entry.id),
      transports: Array.isArray(entry.transports)
        ? entry.transports as AuthenticatorTransport[]
        : undefined,
    }));

  return {
    challenge: fromBase64Url(input.challenge),
    rpId: input.rpId,
    timeout: input.timeout,
    userVerification: input.userVerification,
    allowCredentials,
  };
}

export async function listServerPasskeys() {
  const res = await axios.get(apiUrl('/api/auth/passkeys'), authConfigOrThrow());
  return Array.isArray(res.data?.passkeys) ? res.data.passkeys as StoredPasskeyRecord[] : [];
}

export async function requestPasskeyRegisterOptions(nickname: string) {
  const res = await axios.post(
    apiUrl('/api/auth/passkeys/register/options'),
    { nickname },
    authConfigOrThrow(),
  );
  return res.data as RegisterOptionsResponse;
}

export async function verifyPasskeyRegistration(payload: ReturnType<typeof credentialToRegistrationPayload>) {
  const res = await axios.post(
    apiUrl('/api/auth/passkeys/register/verify'),
    payload,
    authConfigOrThrow(),
  );
  return res.data;
}

export async function requestPasskeyAssertionOptions() {
  const res = await axios.post(
    apiUrl('/api/auth/passkeys/assertion/options'),
    {},
    authConfigOrThrow(),
  );
  return res.data as AssertionOptionsResponse;
}

export async function verifyPasskeyAssertion(payload: ReturnType<typeof credentialToAssertionPayload>) {
  const res = await axios.post(
    apiUrl('/api/auth/passkeys/assertion/verify'),
    payload,
    authConfigOrThrow(),
  );
  return res.data;
}

export async function removeServerPasskey(passkeyId: string) {
  const res = await axios.delete(
    apiUrl(`/api/auth/passkeys/${encodeURIComponent(passkeyId)}`),
    authConfigOrThrow(),
  );
  return res.data;
}

export async function requestPasskeyLoginOptions(email: string) {
  const res = await axios.post(
    apiUrl('/api/auth/passkeys/login/options'),
    { email: String(email || '').trim() },
    { timeout: 15000, headers: { 'x-device-id': getOrCreateDeviceId() } },
  );
  return res.data as AssertionOptionsResponse & { kdfAlgorithm?: string };
}

export async function verifyPasskeyLogin(payload: ReturnType<typeof credentialToAssertionPayload>) {
  const deviceKeyRegistration = await getDeviceKeyRegistrationPayload();
  const res = await axios.post(
    apiUrl('/api/auth/passkeys/login/verify'),
    {
      ...payload,
      ...(deviceKeyRegistration || {}),
    },
    { timeout: 15000, headers: { 'x-device-id': getOrCreateDeviceId() } },
  );
  return res.data;
}


