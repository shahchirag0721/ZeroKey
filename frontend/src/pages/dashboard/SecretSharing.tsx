import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import {
  AlertTriangle,
  Clock,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Key,
  KeyRound,
  Link,
  Lock,
  RefreshCw,
  Share2,
  Shield,
  Terminal,
  Trash2,
  User,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import AboutSection from '@/components/AboutSection';
import StepUpModal from '@/components/security/StepUpModal';
import { copyTextToClipboardSecure } from '@/lib/clipboardSecurity';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { getAuthToken } from '@/lib/authToken';
import { apiUrl } from '@/lib/apiBase';
import { buildVaultFieldAad, PERSONAL_VAULT_BINDING_ID } from '@/lib/vaultCrypto';
import { extractDomain } from '@/lib/vaultSecurity';
import {
  createShareLink,
  fetchOwnedShareLinks,
  revokeShareLink,
  type ShareLinkRecord,
  type ShareLinkStatus,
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
  login: { label: 'Login', icon: Globe, color: 'text-blue-400' },
  card: { label: 'Card', icon: CreditCard, color: 'text-pink-400' },
  identity: { label: 'Identity', icon: User, color: 'text-purple-400' },
  note: { label: 'Secure Note', icon: FileText, color: 'text-amber-400' },
  sshkey: { label: 'SSH Key', icon: Key, color: 'text-emerald-400' },
  apikey: { label: 'API Key', icon: Terminal, color: 'text-cyan-400' },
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

function getShareItemFaviconDomain(itemType: string, rawUrl: string): string {
  if (normalizeItemType(itemType) !== 'login') return '';
  const safeUrl = String(rawUrl || '').trim();
  if (!safeUrl || isStructuredMetaUrl(safeUrl)) return '';
  return extractDomain(safeUrl);
}

type ShareItemAvatarProps = {
  itemType: string;
  url: string;
  wrapperClassName?: string;
  iconClassName?: string;
  imageClassName?: string;
};

function ShareItemAvatar({
  itemType,
  url,
  wrapperClassName = 'w-10 h-10 rounded-full',
  iconClassName = 'w-5 h-5',
  imageClassName = 'w-8 h-8 rounded-full object-cover',
}: ShareItemAvatarProps) {
  const normalizedItemType = normalizeItemType(itemType);
  const itemMeta = ITEM_TYPE_META[normalizedItemType] || ITEM_TYPE_META.login;
  const faviconDomain = getShareItemFaviconDomain(normalizedItemType, url);
  const [brokenFaviconDomain, setBrokenFaviconDomain] = useState('');
  const faviconBroken = Boolean(faviconDomain) && brokenFaviconDomain === faviconDomain;

  return (
    <div className={`${wrapperClassName} flex items-center justify-center bg-slate-900/55 overflow-hidden shrink-0`}>
      {normalizedItemType === 'login' && faviconDomain && !faviconBroken ? (
        <img
          key={faviconDomain}
          src={`https://www.google.com/s2/favicons?domain=${faviconDomain}&sz=64`}
          alt=""
          className={imageClassName}
          onError={() => setBrokenFaviconDomain(faviconDomain)}
        />
      ) : (
        <itemMeta.icon className={`${iconClassName} ${itemMeta.color}`} />
      )}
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

function getStatusLabel(status: ShareLinkStatus): string {
  if (status === 'active') return 'ACTIVE';
  if (status === 'expired') return 'EXPIRED';
  if (status === 'revoked') return 'REVOKED';
  return 'LIMIT REACHED';
}

function getStatusClass(status: ShareLinkStatus): string {
  if (status === 'active') return 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10';
  if (status === 'revoked') return 'text-rose-400 border-rose-500/30 bg-rose-500/10';
  if (status === 'expired') return 'text-amber-400 border-amber-500/30 bg-amber-500/10';
  return 'text-orange-400 border-orange-500/30 bg-orange-500/10';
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
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [senderFingerprintPhrase, setSenderFingerprintPhrase] = useState(() => readStoredUserProfile().fingerprintPhrase);
  const [attachFingerprintPhrase, setAttachFingerprintPhrase] = useState(true);
  const [recipientPublicKey, setRecipientPublicKey] = useState(() => readStoredRecipientPublicKey());
  const [generatedRecipientPrivateKey, setGeneratedRecipientPrivateKey] = useState('');
  const [stepUpChallenge, setStepUpChallenge] = useState<StepUpChallenge | null>(null);
  const [stepUpCode, setStepUpCode] = useState('');
  const [stepUpRecoveryCode, setStepUpRecoveryCode] = useState('');
  const [useStepUpRecovery, setUseStepUpRecovery] = useState(false);
  const [stepUpBusy, setStepUpBusy] = useState(false);
  const [pendingCreateAfterStepUp, setPendingCreateAfterStepUp] = useState(false);

  const activeShareCount = useMemo(
    () => shareLinks.filter((entry) => entry.status === 'active').length,
    [shareLinks],
  );

  const totalViews = useMemo(
    () => shareLinks.reduce((sum, entry) => sum + entry.viewCount, 0),
    [shareLinks],
  );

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
    && (!requirePassword || Boolean(accessPassword.trim()))
    && (!attachFingerprintPhrase || Boolean(senderFingerprintPhrase.trim()))
    && Boolean(recipientPublicKey.trim());

  const loadShareLinks = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoadingLinks(true);
      const links = await fetchOwnedShareLinks();
      setShareLinks(links);
    } catch (error: unknown) {
      if (!silent) {
        const message = axios.isAxiosError(error)
          ? toSafeString(error.response?.data?.error) || error.message
          : 'Unable to load share links.';
        toast.error(message || 'Unable to load share links.');
      }
    } finally {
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
    const intervalId = window.setInterval(() => {
      void loadShareLinks(true);
    }, 15000);
    return () => {
      window.clearInterval(intervalId);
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

  const handleVerifyStepUpCode = async () => {
    if (!stepUpChallenge) return;
    const code = stepUpCode.trim();
    const recoveryCode = stepUpRecoveryCode.trim().toUpperCase();
    if (!code && !recoveryCode) {
      toast.error('Enter TOTP code or recovery code.');
      return;
    }

    try {
      setStepUpBusy(true);
      await verifyStepUpChallenge({
        challengeId: stepUpChallenge.challengeId,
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
    if (attachFingerprintPhrase && !senderFingerprintPhrase.trim()) {
      toast.error('Fingerprint phrase unavailable. Re-login once to regenerate profile fingerprint.');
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
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 px-2">
        <div>
          <h1 className="text-[26px] lg:text-[30px] font-bold text-white tracking-tight">
            Secret Sharing
          </h1>
          <p className="text-slate-300 mt-2 text-[13px] font-medium tracking-wide">
            Create real expiring links with encrypted payloads and optional access password
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button
            onClick={() => void loadShareLinks(false)}
            disabled={loadingLinks}
            variant="outline"
            className="h-11 border-white/10 bg-white/[0.02] text-slate-100 hover:bg-white/[0.05]"
          >
            <RefreshCw className={`w-4 h-4 mr-2 ${loadingLinks ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <div className="hidden sm:flex items-center gap-3 px-4 py-2 rounded-xl bg-[#0d1117]/60 border border-white/5 h-11">
            <div className={`w-2 h-2 rounded-full ${isUnlocked ? 'bg-cyan-500 animate-pulse' : 'bg-amber-500'}`} />
            <span className="text-[10px] font-bold text-slate-300 uppercase tracking-widest">
              Vault: {isUnlocked ? 'Unlocked' : 'Locked'}
            </span>
          </div>
        </div>
      </div>

      {!isUnlocked && (
        <div className="p-4 rounded-2xl border border-amber-500/20 bg-amber-500/10 text-amber-200 text-sm flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 mt-0.5" />
          Unlock vault to load item names and create new share links.
        </div>
      )}

      <div className="p-5 rounded-2xl bg-cyan-500/[0.03] border border-cyan-500/10 flex items-start gap-4">
        <Shield className="w-5 h-5 text-cyan-500/60 flex-shrink-0 mt-0.5" />
        <div>
          <h3 className="text-cyan-400 text-[14px] font-bold mb-1">Encrypted Share Architecture</h3>
          <p className="text-[12px] text-slate-400 font-medium leading-relaxed">
            The secret payload is encrypted client-side with AES-GCM. In recipient-key mode, the share key is wrapped with the recipient public key,
            and the server stores only ciphertext envelopes.
          </p>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6 lg:items-stretch">
        <div className="bg-[#0d1117]/40 backdrop-blur-xl border border-white/5 hover:border-white/10 rounded-2xl p-8 relative overflow-hidden group hover:-translate-y-1 hover:shadow-xl transition-all duration-500">
          <div className="flex items-center justify-between relative z-10">
            <h2 className="text-[15px] font-bold text-white uppercase tracking-wider">Create Share Link</h2>
            <Link className="w-4 h-4 text-slate-500 group-hover:text-cyan-400 transition-colors" />
          </div>

          <div className="space-y-4 relative z-10 mt-6">
            <div className="flex items-center justify-between ml-1">
              <label className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">Select Type</label>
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
                      : 'bg-white/[0.01] border-white/10 hover:bg-white/[0.03]'
                      }`}
                  >
                    <div className="flex items-center gap-3 text-left">
                      <itemMeta.icon className={`w-5 h-5 ${itemMeta.color}`} />
                      <div>
                        <p className="text-[13px] font-semibold text-white">{itemMeta.label}</p>
                        <p className="text-[11px] text-slate-400">{count} item(s)</p>
                      </div>
                    </div>
                    <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-full border ${selectedFromType
                      ? 'text-cyan-300 border-cyan-500/30 bg-cyan-500/10'
                      : 'text-slate-400 border-white/10 bg-white/[0.02]'
                      }`}>
                      {selectedFromType ? 'Selected' : 'Pick'}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-white/10 bg-black/20 p-3">
              {selectedVaultItem ? (
                <div className="flex items-center gap-3 text-[12px] text-slate-300">
                  <ShareItemAvatar
                    itemType={selectedVaultItem.itemType}
                    url={selectedVaultItem.url}
                    wrapperClassName="w-8 h-8 rounded-full"
                    iconClassName="w-4 h-4"
                    imageClassName="w-6 h-6 rounded-full object-cover"
                  />
                  <span className="text-slate-500 uppercase tracking-wider text-[10px] mr-2">Selected:</span>
                  <span className="font-semibold">{selectedVaultItem.title}</span>
                  <span className="text-slate-500"> | {ITEM_TYPE_META[normalizeItemType(selectedVaultItem.itemType)]?.label || 'Item'}</span>
                </div>
              ) : (
                <div className="text-[12px] text-slate-500">Choose a type and pick one item from popup.</div>
              )}
            </div>

            {selectedVaultItem && (
              <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/[0.05] p-3">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-cyan-300">Data Included In Share</p>
                  <span className="text-[10px] text-cyan-400">{selectedShareFields.length} fields</span>
                </div>
                <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                  {selectedShareFields.map((field) => (
                    <div key={`${field.label}-${field.value.slice(0, 8)}`} className="text-[11px] text-slate-300 flex items-center justify-between gap-2">
                      <span className="text-slate-400">{field.label}</span>
                      <span className="truncate max-w-[55%] text-right">
                        {field.secret ? '******' : field.value}
                      </span>
                    </div>
                  ))}
                </div>
                </div>
              )}
            </div>

          <div className="space-y-6 pt-4 border-t border-white/5 relative z-10">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-cyan-400/60" />
                  <span className="text-[12px] font-bold text-slate-200 uppercase tracking-widest">TTL: {expiration}h</span>
                </div>
              </div>
              <Slider
                value={[expiration]}
                onValueChange={(value) => setExpiration(value[0])}
                min={1}
                max={168}
                step={1}
                className="py-2"
              />
            </div>

            <div className="grid grid-cols-1 gap-4">
              <div className="flex items-center justify-between p-4 rounded-xl bg-white/[0.02] border border-white/5">
                <div>
                  <p className="text-[13px] font-bold text-slate-100">View Threshold</p>
                  <p className="text-[11px] text-slate-400 font-medium">Auto disable after {maxViews} view(s)</p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setMaxViews((prev) => Math.max(1, prev - 1))}
                    className="w-6 h-6 rounded bg-white/5 flex items-center justify-center text-slate-400 hover:text-white"
                    type="button"
                  >
                    -
                  </button>
                  <span className="text-[11px] font-bold text-cyan-400 w-4 text-center">{maxViews}</span>
                  <button
                    onClick={() => setMaxViews((prev) => Math.min(50, prev + 1))}
                    className="w-6 h-6 rounded bg-white/5 flex items-center justify-center text-slate-400 hover:text-white"
                    type="button"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between p-4 rounded-xl bg-white/[0.02] border border-white/5">
                <div className="max-w-[78%]">
                  <p className="text-[13px] font-bold text-slate-100">Attach Fingerprint Phrase</p>
                  <p className="text-[11px] text-slate-400 font-medium">Recipient can verify the sender phrase.</p>
                  {senderFingerprintPhrase ? (
                    <p className="text-[10px] text-cyan-400/80 mt-1 font-mono break-all">{senderFingerprintPhrase}</p>
                  ) : (
                    <p className="text-[10px] text-amber-400/80 mt-1">Phrase unavailable on this session.</p>
                  )}
                </div>
                <Switch
                  checked={attachFingerprintPhrase}
                  onCheckedChange={setAttachFingerprintPhrase}
                  className="data-[state=checked]:bg-cyan-500"
                />
              </div>

              <div className="p-4 rounded-xl bg-white/[0.02] border border-white/5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-bold text-slate-100">Share Key Mode</p>
                    <p className="text-[11px] text-slate-400 font-medium">Recipient key mode active for zero-knowledge sharing.</p>
                  </div>
                </div>
                <div className="space-y-2">
                  <Input
                    value={recipientPublicKey}
                    onChange={(event) => setRecipientPublicKey(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter') return;
                      if (isGenerating || !canGenerateShareLink) return;
                      event.preventDefault();
                      void generateSecureLink();
                    }}
                    placeholder="Recipient public key (base64url)"
                    className="bg-black/20 border-white/5 h-10 text-[12px] focus-visible:ring-cyan-500/20"
                  />
                  <p className="text-[10px] text-slate-500">
                    Do not include the recipient private key in the URL. Exchange keys through a secure channel.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void generateTemporaryRecipientKeys()}
                    className="h-9 border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20"
                  >
                    <KeyRound className="mr-2 h-4 w-4" />
                    Generate Temporary Recipient Keys
                  </Button>
                  {generatedRecipientPrivateKey ? (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs space-y-2">
                      <p className="text-amber-200">
                        Temporary recipient private key (share with recipient via secure channel only)
                      </p>
                      <code className="block break-all text-amber-100/90 font-mono max-h-24 overflow-y-auto pr-1">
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
                        className="h-8 border-amber-500/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                      >
                        <Copy className="mr-2 h-3.5 w-3.5" />
                        Copy Private Key
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="flex items-center justify-between p-4 rounded-xl bg-white/[0.02] border border-white/5">
                <div>
                  <p className="text-[13px] font-bold text-slate-100">Access Password</p>
                  <p className="text-[11px] text-slate-400 font-medium">Recipient will need this password.</p>
                </div>
                <Switch
                  checked={requirePassword}
                  onCheckedChange={setRequirePassword}
                  className="data-[state=checked]:bg-cyan-500"
                />
              </div>
            </div>

            {requirePassword && (
              <div className="space-y-3">
                <div className="relative">
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter access password"
                    value={accessPassword}
                    onChange={(e) => setAccessPassword(e.target.value)}
                    className="bg-black/20 border-white/5 h-11 text-[13px] pr-12 focus-visible:ring-cyan-500/20"
                  />
                  <button
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                    type="button"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            <div className="flex gap-3">
              <Button
                onClick={() => void generateSecureLink()}
                disabled={isGenerating || !canGenerateShareLink}
                className="flex-1 h-12 bg-cyan-600 hover:bg-cyan-500 text-[#0d1117] font-bold text-sm rounded-xl transition-all active:scale-95"
              >
                {isGenerating ? (
                  <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Lock className="w-4 h-4 mr-2" />
                )}
                {isGenerating ? 'Generating...' : 'Generate Secure Link'}
              </Button>
              {generatedLink && (
                <Button
                  onClick={() => void copyLink(generatedLink)}
                  size="icon"
                  className="h-12 w-12 bg-white/5 border border-white/5 hover:bg-white/10 rounded-xl"
                >
                  <Copy className="w-4 h-4 text-cyan-400" />
                </Button>
              )}
            </div>

            {generatedLink && (
              <div className="p-5 rounded-2xl bg-emerald-500/[0.03] border border-emerald-500/10 relative z-10">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[10px] font-bold text-emerald-500/60 uppercase tracking-widest">Secure Link Ready</span>
                  <span className="text-[9px] font-medium text-slate-500">Encrypted payload</span>
                </div>
                <div className="bg-black/40 p-3.5 rounded-xl border border-white/5">
                  <code className="text-[12px] text-emerald-400 font-mono block break-all">{generatedLink}</code>
                </div>
              </div>
            )}
          </div>

          <div className="absolute inset-0 bg-[radial-gradient(#ffffff03_1px,transparent_1px)] [background-size:16px_16px] pointer-events-none" />
        </div>

        <div className="bg-[#0d1117]/40 backdrop-blur-xl border border-white/5 hover:border-white/10 rounded-2xl p-8 space-y-6 h-full flex flex-col lg:min-h-[740px] group hover:-translate-y-1 hover:shadow-xl transition-all duration-500">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-white uppercase tracking-wider">Active Share Links</h2>
            <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/20">
              <span className="text-[9px] font-bold text-cyan-400 uppercase tracking-widest">{activeShareCount} Active</span>
            </div>
          </div>

          <div className="space-y-4 min-h-[360px] lg:min-h-[520px] max-h-[720px] overflow-y-auto pr-1 flex-1">
            {shareLinks.map((link) => {
              const resolvedUrl = resolveShareUrl(link);
              return (
                <div
                  key={link.id}
                  className="group p-5 rounded-2xl border bg-white/[0.02] border-white/5 hover:border-cyan-500/20 transition-all duration-300"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-2 flex-wrap">
                        <h3 className="text-[15px] font-bold text-white">{link.itemLabel}</h3>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-cyan-500/20 bg-cyan-500/10 text-cyan-300">
                          {ITEM_TYPE_META[normalizeItemType(link.itemType)]?.label || link.itemType}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusClass(link.status)}`}>
                          {getStatusLabel(link.status)}
                        </span>
                        {link.hasAccessCode && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-indigo-500/20 bg-indigo-500/10 text-indigo-300">
                            PASSWORD
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-emerald-500/20 bg-emerald-500/10 text-emerald-300">
                          RECIPIENT-KEY
                        </span>
                      </div>
                      <code className="text-[11px] text-cyan-400/70 block truncate mb-3 font-mono select-all">
                        {resolvedUrl}
                      </code>
                      <div className="flex items-center gap-5 text-[10px] font-bold text-slate-400 uppercase tracking-widest flex-wrap">
                        <span className="flex items-center gap-2">
                          <Clock className="w-3.5 h-3.5 opacity-50" />
                          {formatDateTime(link.expiresAt)}
                        </span>
                        <span className="flex items-center gap-2">
                          <Eye className="w-3.5 h-3.5 opacity-50" />
                          {link.viewCount}/{link.maxViews} views
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => void copyExistingLink(link)}
                        className="p-2.5 rounded-xl bg-white/5 border border-white/5 text-slate-400 hover:text-white hover:bg-white/10 transition-all"
                        title="Copy share link"
                        type="button"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => void revokeExistingLink(link)}
                        disabled={link.status === 'revoked'}
                        className={`p-2.5 rounded-xl border transition-all ${link.status === 'revoked'
                          ? 'bg-white/5 border-white/5 text-slate-500'
                          : 'bg-red-500/10 border-red-500/20 text-red-500/70 hover:text-red-400 hover:bg-red-500/20'
                          }`}
                        title="Revoke link"
                        type="button"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {shareLinks.length === 0 && (
              <div className="text-center py-12 border-2 border-dashed border-white/5 rounded-2xl">
                <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center mx-auto mb-4">
                  <Share2 className="w-6 h-6 text-slate-500" />
                </div>
                <p className="text-[13px] font-medium text-slate-400 tracking-wide uppercase">No Share Links Yet</p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3 pt-6 border-t border-white/5">
            {[
              { label: 'Active', value: String(activeShareCount), icon: Lock, color: 'text-cyan-400' },
              { label: 'Total', value: String(shareLinks.length), icon: Link, color: 'text-slate-200' },
              { label: 'Views', value: String(totalViews), icon: Eye, color: 'text-emerald-400' },
            ].map((stat) => (
              <div key={stat.label} className="bg-black/20 p-4 rounded-xl border border-white/5 text-center">
                <stat.icon className={`w-3.5 h-3.5 mx-auto mb-2 ${stat.color} opacity-70`} />
                <p className="text-[18px] font-bold text-white mb-1">{stat.value}</p>
                <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-[#0d1117]/40 border border-white/5 hover:border-white/10 rounded-2xl p-8 relative overflow-hidden group hover:-translate-y-1 hover:shadow-xl transition-all duration-500">
        <h2 className="text-[14px] font-bold text-slate-300 mb-8 uppercase tracking-[0.2em] flex items-center gap-3">
          <div className="w-1 h-3 bg-cyan-500/40 rounded-full" />
          Sharing Protocol
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-8 relative z-10">
          {[
            { step: '01', title: 'Select', desc: 'Pick vault entry to share', icon: Shield, color: 'text-blue-400', bg: 'bg-blue-500/10', border: 'border-blue-500/20' },
            { step: '02', title: 'Limits', desc: 'Set expiry + max views', icon: Clock, color: 'text-amber-400', bg: 'bg-amber-500/10', border: 'border-amber-500/20' },
            { step: '03', title: 'Encrypt', desc: 'Payload encrypted in browser', icon: Lock, color: 'text-purple-400', bg: 'bg-purple-500/10', border: 'border-purple-500/20' },
            { step: '04', title: 'Revoke', desc: 'Disable anytime instantly', icon: Trash2, color: 'text-rose-400', bg: 'bg-rose-500/10', border: 'border-rose-500/20' },
          ].map((item) => (
            <div key={item.step}>
              <div className={`w-12 h-12 rounded-2xl ${item.bg} border ${item.border} flex items-center justify-center mb-4`}>
                <item.icon className={`w-5 h-5 ${item.color}`} />
              </div>
              <p className="text-[10px] font-black text-cyan-500/40 uppercase mb-1 tracking-widest">{item.step}</p>
              <p className="text-[14px] font-bold text-white mb-1">{item.title}</p>
              <p className="text-[12px] text-slate-400 font-medium leading-tight">{item.desc}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid sm:grid-cols-3 gap-5">
        {[
          { title: 'Encrypted Payload', desc: 'Share data stays encrypted at rest on server.', icon: Lock, color: 'text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/20' },
          { title: 'Optional Password', desc: 'Extra gate before opening shared link.', icon: Users, color: 'text-indigo-400', bg: 'bg-indigo-500/10', border: 'border-indigo-500/20' },
          { title: 'Kill Switch', desc: 'Revoke instantly from link registry.', icon: Shield, color: 'text-rose-400', bg: 'bg-rose-500/10', border: 'border-rose-500/20' },
        ].map((feature) => (
          <div
            key={feature.title}
            className="p-6 rounded-2xl bg-[#0d1117]/40 border border-white/5 flex items-start gap-4 hover:border-white/10 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300"

          >
            <div className={`p-3 rounded-2xl ${feature.bg} border ${feature.border} flex flex-shrink-0 mt-0.5`}>
              <feature.icon className={`w-5 h-5 ${feature.color}`} />
            </div>
            <div>
              <h3 className="text-[14px] font-bold text-slate-100 mb-1">{feature.title}</h3>
              <p className="text-[12px] text-slate-400 font-medium leading-relaxed">{feature.desc}</p>
            </div>
          </div>
        ))}
      </div>

      <AboutSection
        title="About Secret Sharing"
        description="Share vault entries via expiring links with view limits and revoke control."
        bullets={[
          'Each link has independent expiry and max view count.',
          'Optional access password can be enforced per link.',
          'Recipient-key mode wraps the share key with recipient public key before upload.',
        ]}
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
        onVerifyCode={() => void handleVerifyStepUpCode()}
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
          <div className="max-w-2xl mx-auto mt-12 rounded-2xl border border-white/10 bg-[#0b1120] shadow-2xl">
            <div className="flex items-center justify-between p-4 border-b border-white/10">
              <div>
                <h3 className="text-white font-semibold text-base">
                  Select {ITEM_TYPE_META[pickerCategory]?.label || 'Item'}
                </h3>
                <p className="text-[12px] text-slate-400">
                  {pickerItems.length} item(s) available in this category
                </p>
              </div>
              <button
                onClick={() => setIsPickerOpen(false)}
                type="button"
                className="w-9 h-9 rounded-lg border border-white/10 bg-white/[0.02] text-slate-300 hover:bg-white/[0.06]"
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
                        : 'bg-white/[0.01] border-white/10 hover:bg-white/[0.04]'
                        }`}
                    >
                      <div className="flex items-center gap-3 text-left min-w-0">
                        <ShareItemAvatar
                          itemType={item.itemType}
                          url={item.url}
                          wrapperClassName="w-10 h-10 rounded-full"
                          iconClassName="w-5 h-5"
                          imageClassName="w-8 h-8 rounded-full object-cover"
                        />
                        <div className="min-w-0">
                          <p className="text-[14px] text-slate-100 font-semibold truncate">{item.title}</p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {itemMeta.label} | {item.subtitle || 'No username'}
                          </p>
                        </div>
                      </div>
                      <span className="text-[10px] uppercase tracking-wider text-cyan-300 border border-cyan-500/30 bg-cyan-500/10 rounded-full px-2 py-1">
                        Select
                      </span>
                    </button>
                  );
                })}

                {!loadingVault && pickerItems.length === 0 && (
                  <div className="p-6 rounded-xl border border-dashed border-white/10 text-center text-sm text-slate-500">
                    No items found in this category.
                  </div>
                )}

                {loadingVault && (
                  <div className="p-6 rounded-xl border border-white/10 text-center text-sm text-slate-400">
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




