import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link, useLocation, useParams } from 'react-router-dom';
import { AlertTriangle, Eye, EyeOff, ExternalLink, KeyRound, Lock, RefreshCw, Shield } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { decryptSharePayloadWithRecipientKey } from '@/lib/shareCrypto';
import { fetchPublicShareMeta, openPublicShare, type PublicShareMeta } from '@/lib/shareApi';

type DecryptedSharePayload = {
  version?: number;
  itemType?: string;
  title?: string;
  subtitle?: string;
  senderFingerprintPhrase?: string;
  fields?: Array<{
    label?: string;
    value?: string;
    secret?: boolean;
    multiline?: boolean;
    type?: 'text' | 'url';
  }>;
  sharedAt?: string;
  // Legacy compatibility
  username?: string;
  password?: string;
  url?: string;
  notes?: string;
};

type NormalizedField = {
  label: string;
  value: string;
  secret: boolean;
  multiline: boolean;
  type: 'text' | 'url';
};

type NormalizedPayload = {
  itemType: string;
  title: string;
  subtitle: string;
  sharedAt: string;
  senderFingerprintPhrase: string;
  fields: NormalizedField[];
};

function parseHashRecipientPrivateKey(hashValue: string): string {
  const raw = String(hashValue || '').replace(/^#/, '');
  if (!raw) return '';
  const params = new URLSearchParams(raw);
  return (params.get('rk') || '').trim();
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'N/A';
  return date.toLocaleString();
}

function toSafeText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function toNormalizedField(raw: unknown): NormalizedField | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const label = toSafeText(item.label);
  const value = toSafeText(item.value);
  if (!label || !value) return null;
  return {
    label,
    value,
    secret: Boolean(item.secret),
    multiline: Boolean(item.multiline),
    type: item.type === 'url' ? 'url' : 'text',
  };
}

function normalizePayload(raw: DecryptedSharePayload): NormalizedPayload {
  const normalizedFields = Array.isArray(raw.fields)
    ? raw.fields
      .map((entry) => toNormalizedField(entry))
      .filter((entry): entry is NormalizedField => Boolean(entry))
    : [];

  if (normalizedFields.length > 0) {
    return {
      itemType: toSafeText(raw.itemType) || 'login',
      title: toSafeText(raw.title) || 'Shared item',
      subtitle: toSafeText(raw.subtitle),
      sharedAt: toSafeText(raw.sharedAt),
      senderFingerprintPhrase: toSafeText(raw.senderFingerprintPhrase),
      fields: normalizedFields,
    };
  }

  // Legacy links compatibility
  const legacy: NormalizedField[] = [];
  const pushLegacy = (
    label: string,
    value: unknown,
    options: Omit<NormalizedField, 'label' | 'value'> = {
      secret: false,
      multiline: false,
      type: 'text',
    },
  ) => {
    const safe = toSafeText(value);
    if (!safe) return;
    legacy.push({
      label,
      value: safe,
      secret: Boolean(options.secret),
      multiline: Boolean(options.multiline),
      type: options.type || 'text',
    });
  };

  pushLegacy('Username', raw.username);
  pushLegacy('Password', raw.password, { secret: true, multiline: false, type: 'text' });
  pushLegacy('URL', raw.url, { secret: false, multiline: false, type: 'url' });
  pushLegacy('Notes', raw.notes, { secret: false, multiline: true, type: 'text' });

  return {
    itemType: toSafeText(raw.itemType) || 'login',
    title: toSafeText(raw.title) || 'Shared item',
    subtitle: toSafeText(raw.subtitle),
    sharedAt: toSafeText(raw.sharedAt),
    senderFingerprintPhrase: toSafeText(raw.senderFingerprintPhrase),
    fields: legacy,
  };
}

