import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Fingerprint,
  Globe,
  KeyRound,
  Laptop,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import AboutSection from '@/components/AboutSection';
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

type PasskeySupportState = {
  hasPublicKeyCredential: boolean;
  isPlatformAuthenticatorAvailable: boolean | null;
  isConditionalMediationAvailable: boolean | null;
};

function formatTimestamp(iso: string | null) {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return date.toLocaleString();
}

function summarizeCredentialId(value: string) {
  if (!value) return 'Unknown';
  if (value.length <= 16) return value;
  return `${value.slice(0, 10)}...${value.slice(-6)}`;
}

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
  const [isLoadingPasskeys, setIsLoadingPasskeys] = useState(false);

  const secureContext = typeof window !== 'undefined' ? window.isSecureContext : false;
  const canCreatePasskey = secureContext && support.hasPublicKeyCredential;
  const supportLabel = support.hasPublicKeyCredential ? 'Supported' : 'Not Supported';
  const supportTone = support.hasPublicKeyCredential ? 'text-emerald-300' : 'text-rose-300';

  const loadPasskeys = async (silent = true) => {
    try {
      if (!silent) setIsLoadingPasskeys(true);
      const items = await listServerPasskeys();
      setPasskeys(items);
    } catch (error: unknown) {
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

  return (
    <div className="max-w-6xl mx-auto space-y-8 pb-12">
      <section className="relative overflow-hidden rounded-[2rem] border border-white/10 bg-background/40 backdrop-blur-3xl p-7 lg:p-8">
        <div className="absolute top-0 right-0 w-72 h-72 bg-cyan-500/10 blur-[90px] rounded-full pointer-events-none" />
        <div className="absolute -bottom-10 left-8 w-64 h-64 bg-blue-500/10 blur-[90px] rounded-full pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div>
            <p className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-cyan-300 font-bold mb-3">
              <Sparkles className="w-3.5 h-3.5" />
              Passkey Control Center
            </p>
            <h1 className="text-3xl lg:text-4xl font-black tracking-tight text-white">Passkeys</h1>
            <p className="text-slate-400 text-sm lg:text-base mt-2 max-w-2xl">
              Register and verify WebAuthn passkeys synced with your ZeroKey account.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5">
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
            <span className={`text-xs font-semibold uppercase tracking-wider ${supportTone}`}>
              WebAuthn: {isCheckingSupport ? 'Checking...' : supportLabel}
            </span>
          </div>
        </div>
      </section>

      <section className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-white/10 bg-[#111827]/50 p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center">
              <Laptop className="w-5 h-5 text-cyan-300" />
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider text-slate-500 font-semibold">Platform Authenticator</p>
              <p className="text-sm text-white font-semibold">
                {support.isPlatformAuthenticatorAvailable === null
                  ? 'Unknown'
                  : support.isPlatformAuthenticatorAvailable
                    ? 'Available'
                    : 'Unavailable'}
              </p>
            </div>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Checks whether this device supports a built-in authenticator.
          </p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#111827]/50 p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center">
              <Globe className="w-5 h-5 text-indigo-300" />
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider text-slate-500 font-semibold">Conditional UI</p>
              <p className="text-sm text-white font-semibold">
                {support.isConditionalMediationAvailable === null
                  ? 'Unknown'
                  : support.isConditionalMediationAvailable
                    ? 'Available'
                    : 'Unavailable'}
              </p>
            </div>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Indicates support for autofill-style passkey prompts.
          </p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#111827]/50 p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
              <KeyRound className="w-5 h-5 text-emerald-300" />
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider text-slate-500 font-semibold">Stored Passkeys</p>
              <p className="text-sm text-white font-semibold">{passkeys.length} credential{passkeys.length === 1 ? '' : 's'}</p>
            </div>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Account-bound credentials synced by backend.
          </p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#111827]/50 p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider text-slate-500 font-semibold">Secure Context</p>
              <p className="text-sm text-white font-semibold">{secureContext ? 'Yes' : 'No'}</p>
            </div>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Passkeys require HTTPS or localhost to operate.
          </p>
        </div>
      </section>

      <section className="rounded-[2rem] border border-cyan-500/20 bg-cyan-500/5 p-5 lg:p-6">
        <div className="flex flex-col lg:flex-row lg:items-end gap-4 lg:gap-5">
          <div className="flex-1">
            <p className="text-[11px] uppercase tracking-[0.18em] text-cyan-300 font-bold mb-2">Create Account Passkey</p>
            <Input
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
              placeholder="Passkey name (e.g. Office Laptop)"
              className="h-11 bg-[#0f172a]/70 border-cyan-500/20 text-white placeholder:text-slate-500"
            />
            <p className="text-xs text-cyan-100/80 mt-2">
              Register a passkey for phishing-resistant account authentication.
            </p>
          </div>
          <Button
            type="button"
            onClick={() => { void registerPasskey(); }}
            disabled={isRegistering}
            className="h-11 rounded-xl px-5 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-600 hover:to-blue-600 text-white font-semibold"
          >
            {isRegistering ? (
              <>
                <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                Creating...
              </>
            ) : (
              <>
                <Plus className="w-4 h-4 mr-2" />
                Create Passkey
              </>
            )}
          </Button>
        </div>
        {!canCreatePasskey && (
          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Passkey creation is unavailable until both secure context and WebAuthn support are present.
          </div>
        )}
      </section>

      <section className="rounded-[2rem] border border-white/10 bg-[#0b1220]/50 p-4 lg:p-6">
        <div className="flex items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-3">
            <Fingerprint className="w-5 h-5 text-cyan-300" />
            <h2 className="text-white font-semibold">Registered Passkeys</h2>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => { void loadPasskeys(false); }}
            className="border-white/10 hover:bg-white/5"
            disabled={isLoadingPasskeys}
          >
            {isLoadingPasskeys ? <RefreshCw className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          </Button>
        </div>

        {passkeys.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/[0.02] px-5 py-7 text-center">
            <p className="text-white font-semibold mb-1">No passkeys added yet</p>
            <p className="text-sm text-slate-400">Create your first passkey to enable WebAuthn-based sign-in.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {passkeys.map((entry) => (
              <div key={entry.id} className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <p className="text-white font-semibold">{entry.nickname}</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Credential: {summarizeCredentialId(entry.credentialId)}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Added: {formatTimestamp(entry.createdAt)} | Last used: {formatTimestamp(entry.lastUsedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="border-cyan-500/30 text-cyan-200 hover:bg-cyan-500/10"
                    disabled={busyCredentialId === entry.id}
                    onClick={() => { void verifyPasskey(entry); }}
                  >
                    Verify
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="border-rose-500/30 text-rose-200 hover:bg-rose-500/10"
                    disabled={busyCredentialId === entry.id}
                    onClick={() => { void removePasskey(entry); }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <AboutSection
        title="Passkey Notes"
        description="Passkeys are now account-backed and verified by backend challenge-response."
        bullets={[
          'Passkeys are registered with server-side challenge validation.',
          'Assertion verification checks RP hash, origin, and signature.',
          'You can remove or verify credentials from this page.',
        ]}
      />
    </div>
  );
}
