import { useEffect, useState } from 'react';
import LoadingState from '@/components/LoadingState';
import PasskeysWorkspace, { type PasskeySupportState } from '@/components/workspace/PasskeysWorkspace';
import { toast } from 'sonner';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import {
  credentialToAssertionPayload,
  credentialToRegistrationPayload,
  listServerPasskeys,
  removeServerPasskey,
  requestPasskeyAssertionOptions,
  requestPasskeyRegisterOptions,
  toNavigatorAssertionOptions,
  toNavigatorCreateOptions,
  verifyPasskeyAssertion,
  verifyPasskeyRegistration,
  type StoredPasskeyRecord,
} from '@/lib/passkeysApi';

function credentialIdToBase64Url(id: BufferSource) {
  const bytes = id instanceof ArrayBuffer
    ? new Uint8Array(id)
    : new Uint8Array(id.buffer, id.byteOffset, id.byteLength);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export default function PasskeysPage() {
  const [support, setSupport] = useState<PasskeySupportState>({
    hasPublicKeyCredential: false,
    isPlatformAuthenticatorAvailable: null,
    isConditionalMediationAvailable: null,
  });
  const [isCheckingSupport, setIsCheckingSupport] = useState(true);
  const [passkeys, setPasskeys] = useState<StoredPasskeyRecord[]>([]);
  const [nickname, setNickname] = useState('');
  const [isRegistering, setIsRegistering] = useState(false);
  const [busyCredentialId, setBusyCredentialId] = useState<string | null>(null);
  const [isLoadingPasskeys, setIsLoadingPasskeys] = useState(true);
  const [hasLoadedPasskeys, setHasLoadedPasskeys] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const secureContext = typeof window !== 'undefined' ? window.isSecureContext : false;
  const canCreatePasskey = secureContext && support.hasPublicKeyCredential;

  const loadPasskeys = async (silent = true) => {
    setLoadError(null);
    try {
      if (!silent) setIsLoadingPasskeys(true);
      const items = await listServerPasskeys();
      setPasskeys(items);
      setHasLoadedPasskeys(true);
    } catch (error: unknown) {
      setLoadError(error instanceof Error ? error.message : 'Unable to load passkeys.');
      if (!silent) {
        const message = error instanceof Error ? error.message : 'Unable to load passkeys.';
        toast.error(message);
      }
    } finally {
      if (!silent) setIsLoadingPasskeys(false);
    }
  };

  useEffect(() => {
    appendLocalActivityEvent({
      category: 'security',
      action: 'passkeys_page_opened',
      status: 'info',
      targetType: 'passkey',
      targetLabel: 'Passkeys page',
    });
    void loadPasskeys(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const checkSupport = async () => {
      if (typeof window === 'undefined' || typeof window.PublicKeyCredential === 'undefined') {
        if (!cancelled) {
          setSupport({
            hasPublicKeyCredential: false,
            isPlatformAuthenticatorAvailable: null,
            isConditionalMediationAvailable: null,
          });
          setIsCheckingSupport(false);
        }
        return;
      }

      try {
        const publicKeyCredential = window.PublicKeyCredential;
        const platform = typeof publicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
          ? await publicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
          : null;
        const conditionalMethod = (publicKeyCredential as typeof PublicKeyCredential & {
          isConditionalMediationAvailable?: () => Promise<boolean>;
        }).isConditionalMediationAvailable;
        const conditional = typeof conditionalMethod === 'function'
          ? await conditionalMethod()
          : null;

        if (!cancelled) {
          setSupport({
            hasPublicKeyCredential: true,
            isPlatformAuthenticatorAvailable: platform,
            isConditionalMediationAvailable: conditional,
          });
        }
      } catch {
        if (!cancelled) {
          setSupport({
            hasPublicKeyCredential: true,
            isPlatformAuthenticatorAvailable: null,
            isConditionalMediationAvailable: null,
          });
        }
      } finally {
        if (!cancelled) setIsCheckingSupport(false);
      }
    };

    void checkSupport();
    return () => {
      cancelled = true;
    };
  }, []);

  const registerPasskey = async () => {
    if (!canCreatePasskey) {
      toast.error('Passkeys require HTTPS (or localhost) with WebAuthn support.');
      return;
    }

    const suggestedName = nickname.trim() || `My Passkey ${passkeys.length + 1}`;
    setIsRegistering(true);
    try {
      const optionsPayload = await requestPasskeyRegisterOptions(suggestedName);
      const creationOptions = toNavigatorCreateOptions(optionsPayload.publicKey);
      const created = await navigator.credentials.create({ publicKey: creationOptions });

      if (!created || created.type !== 'public-key') {
        toast.error('Passkey request was canceled.');
        return;
      }

      const credential = created as PublicKeyCredential;
      const payload = credentialToRegistrationPayload(credential, optionsPayload.challengeId, suggestedName);
      await verifyPasskeyRegistration(payload);
      await loadPasskeys(false);
      setNickname('');
      toast.success('Passkey registered and synced to your account.');
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      const message = error instanceof Error ? error.message : '';
      if (name === 'NotAllowedError') {
        toast.error('Passkey setup was canceled or timed out.');
      } else if (name === 'InvalidStateError') {
        toast.info('This passkey may already be registered.');
      } else {
        toast.error(message || 'Unable to create passkey.');
      }
    } finally {
      setIsRegistering(false);
    }
  };

  const verifyPasskey = async (entry: StoredPasskeyRecord) => {
    if (!canCreatePasskey) {
      toast.error('Passkey verification is unavailable on this browser/device.');
      return;
    }

    setBusyCredentialId(entry.id);
    try {
      const optionsPayload = await requestPasskeyAssertionOptions();
      const options = toNavigatorAssertionOptions(optionsPayload.publicKey);
      const filteredAllowCredentials = (options.allowCredentials || []).filter((credential) => {
        const raw = credentialIdToBase64Url(credential.id);
        return raw === entry.credentialId;
      });
      if (filteredAllowCredentials.length > 0) {
        options.allowCredentials = filteredAllowCredentials;
      }

      const assertion = await navigator.credentials.get({ publicKey: options });
      if (!assertion || assertion.type !== 'public-key') {
        toast.error('Passkey verification was canceled.');
        return;
      }

      const credential = assertion as PublicKeyCredential;
      const payload = credentialToAssertionPayload(credential, optionsPayload.challengeId);
      await verifyPasskeyAssertion(payload);
      await loadPasskeys(true);
      toast.success(`Passkey verified: ${entry.nickname}`);
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      const message = error instanceof Error ? error.message : '';
      if (name === 'NotAllowedError') {
        toast.error('Verification was canceled or timed out.');
      } else {
        toast.error(message || 'Unable to verify this passkey.');
      }
    } finally {
      setBusyCredentialId(null);
    }
  };

  const removePasskey = async (entry: StoredPasskeyRecord) => {
    setBusyCredentialId(entry.id);
    try {
      await removeServerPasskey(entry.id);
      setPasskeys((prev) => prev.filter((item) => item.id !== entry.id));
      toast.success(`Passkey removed: ${entry.nickname}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to remove passkey.';
      toast.error(message);
    } finally {
      setBusyCredentialId(null);
    }
  };

  if (!hasLoadedPasskeys && isLoadingPasskeys) return <LoadingState workspace title="Opening Passkeys" description="Loading the passkeys associated with your account." />;
  return <PasskeysWorkspace
    support={support} secureContext={secureContext} isCheckingSupport={isCheckingSupport}
    passkeys={passkeys} isLoading={isLoadingPasskeys} hasLoaded={hasLoadedPasskeys} loadError={loadError}
    nickname={nickname} onNicknameChange={setNickname} isRegistering={isRegistering} busyCredentialId={busyCredentialId}
    onRegister={() => { void registerPasskey(); }} onRefresh={() => { void loadPasskeys(false); }}
    onVerify={entry => { void verifyPasskey(entry); }} onRemove={entry => { void removePasskey(entry); }}
  />;
}