function resolveErrorMessage(error: unknown): string {
  if (!axios.isAxiosError(error)) {
    if (error instanceof Error) {
      const raw = error.message.trim();
      const fingerprint = `${error.name} ${raw}`.toLowerCase();
      if (fingerprint.includes('invalid key format')) {
        return 'Recipient private key format is invalid. Paste a Base64url key.';
      }
      if (
        fingerprint.includes('operationerror')
        || fingerprint.includes('dataerror')
        || fingerprint.includes('decrypt')
        || fingerprint.includes('unable to decrypt')
      ) {
        return 'Recipient private key is invalid. Paste the correct private key and try again.';
      }
      return raw || 'Unable to open shared secret.';
    }
    return 'Unable to open shared secret.';
  }
  const responseError = typeof error.response?.data?.error === 'string'
    ? error.response.data.error.trim()
    : '';
  if (responseError) return responseError;
  const responseMessage = typeof error.response?.data?.message === 'string'
    ? error.response.data.message.trim()
    : '';
  if (responseMessage) return responseMessage;
  if (error.response?.status === 404) return 'Share link not found.';
  if (error.response?.status === 410) return 'This share link is expired/revoked or view limit reached.';
  if (error.response?.status === 403) return 'Invalid access password.';
  return (error.message || '').trim() || 'Unable to open shared secret.';
}

