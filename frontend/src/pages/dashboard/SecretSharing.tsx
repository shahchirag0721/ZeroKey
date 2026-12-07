import SharingWorkspace, { SharePasswordStrength } from '@/components/workspace/SharingWorkspace';
import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import type { LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { Clock, Copy, CreditCard, Eye, EyeOff, FileText, Globe, Key, KeyRound, Lock, Terminal, User, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import StepUpModal from '@/components/security/StepUpModal';
import { copyTextToClipboardSecure } from '@/lib/clipboardSecurity';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { getAuthToken } from '@/lib/authToken';
import { apiUrl } from '@/lib/apiBase';
import { buildVaultFieldAad, PERSONAL_VAULT_BINDING_ID } from '@/lib/vaultCrypto';
import {
  createShareLink,
  fetchOwnedShareLinks,
  revokeShareLink,
  type ShareLinkRecord,
} from '@/lib/shareApi';
import {
  encryptSharePayloadForRecipient,
  generateRecipientShareKeyPair,
} from '@/lib/shareCrypto';
import {
  requestStepUpChallenge,
  verifyStepUpChallenge,
  type StepUpChallenge,
} from '@/lib/stepUpApi';
import {
  credentialToAssertionPayload,
  requestPasskeyAssertionOptions,
  toNavigatorAssertionOptions,
  verifyPasskeyAssertion,
} from '@/lib/passkeysApi';
import { onUserProfileUpdated, readStoredUserProfile } from '@/lib/userProfile';

type VaultShareItem = {
  id: string;
  title: string;
  subtitle: string;
  itemType: string;
  username: string;
  password: string;
  url: string;
  notes: string;
};

type ShareDisplayField = {
  label: string;
  value: string;
  secret?: boolean;
  multiline?: boolean;
  type?: 'text' | 'url';
};

type SharePayload = {
  version: 2;
  itemType: string;
  title: string;
  subtitle: string;
  fields: ShareDisplayField[];
  sharedAt: string;
  senderFingerprintPhrase?: string;
};

type ItemVisualMeta = {
  label: string;
  icon: LucideIcon;
  color: string;
};

const RECIPIENT_PUBLIC_KEY_STORAGE = 'zerokey_share_recipient_public_key';
const CARD_META_PREFIX = '__zerokey_card__:';
const IDENTITY_META_PREFIX = '__zerokey_identity__:';
const NOTE_META_PREFIX = '__zerokey_note__:';
const SSH_META_PREFIX = '__zerokey_ssh__:';

const ITEM_TYPE_META: Record<string, ItemVisualMeta> = {
  login: { label: 'Login', icon: Globe, color: 'text-blue-700' },
  card: { label: 'Card', icon: CreditCard, color: 'text-pink-700' },
  identity: { label: 'Identity', icon: User, color: 'text-purple-700' },
  note: { label: 'Secure Note', icon: FileText, color: 'text-amber-700' },
  sshkey: { label: 'SSH Key', icon: Key, color: 'text-emerald-700' },
  apikey: { label: 'API Key', icon: Terminal, color: 'text-cyan-700' },
};
const SHARE_ITEM_TYPES = ['login', 'card', 'identity', 'note', 'sshkey', 'apikey'] as const;

function normalizeItemType(value: string): string {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized) return 'login';
  if (normalized in ITEM_TYPE_META) return normalized;
  return 'login';
}

function normalizeItemEncVersion(value: unknown): number {
  return Number.isInteger(value) && Number(value) > 0 ? Number(value) : 1;
}

function buildItemFieldAad(item: Record<string, unknown>, fieldName: string): string | null {
  const itemId = String(item.id || '').trim();
  if (!itemId) return null;
  const itemEncVersion = normalizeItemEncVersion(item.itemEncVersion);
  if (itemEncVersion < 2) return null;
  return buildVaultFieldAad({
    vaultId: PERSONAL_VAULT_BINDING_ID,
    itemId,
    itemType: String(item.itemType || 'login') || 'login',
    fieldName,
    encryptionVersion: itemEncVersion,
  });
}

function isStructuredMetaUrl(rawValue: string): boolean {
  return rawValue.startsWith(CARD_META_PREFIX)
    || rawValue.startsWith(IDENTITY_META_PREFIX)
    || rawValue.startsWith(NOTE_META_PREFIX)
    || rawValue.startsWith(SSH_META_PREFIX);
}

type ShareItemAvatarProps = {
  itemType: string;
  wrapperClassName?: string;
  iconClassName?: string;
};

function ShareItemAvatar({
  itemType,
  wrapperClassName = 'w-10 h-10 rounded-full',
  iconClassName = 'w-5 h-5',
}: ShareItemAvatarProps) {
  const normalizedItemType = normalizeItemType(itemType);
  const itemMeta = ITEM_TYPE_META[normalizedItemType] || ITEM_TYPE_META.login;
  return (
    <div className={`${wrapperClassName} flex items-center justify-center bg-card overflow-hidden shrink-0`} aria-hidden="true">
      <itemMeta.icon className={`${iconClassName} ${itemMeta.color}`} />
    </div>
  );
}

function readMetaObject(rawValue: string, prefix: string): Record<string, unknown> | null {
  if (!rawValue || !rawValue.startsWith(prefix)) return null;
  try {
    const parsed = JSON.parse(rawValue.slice(prefix.length));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function toNonEmptyString(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function addField(
  fields: ShareDisplayField[],
  label: string,
  value: unknown,
  options: Omit<ShareDisplayField, 'label' | 'value'> = {},
) {
  const safe = toNonEmptyString(value);
  if (!safe) return;
  fields.push({
    label,
    value: safe,
    ...options,
  });
}

function buildShareFields(item: VaultShareItem): ShareDisplayField[] {
  const itemType = normalizeItemType(item.itemType);
  const fields: ShareDisplayField[] = [];

  if (itemType === 'card') {
    const meta = readMetaObject(item.url, CARD_META_PREFIX);
    addField(fields, 'Title', item.title);
    addField(fields, 'Cardholder Name', item.username);
    addField(fields, 'Card Number', item.password, { secret: true });
    addField(fields, 'Card Brand', meta?.brand);
    addField(fields, 'Expiry Month', meta?.expMonth);
    addField(fields, 'Expiry Year', meta?.expYear);
    addField(fields, 'CVV', meta?.cvv, { secret: true });
    addField(fields, 'Notes', item.notes, { multiline: true });
    return fields;
  }

  if (itemType === 'identity') {
    const meta = readMetaObject(item.url, IDENTITY_META_PREFIX);
    const fullName = [
      toNonEmptyString(meta?.title),
      toNonEmptyString(meta?.firstName),
      toNonEmptyString(meta?.middleName),
      toNonEmptyString(meta?.lastName),
    ].join(' ').replace(/\s+/g, ' ').trim();

    addField(fields, 'Title', item.title);
    addField(fields, 'Full Name', fullName || item.username);
    addField(fields, 'Username', meta?.username);
    addField(fields, 'Company', meta?.company);
    addField(fields, 'Email', meta?.email);
    addField(fields, 'Phone', meta?.phone);
    addField(fields, 'SSN', meta?.ssn || item.password, { secret: true });
    addField(fields, 'Passport Number', meta?.passportNumber, { secret: true });
    addField(fields, 'License Number', meta?.licenseNumber, { secret: true });
    addField(fields, 'Address Line 1', meta?.address1);
    addField(fields, 'Address Line 2', meta?.address2);
    addField(fields, 'Address Line 3', meta?.address3);
    addField(fields, 'City', meta?.city);
    addField(fields, 'State', meta?.state);
    addField(fields, 'Postal Code', meta?.postalCode);
    addField(fields, 'Country', meta?.country);
    addField(fields, 'Notes', item.notes, { multiline: true });
    return fields;
  }

  if (itemType === 'note') {
    addField(fields, 'Title', item.title);
    addField(fields, 'Secure Note', item.notes, { multiline: true });
    return fields;
  }

  if (itemType === 'sshkey') {
    const meta = readMetaObject(item.url, SSH_META_PREFIX);
    addField(fields, 'Title', item.title);
    addField(fields, 'Public Key', item.username, { multiline: true });
    addField(fields, 'Private Key', item.password, { secret: true, multiline: true });
    addField(fields, 'Fingerprint', meta?.fingerprint);
    addField(fields, 'Notes', item.notes, { multiline: true });
    return fields;
  }

  // Default login/api-key style
  addField(fields, 'Title', item.title);
  addField(fields, 'Username', item.username);
  addField(fields, 'Password', item.password, { secret: true });
  if (item.url && !isStructuredMetaUrl(item.url)) {
    addField(fields, 'URL', item.url, { type: 'url' });
  }
  addField(fields, 'Notes', item.notes, { multiline: true });
  return fields;
}

function readStoredRecipientPublicKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem(RECIPIENT_PUBLIC_KEY_STORAGE);
    return typeof raw === 'string' ? raw.trim() : '';
  } catch {
    return '';
  }
}

function writeStoredRecipientPublicKey(value: string) {
  if (typeof window === 'undefined') return;
  try {
    const safe = value.trim();
    if (!safe) {
      window.localStorage.removeItem(RECIPIENT_PUBLIC_KEY_STORAGE);
      return;
    }
    window.localStorage.setItem(RECIPIENT_PUBLIC_KEY_STORAGE, safe);
  } catch {
    // Ignore browser storage restrictions.
  }
}

function formatDateTime(value: string | null): string {
  if (!value) return 'N/A';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'N/A';
  return date.toLocaleString();
}

function buildShareUrl(token: string, recipientPrivateKey?: string): string {
  const base = `${window.location.origin}/share/${token}`;
  const safePrivateKey = typeof recipientPrivateKey === 'string' ? recipientPrivateKey.trim() : '';
  if (!safePrivateKey) return base;
  return `${base}#rk=${safePrivateKey}`;
}

function toSafeString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export default function SecretSharing() {
  const { isUnlocked, decryptItemSecret } = useVaultKey();
  const [vaultItems, setVaultItems] = useState<VaultShareItem[]>([]);
  const [shareLinks, setShareLinks] = useState<ShareLinkRecord[]>([]);
  const [selectedItem, setSelectedItem] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [pickerCategory, setPickerCategory] = useState<string>('login');
  const [expiration, setExpiration] = useState(24);
  const [maxViews, setMaxViews] = useState(5);
  const [requirePassword, setRequirePassword] = useState(false);
  const [accessPassword, setAccessPassword] = useState('');
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loadingVault, setLoadingVault] = useState(false);
  const [loadingLinks, setLoadingLinks] = useState(true);
  const [linksLoaded, setLinksLoaded] = useState(false);
  const [linksError, setLinksError] = useState('');
  const [senderFingerprintPhrase, setSenderFingerprintPhrase] = useState(() => readStoredUserProfile().fingerprintPhrase);
  const [includeFingerprintPhrase, setIncludeFingerprintPhrase] = useState(true);
  const [recipientPublicKey, setRecipientPublicKey] = useState(() => readStoredRecipientPublicKey());
  const [generatedRecipientPrivateKey, setGeneratedRecipientPrivateKey] = useState('');
  const [stepUpChallenge, setStepUpChallenge] = useState<StepUpChallenge | null>(null);
  const [stepUpCode, setStepUpCode] = useState('');
  const [stepUpRecoveryCode, setStepUpRecoveryCode] = useState('');
  const [useStepUpRecovery, setUseStepUpRecovery] = useState(false);
  const [stepUpBusy, setStepUpBusy] = useState(false);
  const [pendingCreateAfterStepUp, setPendingCreateAfterStepUp] = useState(false);
  const hasFingerprintPhrase = Boolean(senderFingerprintPhrase.trim());
  const attachFingerprintPhrase = hasFingerprintPhrase && includeFingerprintPhrase;
  const shareRefreshInFlight = useRef(false);

  const selectedVaultItem = useMemo(
    () => vaultItems.find((item) => item.id === selectedItem) || null,
    [vaultItems, selectedItem],
  );
  const selectedShareFields = useMemo(
    () => (selectedVaultItem ? buildShareFields(selectedVaultItem) : []),
    [selectedVaultItem],
  );
  const itemCountByType = useMemo(() => {
    const counts: Record<string, number> = {};
    vaultItems.forEach((item) => {
      const itemType = normalizeItemType(item.itemType);
      counts[itemType] = (counts[itemType] || 0) + 1;
    });
    return counts;
  }, [vaultItems]);
  const pickerItems = useMemo(
    () => vaultItems.filter((item) => normalizeItemType(item.itemType) === pickerCategory),
    [pickerCategory, vaultItems],
  );
  const canGenerateShareLink = Boolean(selectedVaultItem)
    && isUnlocked
    && (!requirePassword || accessPassword.trim().length >= 4)
    && Boolean(recipientPublicKey.trim());

  const loadShareLinks = useCallback(async (silent = false) => {
    if (silent && shareRefreshInFlight.current) return;
    shareRefreshInFlight.current = true;
    try {
      if (!silent) setLoadingLinks(true);
      const links = await fetchOwnedShareLinks();
      setShareLinks(links);
      setLinksLoaded(true);
      setLinksError('');
    } catch (error: unknown) {
      setLinksError('Unable to refresh link history.');
      if (!silent) {
        const message = axios.isAxiosError(error)
          ? toSafeString(error.response?.data?.error) || error.message
          : 'Unable to load share links.';
        toast.error(message || 'Unable to load share links.');
      }
    } finally {
      shareRefreshInFlight.current = false;
      if (!silent) setLoadingLinks(false);
    }
  }, []);

  const loadVaultItems = useCallback(async () => {
    if (!isUnlocked) {
      setVaultItems([]);
      return;
    }

    const token = getAuthToken();
    if (!token) {
      setVaultItems([]);
      return;
    }

    try {
      setLoadingVault(true);
      const res = await axios.get(apiUrl('/api/vault'), {
        timeout: 20000,
      });

      const rows = Array.isArray(res.data) ? res.data : [];
      const mapped = await Promise.all(
        rows.map(async (item) => {
          try {
            const aadFor = (fieldName: string) => buildItemFieldAad(item as Record<string, unknown>, fieldName);
            const [title, username, password, url, notes] = await Promise.all([
              decryptItemSecret(item, item.siteEncrypted, item.siteNonce, aadFor('siteEncrypted')),
              decryptItemSecret(item, item.usernameEncrypted, item.usernameNonce, aadFor('usernameEncrypted')),
              decryptItemSecret(item, item.passwordEncrypted, item.passwordNonce, aadFor('passwordEncrypted')),
              item.urlEncrypted && item.urlNonce
                ? decryptItemSecret(item, item.urlEncrypted, item.urlNonce, aadFor('urlEncrypted'))
                : Promise.resolve(''),
              item.notesEncrypted && item.notesNonce
                ? decryptItemSecret(item, item.notesEncrypted, item.notesNonce, aadFor('notesEncrypted'))
                : Promise.resolve(''),
            ]);

            const itemType = normalizeItemType(item.itemType || 'login');
            const fallbackTitle = `${ITEM_TYPE_META[itemType]?.label || 'Item'} #${String(item.id).slice(0, 6)}`;
            return {
              id: String(item.id),
              title: (title || '').trim() || fallbackTitle,
              subtitle: (username || '').trim() || 'No username',
              itemType,
              username: username || '',
              password: password || '',
              url: url || '',
              notes: notes || '',
            } as VaultShareItem;
          } catch {
            return null;
          }
        }),
      );

      setVaultItems(mapped.filter((entry): entry is VaultShareItem => Boolean(entry)));
    } catch {
      toast.error('Unable to load vault items for sharing.');
      setVaultItems([]);
    } finally {
      setLoadingVault(false);
    }
  }, [decryptItemSecret, isUnlocked]);

  useEffect(() => {
    void loadShareLinks(false);
    const refreshVisible = () => {
      if (document.visibilityState === 'visible') void loadShareLinks(true);
    };
    const intervalId = window.setInterval(refreshVisible, 60000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [loadShareLinks]);

  useEffect(() => {
    void loadVaultItems();
  }, [loadVaultItems]);

  useEffect(() => onUserProfileUpdated(() => {
    setSenderFingerprintPhrase(readStoredUserProfile().fingerprintPhrase);
  }), []);

  useEffect(() => {
    writeStoredRecipientPublicKey(recipientPublicKey);
  }, [recipientPublicKey]);

  const resolveShareUrl = (link: ShareLinkRecord): string => {
    return buildShareUrl(link.token);
  };

  const openCategoryPicker = (itemType: string) => {
    setPickerCategory(itemType);
    setIsPickerOpen(true);
    if (selectedCategory !== itemType) {
      setSelectedCategory(itemType);
      setSelectedItem(null);
    }
  };

  const handleSelectFromPicker = (item: VaultShareItem) => {
    setSelectedCategory(normalizeItemType(item.itemType));
    setSelectedItem(item.id);
    setIsPickerOpen(false);
    toast.success(`${item.title} selected for sharing.`);
  };

  const resetStepUpState = () => {
    setStepUpChallenge(null);
    setStepUpCode('');
    setStepUpRecoveryCode('');
    setUseStepUpRecovery(false);
    setStepUpBusy(false);
    setPendingCreateAfterStepUp(false);
  };

  const launchStepUpFlow = async (action: string) => {
    try {
      const challenge = await requestStepUpChallenge(action);
      setStepUpChallenge(challenge);
      setStepUpCode('');
      setStepUpRecoveryCode('');
      setUseStepUpRecovery(false);
      setPendingCreateAfterStepUp(true);
    } catch (error: unknown) {
      const message = axios.isAxiosError(error)
        ? toSafeString(error.response?.data?.error) || error.message
        : 'Unable to start step-up challenge.';
      toast.error(message || 'Unable to start step-up challenge.');
    }
  };

  const maybeHandleStepUpError = async (error: unknown) => {
    if (!axios.isAxiosError(error)) return false;
    if (error.response?.status !== 403) return false;
    if (!error.response?.data?.stepUpRequired) return false;
    const action = toSafeString(error.response?.data?.action).trim();
    if (!action) return false;
    await launchStepUpFlow(action);
    return true;
  };

  const handleVerifyStepUpCode = async (credentials?: import('@/lib/stepUpApi').StepUpPasswordCredentials) => {
    if (!stepUpChallenge) return;
    const code = stepUpCode.trim();
    const recoveryCode = stepUpRecoveryCode.trim().toUpperCase();
    if (!credentials && !code && !recoveryCode) {
      toast.error('Enter TOTP code or recovery code.');
      return;
    }

    try {
      setStepUpBusy(true);
      await verifyStepUpChallenge({
        challengeId: stepUpChallenge.challengeId,
        password: credentials ? { challenge: stepUpChallenge, credentials } : undefined,
        code: code || undefined,
        recoveryCode: recoveryCode || undefined,
      });
      toast.success('Step-up verified.');
      const shouldRetryCreate = pendingCreateAfterStepUp;
      resetStepUpState();
      if (shouldRetryCreate) {
        await generateSecureLink();
      }
    } catch (error: unknown) {
      const message = axios.isAxiosError(error)
        ? toSafeString(error.response?.data?.error) || error.message
        : 'Step-up verification failed.';
      toast.error(message || 'Step-up verification failed.');
      setStepUpBusy(false);
    }
  };

  const handleVerifyStepUpPasskey = async () => {
    if (!stepUpChallenge) return;
    try {
      setStepUpBusy(true);
      const optionsPayload = await requestPasskeyAssertionOptions();
      const assertion = await navigator.credentials.get({
        publicKey: toNavigatorAssertionOptions(optionsPayload.publicKey),
      });
      if (!assertion) {
        throw new Error('Passkey assertion cancelled.');
      }
      const payload = credentialToAssertionPayload(
        assertion as PublicKeyCredential,
        optionsPayload.challengeId,
      );
      await verifyPasskeyAssertion(payload);
      toast.success('Passkey step-up verified.');
      const shouldRetryCreate = pendingCreateAfterStepUp;
      resetStepUpState();
      if (shouldRetryCreate) {
        await generateSecureLink();
      }
    } catch (error: unknown) {
      const message = axios.isAxiosError(error)
        ? toSafeString(error.response?.data?.error) || error.message
        : 'Passkey step-up failed.';
      toast.error(message || 'Passkey step-up failed.');
      setStepUpBusy(false);
    }
  };

  const generateSecureLink = async () => {
    if (!isUnlocked) {
      toast.error('Unlock vault first to create a share link.');
      return;
    }
    if (!selectedVaultItem) {
      toast.error('Please select an item to share.');
      return;
    }
    if (requirePassword && accessPassword.trim().length < 4) {
      toast.error('Access password should be at least 4 characters.');
      return;
    }
    setIsGenerating(true);
    try {
      const payload: SharePayload = {
        version: 2,
        itemType: selectedVaultItem.itemType,
        title: selectedVaultItem.title,
        subtitle: selectedVaultItem.subtitle,
        fields: selectedShareFields,
        sharedAt: new Date().toISOString(),
        senderFingerprintPhrase: attachFingerprintPhrase ? senderFingerprintPhrase.trim() : '',
      };

      const shareRequestBase = {
        vaultItemId: selectedVaultItem.id,
        itemType: selectedVaultItem.itemType,
        itemLabel: selectedVaultItem.title,
        expiresInHours: expiration,
        maxViews,
        accessCode: requirePassword ? accessPassword.trim() : undefined,
      };

      const recipientKey = recipientPublicKey.trim();
      if (!recipientKey) {
        toast.error('Recipient public key required for recipient-key mode.');
        return;
      }

      const encrypted = await encryptSharePayloadForRecipient(payload, recipientKey);
      const created = await createShareLink({
        ...shareRequestBase,
        shareCryptoVersion: encrypted.shareCryptoVersion,
        encryptedPayload: encrypted.encryptedPayload,
        payloadNonce: encrypted.payloadNonce,
        sealedShareKey: encrypted.sealedShareKey,
        sealedShareKeyNonce: encrypted.sealedShareKeyNonce,
        recipientPublicKey: encrypted.recipientPublicKey,
        senderEphemeralPublicKey: encrypted.senderEphemeralPublicKey,
      });

      const fullLink = buildShareUrl(created.token);
      setGeneratedLink(fullLink);
      setShareLinks((prev) => [created, ...prev]);
      toast.success('Secure share link generated.');
    } catch (error: unknown) {
      if (!(await maybeHandleStepUpError(error))) {
        const message = axios.isAxiosError(error)
          ? toSafeString(error.response?.data?.error) || error.message
          : 'Unable to generate share link.';
        toast.error(message || 'Unable to generate share link.');
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const generateTemporaryRecipientKeys = async () => {
    try {
      const pair = await generateRecipientShareKeyPair();
      setRecipientPublicKey(pair.publicKey);
      setGeneratedRecipientPrivateKey(pair.privateKey);
      toast.success('Recipient key pair generated. Public key input auto-filled.');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unable to generate recipient key pair.';
      toast.error(message || 'Unable to generate recipient key pair.');
    }
  };

  const copyLink = async (value: string) => {
    const copied = await copyTextToClipboardSecure(value);
    if (!copied) {
      toast.error('Unable to copy link.');
      return;
    }
    toast.success('Link copied to clipboard.');
  };

  const copyExistingLink = async (link: ShareLinkRecord) => {
    const url = resolveShareUrl(link);
    const copied = await copyTextToClipboardSecure(url);
    if (!copied) {
      toast.error('Unable to copy link.');
      return;
    }
    toast.success('Link copied to clipboard.');
  };

  const revokeExistingLink = async (link: ShareLinkRecord) => {
    try {
      const revoked = await revokeShareLink(link.id);
      setShareLinks((prev) => prev.map((entry) => (entry.id === link.id ? revoked : entry)));
      toast.success('Share link revoked.');
    } catch (error: unknown) {
      const message = axios.isAxiosError(error)
        ? toSafeString(error.response?.data?.error) || error.message
        : 'Unable to revoke share link.';
      toast.error(message || 'Unable to revoke share link.');
    }
  };

  return (
    <div>
      <SharingWorkspace links={shareLinks} loading={loadingLinks} loaded={linksLoaded} error={linksError}
        unlocked={isUnlocked} onRefresh={() => void loadShareLinks(false)} onCopy={(link) => void copyExistingLink(link)} onRevoke={revokeExistingLink}
        composer={<>
          <div className="space-y-4 relative z-10 mt-6">
            <div className="flex items-center justify-between ml-1">
              <label className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest">Select Type</label>
              <span className="text-[9px] font-bold text-cyan-500/40 uppercase bg-cyan-500/5 px-2 py-0.5 rounded border border-cyan-500/10">
                {loadingVault ? 'Loading...' : `${vaultItems.length} items`}
              </span>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              {SHARE_ITEM_TYPES.map((itemType) => {
                const itemMeta = ITEM_TYPE_META[itemType] || ITEM_TYPE_META.login;
                const count = itemCountByType[itemType] || 0;
                const active = selectedCategory === itemType;
                const selectedFromType = Boolean(
                  selectedVaultItem && normalizeItemType(selectedVaultItem.itemType) === itemType,
                );
                return (
                  <button
                    key={itemType}
                    onClick={() => openCategoryPicker(itemType)}
                    type="button"
                    className={`w-full flex items-center justify-between p-4 rounded-xl transition-all duration-300 border ${active
                      ? 'bg-cyan-500/[0.06] border-cyan-500/25'
                      : 'bg-muted border-border hover:bg-muted'
                      }`}
                  >
                    <div className="flex items-center gap-3 text-left">
                      <itemMeta.icon className={`w-5 h-5 ${itemMeta.color}`} />
                      <div>
                        <p className="text-[13px] font-semibold text-foreground">{itemMeta.label}</p>
                        <p className="text-[11px] text-muted-foreground">{count} item(s)</p>
                      </div>
                    </div>
                    <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-full border ${selectedFromType
                      ? 'text-cyan-700 border-cyan-500/30 bg-cyan-500/10'
                      : 'text-muted-foreground border-border bg-muted'
                      }`}>
                      {selectedFromType ? 'Selected' : 'Pick'}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-border bg-black/20 p-3">
              {selectedVaultItem ? (
                <div className="flex items-center gap-3 text-[12px] text-muted-foreground">
                  <ShareItemAvatar
                    itemType={selectedVaultItem.itemType}
                    wrapperClassName="w-8 h-8 rounded-full"
                    iconClassName="w-4 h-4"
                  />
                  <span className="text-muted-foreground uppercase tracking-wider text-[10px] mr-2">Selected:</span>
                  <span className="font-semibold">{selectedVaultItem.title}</span>
                  <span className="text-muted-foreground"> | {ITEM_TYPE_META[normalizeItemType(selectedVaultItem.itemType)]?.label || 'Item'}</span>
                </div>
              ) : (
                <div className="text-[12px] text-muted-foreground">Choose a category, then select the item to share.</div>
              )}
            </div>

            {selectedVaultItem && (
              <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/[0.05] p-3">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-cyan-700">Included in this copy</p>
                  <span className="text-[10px] text-cyan-700">{selectedShareFields.length} fields</span>
                </div>
                <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                  {selectedShareFields.map((field) => (
                    <div key={`${field.label}-${field.value.slice(0, 8)}`} className="text-[11px] text-muted-foreground flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">{field.label}</span>
                      <span className="truncate max-w-[55%] text-right">
                        {field.secret ? '******' : field.value}
                      </span>
                    </div>
                  ))}
                </div>
                </div>
              )}
            </div>

          <div className="space-y-6 pt-4 border-t border-border relative z-10">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-cyan-700" />
                  <span className="text-[12px] font-bold text-foreground uppercase tracking-widest">Expires after {expiration} hours</span>
                </div>
              </div>
              <Slider
                aria-label="Share expiry in hours"
                value={[expiration]}
                onValueChange={(value) => setExpiration(value[0])}
                min={1}
                max={168}
                step={1}
                className="py-2"
              />
            </div>

            <div className="grid grid-cols-1 gap-4">
              <div className="flex items-center justify-between p-4 rounded-xl bg-muted border border-border">
                <div>
                  <p className="text-[13px] font-bold text-foreground">View limit</p>
                  <p className="text-[11px] text-muted-foreground font-medium">Auto disable after {maxViews} view(s)</p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    aria-label="Decrease view limit"
                    onClick={() => setMaxViews((prev) => Math.max(1, prev - 1))}
                    className="w-6 h-6 rounded bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground"
                    type="button"
                  >
                    -
                  </button>
                  <span className="text-[11px] font-bold text-cyan-700 w-4 text-center">{maxViews}</span>
                  <button
                    aria-label="Increase view limit"
                    onClick={() => setMaxViews((prev) => Math.min(50, prev + 1))}
                    className="w-6 h-6 rounded bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground"
                    type="button"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between p-4 rounded-xl bg-muted border border-border">
                <div className="max-w-[78%]">
                  <p className="text-[13px] font-bold text-foreground">Attach Fingerprint Phrase</p>
                  <p className="text-[11px] text-muted-foreground font-medium">The recipient can compare the phrase with one you provide through a trusted channel.</p>
                  {senderFingerprintPhrase ? (
                    <p className="text-[10px] text-cyan-700 mt-1 font-mono break-all">{senderFingerprintPhrase}</p>
                  ) : (
                    <p className="text-[10px] text-amber-700 mt-1">Phrase unavailable on this session.</p>
                  )}
                </div>
                <Switch
                  aria-label="Attach sender fingerprint phrase"
                  checked={attachFingerprintPhrase}
                  onCheckedChange={setIncludeFingerprintPhrase}
                  disabled={!hasFingerprintPhrase}
                />
              </div>

              <div className="p-4 rounded-xl bg-muted border border-border space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-bold text-foreground">Recipient key</p>
                    <p className="text-[11px] text-muted-foreground font-medium">The matching private key is needed to open this item.</p>
                  </div>
                </div>
                <div className="space-y-2">
                  <Input
                    aria-label="Recipient public key"
                    value={recipientPublicKey}
                    onChange={(event) => setRecipientPublicKey(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter') return;
                      if (isGenerating || !canGenerateShareLink) return;
                      event.preventDefault();
                      void generateSecureLink();
                    }}
                    placeholder="Recipient public key (base64url)"
                    className="bg-black/20 border-border h-10 text-[12px] focus-visible:ring-cyan-500/20"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Do not include the recipient private key in the URL. Exchange keys through a secure channel.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void generateTemporaryRecipientKeys()}
                    className="h-9 border-cyan-500/30 bg-cyan-500/10 text-cyan-700 hover:bg-cyan-500/20"
                  >
                    <KeyRound className="mr-2 h-4 w-4" />
                    Generate temporary keys
                  </Button>
                  {generatedRecipientPrivateKey ? (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs space-y-2">
                      <p className="text-amber-700">
                        Temporary recipient private key (share with recipient via secure channel only)
                      </p>
                      <code className="block break-all text-amber-700 font-mono max-h-24 overflow-y-auto pr-1">
                        {generatedRecipientPrivateKey}
                      </code>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void copyTextToClipboardSecure(generatedRecipientPrivateKey).then((ok) => {
                          if (ok) {
                            toast.success('Private key copied.');
                          } else {
                            toast.error('Unable to copy private key.');
                          }
                        })}
                        className="h-8 border-amber-500/30 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20"
                      >
                        <Copy className="mr-2 h-3.5 w-3.5" />
                        Copy Private Key
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="flex items-center justify-between p-4 rounded-xl bg-muted border border-border">
                <div>
                  <p className="text-[13px] font-bold text-foreground">Access Password</p>
                  <p className="text-[11px] text-muted-foreground font-medium">Recipient will need this password.</p>
                </div>
                <Switch
                  aria-label="Require an access password"
                  checked={requirePassword}
                  onCheckedChange={setRequirePassword}
                />
              </div>
            </div>

            {requirePassword && (
              <div className="space-y-3">
                <div className="relative">
                  <Input
                    aria-label="Access password"
                    autoComplete="new-password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter access password"
                    value={accessPassword}
                    onChange={(e) => setAccessPassword(e.target.value)}
                    className="bg-black/20 border-border h-11 text-[13px] pr-12 focus-visible:ring-cyan-500/20"
                  />
                  <button
                    aria-label={showPassword ? 'Hide access password' : 'Show access password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    type="button"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <SharePasswordStrength password={accessPassword} />
              </div>
            )}

            <div className="flex gap-3">
              <Button
                onClick={() => void generateSecureLink()}
                disabled={isGenerating || !canGenerateShareLink}
                className="flex-1 h-12 bg-cyan-600 hover:bg-cyan-500 text-[#0d1117] font-bold text-sm rounded-xl transition-all active:scale-95"
              >
                {isGenerating ? (
                  <ZeroKeyMark  className="w-4 h-4 mr-2" />
                ) : (
                  <Lock className="w-4 h-4 mr-2" />
                )}
                {isGenerating ? 'Generating...' : 'Generate Secure Link'}
              </Button>
              {generatedLink && (
                <Button
                  aria-label="Copy generated link"
                  onClick={() => void copyLink(generatedLink)}
                  size="icon"
                  className="h-12 w-12 bg-muted border border-border hover:bg-muted rounded-xl"
                >
                  <Copy className="w-4 h-4 text-cyan-700" />
                </Button>
              )}
            </div>

            {generatedLink && (
              <div className="p-5 rounded-2xl bg-emerald-500/[0.03] border border-emerald-500/10 relative z-10">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[10px] font-bold text-emerald-500/60 uppercase tracking-widest">Secure Link Ready</span>
                  <span className="text-[9px] font-medium text-muted-foreground">Encrypted payload</span>
                </div>
                <div className="bg-black/40 p-3.5 rounded-xl border border-border">
                  <code className="text-[12px] text-emerald-700 font-mono block break-all">{generatedLink}</code>
                </div>
              </div>
            )}
          </div>
        </>}
      />

      <StepUpModal
        challenge={stepUpChallenge}
        busy={stepUpBusy}
        code={stepUpCode}
        recoveryCode={stepUpRecoveryCode}
        useRecovery={useStepUpRecovery}
        onCodeChange={setStepUpCode}
        onRecoveryCodeChange={setStepUpRecoveryCode}
        onToggleRecovery={() => setUseStepUpRecovery((prev) => !prev)}
        onCancel={resetStepUpState}
        onVerifyCode={credentials => void handleVerifyStepUpCode(credentials)}
        onVerifyPasskey={() => void handleVerifyStepUpPasskey()}
        formatDateTime={formatDateTime}
      />

      {isPickerOpen && (
        <div
          className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-sm p-4"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setIsPickerOpen(false);
            }
          }}
        >
          <div className="max-w-2xl mx-auto mt-12 rounded-2xl border border-border bg-card shadow-2xl">
            <div className="flex items-center justify-between p-4 border-b border-border">
              <div>
                <h3 className="text-foreground font-semibold text-base">
                  Select {ITEM_TYPE_META[pickerCategory]?.label || 'Item'}
                </h3>
                <p className="text-[12px] text-muted-foreground">
                  {pickerItems.length} item(s) available in this category
                </p>
              </div>
              <button
                onClick={() => setIsPickerOpen(false)}
                type="button"
                className="w-9 h-9 rounded-lg border border-border bg-muted text-muted-foreground hover:bg-muted"
              >
                <X className="w-4 h-4 mx-auto" />
              </button>
            </div>

            <div className="p-4">
              <div className="max-h-[420px] overflow-y-auto pr-1 space-y-2">
                {pickerItems.map((item) => {
                  const itemMeta = ITEM_TYPE_META[normalizeItemType(item.itemType)] || ITEM_TYPE_META.login;
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleSelectFromPicker(item)}
                      type="button"
                      className={`w-full flex items-center justify-between p-4 rounded-xl border transition-all ${selectedItem === item.id
                        ? 'bg-cyan-500/[0.08] border-cyan-500/30'
                        : 'bg-muted border-border hover:bg-muted'
                        }`}
                    >
                      <div className="flex items-center gap-3 text-left min-w-0">
                        <ShareItemAvatar
                          itemType={item.itemType}
                          wrapperClassName="w-10 h-10 rounded-full"
                          iconClassName="w-5 h-5"
                        />
                        <div className="min-w-0">
                          <p className="text-[14px] text-foreground font-semibold truncate">{item.title}</p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {itemMeta.label} | {item.subtitle || 'No username'}
                          </p>
                        </div>
                      </div>
                      <span className="text-[10px] uppercase tracking-wider text-cyan-700 border border-cyan-500/30 bg-cyan-500/10 rounded-full px-2 py-1">
                        Select
                      </span>
                    </button>
                  );
                })}

                {!loadingVault && pickerItems.length === 0 && (
                  <div className="p-6 rounded-xl border border-dashed border-border text-center text-sm text-muted-foreground">
                    No items found in this category.
                  </div>
                )}

                {loadingVault && (
                  <div className="p-6 rounded-xl border border-border text-center text-sm text-muted-foreground">
                    Loading vault items...
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}




