import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock3,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  ExternalLink,
  FileText,
  Globe,
  Key,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  User,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { copyTextToClipboardSecure } from '@/lib/clipboardSecurity';
import { decryptSharePayloadWithRecipientKey } from '@/lib/shareCrypto';
import { fetchPublicShareMeta, openPublicShare, type PublicShareMeta } from '@/lib/shareApi';
import '@/styles/shared-secret.css';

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

type TypeMeta = {
  label: string;
  icon: LucideIcon;
  tone: string;
};

const TYPE_META: Record<string, TypeMeta> = {
  login: { label: 'Login', icon: Globe, tone: 'blue' },
  card: { label: 'Card', icon: CreditCard, tone: 'rose' },
  identity: { label: 'Identity', icon: User, tone: 'violet' },
  note: { label: 'Secure note', icon: FileText, tone: 'amber' },
  sshkey: { label: 'SSH key', icon: Key, tone: 'green' },
  apikey: { label: 'API key', icon: KeyRound, tone: 'blue' },
};

function parseHashRecipientPrivateKey(hashValue: string): string {
  const raw = String(hashValue || '').replace(/^#/, '');
  if (!raw) return '';
  const params = new URLSearchParams(raw);
  return (params.get('rk') || '').trim();
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unavailable';
  return date.toLocaleString();
}

function toSafeText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isLikelyRecipientPrivateKey(value: string): boolean {
  const trimmed = String(value || '').trim();
  return /^[A-Za-z0-9_-]{16,4096}$/.test(trimmed);
}

function getTypeMeta(itemType: string): TypeMeta {
  const key = String(itemType || '').trim().toLowerCase();
  return TYPE_META[key] || TYPE_META.login;
}

function getSafeHttpUrl(value: string): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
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
        return 'Recipient private key format is invalid. Paste the Base64url key from the sender.';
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
  if (error.response?.status === 410) return 'This share link is expired, revoked, or out of views.';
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
  const [copiedField, setCopiedField] = useState('');
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');

  const normalizedPayload = useMemo(
    () => (payload ? normalizePayload(payload) : null),
    [payload],
  );
  const effectiveRecipientPrivateKey = recipientPrivateKeyInput.trim();
  const currentItemType = normalizedPayload?.itemType || meta?.itemType || 'login';
  const typeMeta = getTypeMeta(currentItemType);
  const TypeIcon = typeMeta.icon;
  const visibleViews = meta
    ? `${Math.max(0, Number(meta.remainingViews) || 0)} of ${Math.max(0, Number(meta.maxViews) || 0)} left`
    : 'Waiting';

  const loadMeta = useCallback(async () => {
    if (!token) {
      setPayload(null);
      setMeta(null);
      setError('Invalid share link.');
      setLoadingMeta(false);
      return;
    }
    try {
      setLoadingMeta(true);
      const data = await fetchPublicShareMeta(token);
      setMeta(data);
      setPayload(null);
      setError('');
    } catch (e: unknown) {
      setError(resolveErrorMessage(e));
      setMeta(null);
      setPayload(null);
    } finally {
      setLoadingMeta(false);
    }
  }, [token]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    if (!recipientPrivateKey) return;
    setRecipientPrivateKeyInput(recipientPrivateKey);
    if (typeof window !== 'undefined') {
      window.history.replaceState(
        window.history.state,
        document.title,
        `${location.pathname}${location.search}`,
      );
    }
  }, [location.pathname, location.search, recipientPrivateKey]);

  useEffect(() => {
    setRevealedSecretFields({});
    setCopiedField('');
  }, [payload]);

  const handleOpen = async () => {
    if (!token) {
      setError('Invalid share link.');
      return;
    }
    if (!effectiveRecipientPrivateKey) {
      setPayload(null);
      setError('Recipient private key missing. Paste the private key from the sender before opening.');
      return;
    }
    if (!isLikelyRecipientPrivateKey(effectiveRecipientPrivateKey)) {
      setPayload(null);
      setError('Recipient private key format is invalid. Paste the Base64url key from the sender.');
      return;
    }
    if (meta?.requiresAccessCode && !accessCode.trim()) {
      setPayload(null);
      setError('Access password is required for this share.');
      return;
    }

    try {
      setOpening(true);
      const opened = await openPublicShare(token, accessCode.trim() || undefined);
      if (
        !opened.share.sealedShareKey
        || !opened.share.sealedShareKeyNonce
        || !opened.share.recipientPublicKey
        || !opened.share.senderEphemeralPublicKey
      ) {
        throw new Error('Share recipient envelope is missing.');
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

  const copyField = async (field: NormalizedField, fieldKey: string) => {
    const ok = await copyTextToClipboardSecure(field.value);
    if (!ok) {
      toast.error('Unable to copy field.');
      return;
    }
    setCopiedField(fieldKey);
    window.setTimeout(() => setCopiedField((value) => (value === fieldKey ? '' : value)), 1800);
    toast.success(`${field.label} copied.`);
  };

  return (
    <main className="zk-public-share" data-state={payload ? 'open' : 'locked'}>
      <div className="zk-public-share-bg" aria-hidden="true" />
      <header className="zk-public-share-nav">
        <Link to="/" className="zk-public-brand" aria-label="ZeroKey home">
          <span className="zk-public-brand-mark">Z</span>
          <span>ZeroKey</span>
        </Link>
        <Link to="/login" className="zk-public-app-link">
          Open app <ArrowRight size={15} />
        </Link>
      </header>

      <section className="zk-public-share-shell" aria-labelledby="share-title">
        <div className="zk-public-share-hero">
          <p className="zk-public-eyebrow">RECIPIENT VIEW</p>
          <h1 id="share-title">A shared secret is waiting.</h1>
          <p>
            Open this link with the recipient private key. The encrypted payload is only decrypted in this browser.
          </p>

          <div className="zk-public-flow" aria-label="Share open status">
            <span data-active="true"><ShieldCheck size={16} /> Encrypted payload</span>
            <span data-active={Boolean(effectiveRecipientPrivateKey)}><KeyRound size={16} /> Recipient key</span>
            <span data-active={Boolean(payload)}><Check size={16} /> Opened locally</span>
          </div>
        </div>

        <aside className="zk-public-share-card" aria-label="Share status">
          <div className="zk-public-card-icon" data-tone={typeMeta.tone}>
            <TypeIcon size={28} />
          </div>
          <p className="zk-public-eyebrow">SHARE DETAILS</p>
          <h2>{meta?.itemLabel || normalizedPayload?.title || 'Shared item'}</h2>
          <div className="zk-public-stat-grid">
            <article>
              <span>Type</span>
              <strong>{typeMeta.label}</strong>
            </article>
            <article>
              <span>Views</span>
              <strong>{visibleViews}</strong>
            </article>
            <article>
              <span>Expires</span>
              <strong>{meta ? formatDateTime(meta.expiresAt) : 'Waiting'}</strong>
            </article>
            <article>
              <span>Status</span>
              <strong>{loadingMeta ? 'Loading' : meta?.status || 'Unavailable'}</strong>
            </article>
          </div>
        </aside>
      </section>

      <section className="zk-public-open-grid">
        <div className="zk-public-open-panel">
          <div className="zk-public-panel-head">
            <div>
              <p className="zk-public-eyebrow">OPEN SAFELY</p>
              <h2>{payload ? 'Secret opened on this device.' : 'Unlock this shared copy.'}</h2>
            </div>
            <Button
              onClick={() => void loadMeta()}
              size="sm"
              variant="outline"
              className="zk-public-refresh"
              disabled={loadingMeta}
            >
              {loadingMeta ? <ZeroKeyMark className="w-4 h-4" /> : <RefreshCw className="w-4 h-4" />}
              Refresh
            </Button>
          </div>

          {error && (
            <div className="zk-public-alert" role="alert">
              <AlertTriangle size={17} />
              <span>{error}</span>
            </div>
          )}

          {!payload && (
            <div className="zk-public-form">
              <label>
                <span>Recipient private key</span>
                <Input
                  value={recipientPrivateKeyInput}
                  onChange={(event) => setRecipientPrivateKeyInput(event.target.value.trim())}
                  placeholder="Paste recipient private key"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                />
              </label>

              {meta?.requiresAccessCode && (
                <label>
                  <span>Access password</span>
                  <Input
                    type="password"
                    value={accessCode}
                    onChange={(event) => setAccessCode(event.target.value)}
                    placeholder="Enter the shared password"
                    autoComplete="off"
                  />
                </label>
              )}

              <Button
                onClick={() => void handleOpen()}
                disabled={opening || loadingMeta || !meta}
                className="zk-public-open-button"
              >
                {opening ? <ZeroKeyMark className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                {opening ? 'Opening...' : 'Open shared secret'}
              </Button>
            </div>
          )}

          {normalizedPayload && (
            <div className="zk-public-secret">
              <div className="zk-public-secret-title">
                <div>
                  <p className="zk-public-eyebrow">DECRYPTED COPY</p>
                  <h2>{normalizedPayload.title}</h2>
                  {normalizedPayload.subtitle && <p>{normalizedPayload.subtitle}</p>}
                </div>
                <span data-tone={typeMeta.tone}>{typeMeta.label}</span>
              </div>

              {normalizedPayload.senderFingerprintPhrase && (
                <div className="zk-public-fingerprint">
                  <KeyRound size={17} />
                  <div>
                    <strong>Sender verification phrase</strong>
                    <code>{normalizedPayload.senderFingerprintPhrase}</code>
                  </div>
                </div>
              )}

              <div className="zk-public-fields">
                {normalizedPayload.fields.map((field, index) => {
                  const fieldKey = `${field.label}-${index}`;
                  const isSecretVisible = field.secret ? Boolean(revealedSecretFields[fieldKey]) : true;
                  const masked = field.secret && !isSecretVisible;
                  const safeUrl = field.type === 'url' && !masked ? getSafeHttpUrl(field.value) : '';
                  return (
                    <article className="zk-public-field" key={fieldKey} data-secret={field.secret}>
                      <div className="zk-public-field-label">
                        <span>{field.label}</span>
                        <div>
                          {field.secret && (
                            <button
                              type="button"
                              onClick={() => {
                                setRevealedSecretFields((prev) => ({
                                  ...prev,
                                  [fieldKey]: !prev[fieldKey],
                                }));
                              }}
                              aria-label={isSecretVisible ? `Hide ${field.label}` : `Show ${field.label}`}
                            >
                              {isSecretVisible ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void copyField(field, fieldKey)}
                            data-copied={copiedField === fieldKey}
                            aria-label={`Copy ${field.label}`}
                            className="zk-shared-field-copy"
                          >
                            {copiedField === fieldKey ? <Check size={16} /> : <Copy size={16} />}
                          </button>
                        </div>
                      </div>
                      {safeUrl ? (
                        <a className="zk-public-field-value" href={safeUrl} target="_blank" rel="noreferrer">
                          {field.value}
                          <ExternalLink size={14} />
                        </a>
                      ) : (
                        <p className={`zk-public-field-value ${field.multiline ? 'zk-public-field-multiline' : ''}`}>
                          {masked ? '************' : field.value}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <aside className="zk-public-trust-panel">
          <p className="zk-public-eyebrow">WHAT THIS MEANS</p>
          <h2>A shared copy, not vault access.</h2>
          <ul>
            <li><Lock size={16} /> The sender's vault is not opened by this link.</li>
            <li><Clock3 size={16} /> Expiry and view limits still apply on the server.</li>
            <li><KeyRound size={16} /> Keep the private key separate from the link.</li>
          </ul>
        </aside>
      </section>
    </main>
  );
}