export default function SharedSecretView() {
  const { token = '' } = useParams();
  const location = useLocation();
  const recipientPrivateKey = useMemo(() => parseHashRecipientPrivateKey(location.hash), [location.hash]);

  const [meta, setMeta] = useState<PublicShareMeta | null>(null);
  const [payload, setPayload] = useState<DecryptedSharePayload | null>(null);
  const [accessCode, setAccessCode] = useState('');
  const [recipientPrivateKeyInput, setRecipientPrivateKeyInput] = useState(recipientPrivateKey);
  const [revealedSecretFields, setRevealedSecretFields] = useState<Record<string, boolean>>({});
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  const normalizedPayload = useMemo(
    () => (payload ? normalizePayload(payload) : null),
    [payload],
  );
  const effectiveRecipientPrivateKey = recipientPrivateKeyInput.trim();

  const loadMeta = async () => {
    if (!token) {
      setPayload(null);
      setError('Invalid share link.');
      return;
    }
    try {
      setLoadingMeta(true);
      const data = await fetchPublicShareMeta(token);
      setMeta(data);
      setError('');
    } catch (e: unknown) {
      setError(resolveErrorMessage(e));
      setMeta(null);
      setPayload(null);
    } finally {
      setLoadingMeta(false);
    }
  };

  useEffect(() => {
    void loadMeta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    setRecipientPrivateKeyInput(recipientPrivateKey);
  }, [recipientPrivateKey]);

  useEffect(() => {
    setRevealedSecretFields({});
  }, [payload]);

  const handleOpen = async () => {
    if (!token) {
      setError('Invalid share link.');
      return;
    }

    try {
      setOpening(true);
      const opened = await openPublicShare(token, accessCode.trim() || undefined);
      if (!effectiveRecipientPrivateKey) {
        setPayload(null);
        setError('Recipient private key missing. Add #rk=... in URL or paste private key below.');
        return;
      }
      if (
        !opened.share.sealedShareKey
        || !opened.share.sealedShareKeyNonce
        || !opened.share.senderEphemeralPublicKey
        || !opened.share.recipientPublicKey
      ) {
        setPayload(null);
        setError('Share envelope is incomplete.');
        return;
      }
      const decrypted = await decryptSharePayloadWithRecipientKey<DecryptedSharePayload>({
        encryptedPayload: opened.share.encryptedPayload,
        payloadNonce: opened.share.payloadNonce,
        sealedShareKey: opened.share.sealedShareKey,
        sealedShareKeyNonce: opened.share.sealedShareKeyNonce,
        recipientPublicKey: opened.share.recipientPublicKey,
        senderEphemeralPublicKey: opened.share.senderEphemeralPublicKey,
        recipientPrivateKey: effectiveRecipientPrivateKey,
      });
      setPayload(decrypted);
      setMeta(opened.share);
      setError('');
    } catch (e: unknown) {
      const message = resolveErrorMessage(e);
      setPayload(null);
      setError(message);
      toast.error(message);
    } finally {
      setOpening(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-white px-4 py-10 relative">
      <div className="fixed inset-0 pointer-events-none bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-primary/10 via-background to-background"></div>
      <div className="max-w-3xl mx-auto space-y-6 relative z-10">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold flex items-center gap-3">
              <div className="p-2 rounded-xl border border-primary/20 bg-primary/10 shadow-[0_0_15px_rgba(16,185,129,0.2)]">
                <Shield className="w-5 h-5 text-primary" />
              </div>
              Secure Shared Secret
            </h1>
            <p className="text-sm text-slate-400 mt-2">
              Link token: <span className="font-mono text-primary">{token || 'invalid'}</span>
            </p>
          </div>
          <Link to="/login">
            <Button variant="outline" className="border-white/10 bg-white/[0.02] hover:bg-white/[0.05]">
              Open App
            </Button>
          </Link>
        </div>

        {!effectiveRecipientPrivateKey && (
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-amber-200 text-sm flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 mt-0.5" />
            <>Recipient private key missing. Use <span className="font-mono">#rk=...</span> or paste private key in form.</>
          </div>
        )}

        <div className="rounded-[2rem] border border-white/10 bg-background/40 backdrop-blur-3xl shadow-glass p-6 md:p-8 space-y-4 relative overflow-hidden">
          <div className="absolute inset-x-6 -top-px h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent"></div>
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-slate-100">Link Details</h2>
            <Button
              onClick={() => void loadMeta()}
              size="sm"
              variant="outline"
              className="border-white/10 bg-white/[0.02] hover:bg-white/[0.05]"
            >
              <RefreshCw className={`w-4 h-4 mr-2 ${loadingMeta ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>

          {loadingMeta && (
            <p className="text-sm text-slate-400">Loading share metadata...</p>
          )}

          {!loadingMeta && meta && (
            <div className="grid sm:grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl border border-white/5 bg-white/[0.02] p-4 text-center">
                <p className="text-slate-500 text-xs uppercase tracking-widest mb-1">Item</p>
                <p className="text-slate-100 font-medium">{meta.itemLabel}</p>
              </div>
              <div className="rounded-xl border border-white/5 bg-white/[0.02] p-4 text-center">
                <p className="text-slate-500 text-xs uppercase tracking-widest mb-1">Type</p>
                <p className="text-slate-100 font-medium">{meta.itemType}</p>
              </div>
              <div className="rounded-xl border border-white/5 bg-white/[0.02] p-4 text-center">
                <p className="text-slate-500 text-xs uppercase tracking-widest mb-1">Views</p>
                <p className="text-slate-100 font-medium">{meta.viewCount}/{meta.maxViews}</p>
              </div>
              <div className="rounded-xl border border-white/5 bg-white/[0.02] p-4 text-center">
                <p className="text-slate-500 text-xs uppercase tracking-widest mb-1">Expires</p>
                <p className="text-slate-100 font-medium">{formatDateTime(meta.expiresAt)}</p>
              </div>
            </div>
          )}

          {!loadingMeta && error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
              {error}
            </div>
          )}

          {!payload && meta && (
            <div className="space-y-3 pt-1">
              <div className="space-y-2">
                <label className="text-xs uppercase tracking-wider text-slate-400">Recipient Private Key</label>
                <Input
                  value={recipientPrivateKeyInput}
                  onChange={(e) => setRecipientPrivateKeyInput(e.target.value)}
                  placeholder="Paste recipient private key (base64url)"
                  className="bg-black/30 border-white/10"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                />
              </div>
              {meta.requiresAccessCode && (
                <div className="space-y-2">
                  <label className="text-xs uppercase tracking-wider text-slate-400">Access Password</label>
                  <Input
                    type="password"
                    value={accessCode}
                    onChange={(e) => setAccessCode(e.target.value)}
                    placeholder="Enter shared password"
                    className="bg-black/30 border-white/10"
                  />
                </div>
              )}
              <Button
                onClick={() => void handleOpen()}
                disabled={opening}
                className="bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold"
              >
                {opening ? <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> : <Lock className="w-4 h-4 mr-2" />}
                Open Shared Secret
              </Button>
            </div>
          )}
        </div>

        {normalizedPayload && (
          <div className="rounded-[2rem] border border-primary/20 bg-background/40 backdrop-blur-3xl shadow-[0_0_30px_rgba(16,185,129,0.1)] p-6 md:p-8 space-y-6 relative overflow-hidden">
            <div className="absolute inset-x-6 -top-px h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent"></div>
            <div className="flex items-center justify-between flex-wrap gap-3">
              <h2 className="font-semibold text-primary text-lg">Decrypted Secret</h2>
              <p className="text-[11px] text-slate-400">Secret fields stay masked until you tap eye icon.</p>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl border border-white/10 p-3">
                <p className="text-slate-500 text-xs uppercase">Title</p>
                <p className="text-slate-100">{normalizedPayload.title || 'N/A'}</p>
              </div>
              <div className="rounded-xl border border-white/10 p-3">
                <p className="text-slate-500 text-xs uppercase">Type</p>
                <p className="text-slate-100">{normalizedPayload.itemType || 'N/A'}</p>
              </div>
              {normalizedPayload.subtitle && (
                <div className="rounded-xl border border-white/10 p-3 sm:col-span-2">
                  <p className="text-slate-500 text-xs uppercase">Context</p>
                  <p className="text-slate-100">{normalizedPayload.subtitle}</p>
                </div>
              )}
              {normalizedPayload.sharedAt && (
                <div className="rounded-xl border border-white/10 p-3 sm:col-span-2">
                  <p className="text-slate-500 text-xs uppercase">Shared At</p>
                  <p className="text-slate-100">{formatDateTime(normalizedPayload.sharedAt)}</p>
                </div>
              )}
              {normalizedPayload.senderFingerprintPhrase && (
                <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3 sm:col-span-2">
                  <p className="text-cyan-200 text-xs uppercase">Sender Verification Phrase</p>
                  <p className="text-cyan-100 font-mono text-xs break-all mt-1">
                    {normalizedPayload.senderFingerprintPhrase}
                  </p>
                  <p className="text-cyan-300/80 text-[11px] mt-1">
                    Compare this phrase with sender via trusted channel before using shared secret.
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-3">
              {normalizedPayload.fields.map((field, index) => {
                const secretKey = `${field.label}-${index}`;
                const isSecretVisible = field.secret ? Boolean(revealedSecretFields[secretKey]) : true;
                const masked = field.secret && !isSecretVisible;
                return (
                  <div
                    key={`${field.label}-${index}`}
                    className="rounded-xl border border-white/5 bg-white/[0.02] p-4"
                  >
                    <p className="text-slate-500 text-xs uppercase tracking-widest mb-1.5">{field.label}</p>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        {field.type === 'url' && !masked ? (
                          <a
                            href={field.value}
                            target="_blank"
                            rel="noreferrer"
                            className="text-primary hover:text-emerald-300 hover:underline inline-flex items-center gap-2 break-all"
                          >
                            {field.value}
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        ) : (
                          <p className={`text-slate-100 ${field.multiline ? 'whitespace-pre-wrap break-words font-mono text-xs' : 'break-all'}`}>
                            {masked ? '************' : field.value}
                          </p>
                        )}
                      </div>
                      {field.secret && (
                        <button
                          type="button"
                          onClick={() => {
                            setRevealedSecretFields((prev) => ({
                              ...prev,
                              [secretKey]: !prev[secretKey],
                            }));
                          }}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]"
                          aria-label={isSecretVisible ? 'Hide secret field' : 'Show secret field'}
                          title={isSecretVisible ? 'Hide value' : 'Show value'}
                        >
                          {isSecretVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {normalizedPayload.fields.length === 0 && (
                <div className="rounded-xl border border-white/10 p-3 text-slate-400 text-sm">
                  No fields in this shared payload.
                </div>
              )}
            </div>
          </div>
        )}

        <div className="rounded-[2rem] border border-white/10 bg-background/40 backdrop-blur-3xl shadow-glass p-6 text-sm text-slate-400">
          <p className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-primary" />
            Keep this link private. Anyone with link + recipient private key can open the shared secret.
          </p>
        </div>
      </div>
    </div>
  );
}
