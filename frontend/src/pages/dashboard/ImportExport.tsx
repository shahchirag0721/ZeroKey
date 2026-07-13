import { useCallback, useMemo, useRef, useState, type ChangeEvent } from 'react';
import axios from 'axios';
import { argon2idAsync } from '@noble/hashes/argon2.js';
import {
  AlertTriangle,
  Download,
  FileDown,
  FileUp,
  Lock,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import AboutSection from '@/components/AboutSection';
import StepUpModal from '@/components/security/StepUpModal';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';
import { checkPasswordsBatch } from '@/lib/pwnedPasswords';
import { buildVaultFieldAad, PERSONAL_VAULT_BINDING_ID } from '@/lib/vaultCrypto';
import { buildSecurityStatusMap } from '@/lib/vaultSecurity';
import { encodeVaultFolderEnvelope } from '@/lib/vaultFolderEnvelope';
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

type ImportFormat = 'generic' | 'chrome' | 'lastpass' | 'dashlane' | 'bitwarden' | 'onepassword';
type ImportSourceId = string;
type SourceFileFormat = 'csv' | 'json' | 'xml' | 'txt' | 'html' | 'zip' | 'fsk' | '1pif' | '1pux';
type ExportFormat = 'json' | 'csv' | 'encrypted';
type TransmissionStatus = 'info' | 'success' | 'warning' | 'error';
type ImportItemType = 'login' | 'card' | 'identity' | 'note' | 'sshkey';
type PendingStepUpIntent = 'export' | 'import_large' | null;

type ParsedImportRow = {
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  itemType: ImportItemType;
  sourceIndex: number;
  warnings: string[];
  folder?: string;
  favorite?: boolean;

  cardNumber?: string;
  cardBrand?: string;
  cardExpMonth?: string;
  cardExpYear?: string;
  cardCvv?: string;
  cardholderName?: string;

  identityTitle?: string;
  identityFirstName?: string;
  identityMiddleName?: string;
  identityLastName?: string;
  identityUsername?: string;
  identityCompany?: string;
  identitySsn?: string;
  identityPassportNumber?: string;
  identityLicenseNumber?: string;
  identityEmail?: string;
  identityPhone?: string;
  identityAddress1?: string;
  identityAddress2?: string;
  identityAddress3?: string;
  identityCity?: string;
  identityState?: string;
  identityPostalCode?: string;
  identityCountry?: string;

  sshPublicKey?: string;
  sshPrivateKey?: string;
  sshFingerprint?: string;
  sshFavorite?: boolean;
};

type ImportResult = {
  created: number;
  failed: number;
  skipped: number;
};

type TransmissionEntry = {
  id: string;
  message: string;
  status: TransmissionStatus;
  createdAt: string;
};

type VaultApiRow = {
  id: string;
  itemType?: string;
  siteEncrypted: string;
  siteNonce: string;
  usernameEncrypted: string;
  usernameNonce: string;
  passwordEncrypted: string;
  passwordNonce: string;
  urlEncrypted?: string | null;
  urlNonce?: string | null;
  notesEncrypted?: string | null;
  notesNonce?: string | null;
  wrappedItemKey?: string | null;
  itemKeyWrapNonce?: string | null;
  itemEncVersion?: number | null;
  createdAt: string;
  updatedAt: string;
};

type DecryptedVaultItem = {
  id: string;
  itemType: string;
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
};

type ParseResult = {
  rows: ParsedImportRow[];
  warnings: string[];
};

type ImportDraft = {
  itemType: ImportItemType;
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  folder: string;
  favorite: boolean;
  fingerprint: string;
};

type ImportSourceConfig = {
  id: ImportSourceId;
  label: string;
  description: string;
  formats: SourceFileFormat[];
  parserByFormat: Partial<Record<SourceFileFormat, ImportFormat>>;
};

type ImportSourceGroup = {
  id: string;
  label: string;
  sources: ImportSourceConfig[];
};

const LARGE_IMPORT_STEP_UP_MIN_ROWS = 100;
const EXPORT_AUTH_WINDOW_MS = 2 * 60 * 1000;
const EXPORT_DOWNLOAD_BLOB_TTL_MS = 90 * 1000;

const IMPORT_SOURCE_GROUPS: ImportSourceGroup[] = [
  {
    id: 'common',
    label: 'Common Formats',
    sources: [
      { id: 'bitwarden', label: 'Bitwarden', description: 'Bitwarden (json/csv)', formats: ['json', 'csv'], parserByFormat: { json: 'bitwarden', csv: 'generic' } },
      { id: 'chrome', label: 'Chrome', description: 'Chrome export', formats: ['csv'], parserByFormat: { csv: 'chrome' } },
      { id: 'dashlane', label: 'Dashlane', description: 'Dashlane (csv/json)', formats: ['csv', 'json'], parserByFormat: { csv: 'dashlane', json: 'generic' } },
      { id: 'firefox', label: 'Firefox', description: 'Firefox (csv)', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'lastpass', label: 'LastPass', description: 'LastPass', formats: ['csv'], parserByFormat: { csv: 'lastpass' } },
      { id: 'safari_macos', label: 'Safari and macOS', description: 'Safari/macOS export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'onepassword', label: '1Password (1pux/json)', description: '1Password modern export', formats: ['1pux', 'json'], parserByFormat: { json: 'onepassword', '1pux': 'onepassword' } },
    ],
  },
  {
    id: 'all',
    label: 'All Listed Sources',
    sources: [
      { id: 'onepassword_1pif', label: '1Password (1pif)', description: 'Legacy 1pif package', formats: ['1pif'], parserByFormat: { '1pif': 'onepassword' } },
      { id: 'onepassword_6_7_mac', label: '1Password 6 and 7 Mac (csv)', description: 'Legacy 1Password Mac CSV', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'onepassword_6_7_windows', label: '1Password 6 and 7 Windows (csv)', description: 'Legacy 1Password Windows CSV', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'arc', label: 'Arc', description: 'Arc export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'ascendo_datavault', label: 'Ascendo DataVault (csv)', description: 'Ascendo DataVault export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'avast_csv', label: 'Avast Passwords (csv)', description: 'Avast CSV export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'avast_json', label: 'Avast Passwords (json)', description: 'Avast JSON export', formats: ['json'], parserByFormat: { json: 'generic' } },
      { id: 'avira', label: 'Avira (csv)', description: 'Avira export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'blackberry_keeper', label: 'BlackBerry Password Keeper (csv)', description: 'BlackBerry export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'blur', label: 'Blur (csv)', description: 'Blur export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'brave', label: 'Brave', description: 'Brave export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'buttercup', label: 'Buttercup (csv)', description: 'Buttercup export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'clipperz', label: 'Clipperz (html)', description: 'Clipperz HTML export', formats: ['html'], parserByFormat: { html: 'generic' } },
      { id: 'codebook', label: 'Codebook (csv)', description: 'Codebook export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'edge', label: 'Edge', description: 'Edge export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'encryptr', label: 'Encryptr (csv)', description: 'Encryptr export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'enpass', label: 'Enpass (csv/json)', description: 'Enpass export', formats: ['csv', 'json'], parserByFormat: { csv: 'generic', json: 'generic' } },
      { id: 'fsecure_key', label: 'F-Secure KEY (fsk)', description: 'F-Secure KEY format', formats: ['fsk'], parserByFormat: { fsk: 'generic' } },
      { id: 'gnome_seahorse', label: 'GNOME Passwords and Keys/Seahorse (json)', description: 'Seahorse JSON export', formats: ['json'], parserByFormat: { json: 'generic' } },
      { id: 'kaspersky', label: 'Kaspersky Password Manager (txt)', description: 'Kaspersky text export', formats: ['txt'], parserByFormat: { txt: 'generic' } },
      { id: 'keepass2', label: 'KeePass 2 (xml)', description: 'KeePass 2 XML export', formats: ['xml'], parserByFormat: { xml: 'generic' } },
      { id: 'keepassx', label: 'KeePassX (csv)', description: 'KeePassX CSV export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'keeper', label: 'Keeper (csv)', description: 'Keeper export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'logmeonce', label: 'LogMeOnce (csv)', description: 'LogMeOnce export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'meldium', label: 'Meldium (csv)', description: 'Meldium export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'msecure', label: 'mSecure (csv)', description: 'mSecure export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'myki', label: 'Myki (csv)', description: 'Myki export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'netwrix', label: 'Netwrix Password Secure (csv)', description: 'Netwrix export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'nordpass', label: 'Nordpass (csv)', description: 'Nordpass export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'opera', label: 'Opera', description: 'Opera export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'padlock', label: 'Padlock (csv)', description: 'Padlock export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'passbolt', label: 'Passbolt (csv)', description: 'Passbolt export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'passkeep', label: 'PassKeep (csv)', description: 'PassKeep export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'passky', label: 'Passky (json)', description: 'Passky JSON export', formats: ['json'], parserByFormat: { json: 'generic' } },
      { id: 'passman', label: 'Passman (json)', description: 'Passman JSON export', formats: ['json'], parserByFormat: { json: 'generic' } },
      { id: 'passpack', label: 'Passpack (csv)', description: 'Passpack export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'password_agent', label: 'Password Agent (csv)', description: 'Password Agent export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'password_boss', label: 'Password Boss (json)', description: 'Password Boss JSON export', formats: ['json'], parserByFormat: { json: 'generic' } },
      { id: 'password_depot_17', label: 'Password Depot 17 (xml)', description: 'Password Depot XML', formats: ['xml'], parserByFormat: { xml: 'generic' } },
      { id: 'password_dragon', label: 'Password Dragon (xml)', description: 'Password Dragon XML', formats: ['xml'], parserByFormat: { xml: 'generic' } },
      { id: 'password_safe', label: 'Password Safe - pwsafe.org (xml)', description: 'Password Safe XML', formats: ['xml'], parserByFormat: { xml: 'generic' } },
      { id: 'password_xp', label: 'Password XP (csv)', description: 'Password XP CSV', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'passwordwallet', label: 'PasswordWallet (txt)', description: 'PasswordWallet text export', formats: ['txt'], parserByFormat: { txt: 'generic' } },
      { id: 'protonpass', label: 'ProtonPass (zip/json)', description: 'ProtonPass export', formats: ['zip', 'json'], parserByFormat: { zip: 'generic', json: 'generic' } },
      { id: 'psono', label: 'Psono (json)', description: 'Psono JSON export', formats: ['json'], parserByFormat: { json: 'generic' } },
      { id: 'remembear', label: 'RememBear (csv)', description: 'RememBear CSV export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'roboform', label: 'RoboForm (csv)', description: 'RoboForm CSV export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'safeincloud', label: 'SafeInCloud (xml)', description: 'SafeInCloud XML export', formats: ['xml'], parserByFormat: { xml: 'generic' } },
      { id: 'saferpass', label: 'SaferPass (csv)', description: 'SaferPass CSV export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'securesafe', label: 'SecureSafe (csv)', description: 'SecureSafe CSV export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'splashid', label: 'SplashID (csv)', description: 'SplashID CSV export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'sticky_password', label: 'Sticky Password (xml)', description: 'Sticky Password XML export', formats: ['xml'], parserByFormat: { xml: 'generic' } },
      { id: 'true_key', label: 'True Key (csv)', description: 'True Key CSV export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'universal_password_manager', label: 'Universal Password Manager (csv)', description: 'UPM CSV export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'vivaldi', label: 'Vivaldi', description: 'Vivaldi export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'yoti', label: 'Yoti (csv)', description: 'Yoti CSV export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'zoho_vault', label: 'Zoho Vault (csv)', description: 'Zoho Vault CSV export', formats: ['csv'], parserByFormat: { csv: 'generic' } },
      { id: 'generic_csv', label: 'Generic CSV', description: 'Custom CSV mapping', formats: ['csv'], parserByFormat: { csv: 'generic' } },
    ],
  },
];

const IMPORT_SOURCES: ImportSourceConfig[] = IMPORT_SOURCE_GROUPS.flatMap((group) => group.sources);

const CARD_META_PREFIX = '__zerokey_card__:';
const IDENTITY_META_PREFIX = '__zerokey_identity__:';
const NOTE_META_PREFIX = '__zerokey_note__:';
const SSH_META_PREFIX = '__zerokey_ssh__:';

const buildCardMeta = ({
  brand,
  expMonth,
  expYear,
  cvv,
  reprompt,
}: {
  brand?: string;
  expMonth?: string;
  expYear?: string;
  cvv?: string;
  reprompt?: boolean;
}) => {
  const payload = {
    itemType: 'card',
    brand: brand || '',
    expMonth: expMonth || '',
    expYear: expYear || '',
    cvv: cvv || '',
    reprompt: Boolean(reprompt),
  };
  return `${CARD_META_PREFIX}${JSON.stringify(payload)}`;
};

const buildIdentityMeta = (identity: Record<string, string | boolean | undefined>) => {
  const payload = {
    itemType: 'identity',
    folder: String(identity.folder || ''),
    title: String(identity.title || ''),
    firstName: String(identity.firstName || ''),
    middleName: String(identity.middleName || ''),
    lastName: String(identity.lastName || ''),
    username: String(identity.username || ''),
    company: String(identity.company || ''),
    ssn: String(identity.ssn || ''),
    passportNumber: String(identity.passportNumber || ''),
    licenseNumber: String(identity.licenseNumber || ''),
    email: String(identity.email || ''),
    phone: String(identity.phone || ''),
    address1: String(identity.address1 || ''),
    address2: String(identity.address2 || ''),
    address3: String(identity.address3 || ''),
    city: String(identity.city || ''),
    state: String(identity.state || ''),
    postalCode: String(identity.postalCode || ''),
    country: String(identity.country || ''),
    reprompt: Boolean(identity.reprompt),
  };
  return `${IDENTITY_META_PREFIX}${JSON.stringify(payload)}`;
};

const buildNoteMeta = (note: Record<string, string | boolean | undefined>) => {
  const payload = {
    itemType: 'note',
    folder: String(note.folder || ''),
    reprompt: Boolean(note.reprompt),
  };
  return `${NOTE_META_PREFIX}${JSON.stringify(payload)}`;
};

const buildSshMeta = (sshKey: Record<string, string | boolean | undefined>) => {
  const payload = {
    itemType: 'sshkey',
    folder: String(sshKey.folder || ''),
    fingerprint: String(sshKey.fingerprint || ''),
    favorite: Boolean(sshKey.favorite),
  };
  return `${SSH_META_PREFIX}${JSON.stringify(payload)}`;
};

const EXPORT_FORMATS: Array<{ key: ExportFormat; label: string; desc: string }> = [
  { key: 'json', label: 'JSON', desc: 'Readable structured export' },
  { key: 'csv', label: 'CSV', desc: 'Spreadsheet-friendly export' },
  { key: 'encrypted', label: 'Encrypted', desc: 'Password-protected AES-GCM package' },
];

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function getAuthConfig() {
  const token = getAuthToken();
  if (!token) return null;
  return {
    };
}

function getApiErrorMessage(error: unknown, fallback: string): string {
  if (!axios.isAxiosError(error)) {
    return error instanceof Error ? error.message : fallback;
  }
  const responseData = error.response?.data;
  const responseMessage =
    typeof responseData === 'string'
      ? responseData
      : (responseData as { error?: string } | undefined)?.error;
  return responseMessage || error.message || fallback;
}

function normalizeHeader(input: string): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/\ufeff/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const IMPORT_CELL_MAX_LENGTH = 64 * 1024;
const UNSAFE_CONTROL_CHARS_REGEX = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;

function sanitizeImportedText(value: string): string {
  const normalized = String(value || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(UNSAFE_CONTROL_CHARS_REGEX, '');
  if (normalized.length <= IMPORT_CELL_MAX_LENGTH) return normalized;
  return normalized.slice(0, IMPORT_CELL_MAX_LENGTH);
}

function cleanCell(input: string): string {
  return sanitizeImportedText(String(input || '')).trim();
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  const normalized = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];

    if (char === '"') {
      if (inQuotes && normalized[index + 1] === '"') {
        currentCell += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === ',' && !inQuotes) {
      currentRow.push(cleanCell(currentCell));
      currentCell = '';
      continue;
    }

    if (char === '\n' && !inQuotes) {
      currentRow.push(cleanCell(currentCell));
      currentCell = '';
      const hasContent = currentRow.some((value) => value.length > 0);
      if (hasContent) {
        rows.push(currentRow);
      }
      currentRow = [];
      continue;
    }

    currentCell += char;
  }

  currentRow.push(cleanCell(currentCell));
  if (currentRow.some((value) => value.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

function pickFirstNonEmpty(values: string[]): string {
  for (const value of values) {
    const safe = cleanCell(value);
    if (safe.length > 0) return safe;
  }
  return '';
}

function deriveTitleFromUrl(url: string): string {
  const safeUrl = cleanCell(url);
  if (!safeUrl) return '';
  try {
    const parsed = new URL(safeUrl.includes('://') ? safeUrl : `https://${safeUrl}`);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return safeUrl.slice(0, 60);
  }
}

function resolveColumnValue(
  row: string[],
  indexByHeader: Map<string, number>,
  aliases: string[],
): string {
  for (const alias of aliases) {
    const index = indexByHeader.get(normalizeHeader(alias));
    if (typeof index === 'number' && index >= 0 && index < row.length) {
      const value = cleanCell(row[index]);
      if (value) return value;
    }
  }
  return '';
}

function parseLooseBoolean(value: unknown): boolean {
  const normalized = cleanCell(String(value || '')).toLowerCase();
  return ['1', 'true', 'yes', 'y', 'on', 'favorite', 'starred'].includes(normalized);
}

function sanitizeMonth(value: string): string {
  const digits = cleanCell(value).replace(/\D/g, '');
  if (!digits) return '';
  const num = Number(digits);
  if (!Number.isFinite(num) || num <= 0 || num > 12) return '';
  return String(num).padStart(2, '0');
}

function sanitizeYear(value: string): string {
  const digits = cleanCell(value).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 2) return `20${digits}`;
  return digits.slice(0, 4);
}

function containsSshKeyMaterial(value: string): boolean {
  const safe = cleanCell(value);
  if (!safe) return false;
  return (
    /BEGIN [A-Z ]+PRIVATE KEY/.test(safe)
    || /^ssh-(rsa|ed25519|dss)/i.test(safe)
  );
}

type FlatImportFields = {
  typeHint?: string;
  title?: string;
  username?: string;
  password?: string;
  url?: string;
  notes?: string;
  folder?: string;
  favorite?: boolean;

  cardholderName?: string;
  cardNumber?: string;
  cardBrand?: string;
  cardExpMonth?: string;
  cardExpYear?: string;
  cardCvv?: string;

  identityTitle?: string;
  identityFirstName?: string;
  identityMiddleName?: string;
  identityLastName?: string;
  identityUsername?: string;
  identityCompany?: string;
  identitySsn?: string;
  identityPassportNumber?: string;
  identityLicenseNumber?: string;
  identityEmail?: string;
  identityPhone?: string;
  identityAddress1?: string;
  identityAddress2?: string;
  identityAddress3?: string;
  identityCity?: string;
  identityState?: string;
  identityPostalCode?: string;
  identityCountry?: string;

  sshPublicKey?: string;
  sshPrivateKey?: string;
  sshFingerprint?: string;
  sshFavorite?: boolean;
};

function inferImportItemType(fields: FlatImportFields): ImportItemType {
  const hint = cleanCell(fields.typeHint || '').toLowerCase();
  if (hint.includes('card') || hint.includes('credit')) return 'card';
  if (hint.includes('identity') || hint.includes('id')) return 'identity';
  if (hint.includes('note') || hint.includes('memo')) return 'note';
  if (hint.includes('ssh') || hint.includes('key')) return 'sshkey';

  const hasCardSignals = Boolean(
    cleanCell(fields.cardNumber || '')
    || cleanCell(fields.cardBrand || '')
    || cleanCell(fields.cardCvv || '')
    || sanitizeMonth(fields.cardExpMonth || '')
    || sanitizeYear(fields.cardExpYear || ''),
  );
  if (hasCardSignals) return 'card';

  const hasIdentitySignals = Boolean(
    cleanCell(fields.identityFirstName || '')
    || cleanCell(fields.identityLastName || '')
    || cleanCell(fields.identityPassportNumber || '')
    || cleanCell(fields.identityLicenseNumber || '')
    || cleanCell(fields.identitySsn || '')
    || cleanCell(fields.identityCompany || ''),
  );
  if (hasIdentitySignals) return 'identity';

  const hasSshSignals = Boolean(
    cleanCell(fields.sshFingerprint || '')
    || containsSshKeyMaterial(fields.sshPrivateKey || '')
    || containsSshKeyMaterial(fields.sshPublicKey || '')
    || containsSshKeyMaterial(fields.password || '')
    || containsSshKeyMaterial(fields.username || ''),
  );
  if (hasSshSignals) return 'sshkey';

  const hasOnlyNotes = Boolean(
    cleanCell(fields.notes || '')
    && !cleanCell(fields.password || '')
    && !cleanCell(fields.username || '')
    && !cleanCell(fields.url || ''),
  );
  if (hasOnlyNotes) return 'note';

  return 'login';
}

function buildRowFromFields(fields: FlatImportFields, sourceIndex: number, fallbackPrefix: string): ParsedImportRow | null {
  const itemType = inferImportItemType(fields);
  const title = pickFirstNonEmpty([
    cleanCell(fields.title || ''),
    cleanCell(fields.cardholderName || ''),
    cleanCell([fields.identityFirstName, fields.identityMiddleName, fields.identityLastName].filter(Boolean).join(' ')),
    deriveTitleFromUrl(cleanCell(fields.url || '')),
    `${fallbackPrefix} #${sourceIndex}`,
  ]);

  const notes = cleanCell(fields.notes || '');
  const folder = cleanCell(fields.folder || '');
  const favorite = Boolean(fields.favorite);

  const baseWarnings: string[] = [];

  if (itemType === 'card') {
    const cardholder = pickFirstNonEmpty([cleanCell(fields.cardholderName || ''), cleanCell(fields.username || '')]);
    const number = pickFirstNonEmpty([cleanCell(fields.cardNumber || ''), cleanCell(fields.password || '')]);
    const expMonth = sanitizeMonth(fields.cardExpMonth || '');
    const expYear = sanitizeYear(fields.cardExpYear || '');
    const cvv = cleanCell(fields.cardCvv || '');
    const brand = cleanCell(fields.cardBrand || '');
    const url = cleanCell(fields.url || '');
    if (!number) baseWarnings.push('No card number');

    return {
      title,
      username: cardholder,
      password: number,
      url,
      notes,
      itemType,
      sourceIndex,
      warnings: baseWarnings,
      folder,
      favorite,
      cardholderName: cardholder,
      cardNumber: number,
      cardBrand: brand,
      cardExpMonth: expMonth,
      cardExpYear: expYear,
      cardCvv: cvv,
    };
  }

  if (itemType === 'identity') {
    const firstName = cleanCell(fields.identityFirstName || '');
    const middleName = cleanCell(fields.identityMiddleName || '');
    const lastName = cleanCell(fields.identityLastName || '');
    const fullName = cleanCell([firstName, middleName, lastName].filter(Boolean).join(' '));
    const identityUsername = pickFirstNonEmpty([cleanCell(fields.identityUsername || ''), cleanCell(fields.username || '')]);
    const identityEmail = cleanCell(fields.identityEmail || '');
    const identitySsn = pickFirstNonEmpty([cleanCell(fields.identitySsn || ''), cleanCell(fields.password || '')]);
    const username = pickFirstNonEmpty([identityUsername, identityEmail, fullName]);
    if (!username) baseWarnings.push('No identity username/email/name');

    return {
      title,
      username,
      password: identitySsn,
      url: '',
      notes,
      itemType,
      sourceIndex,
      warnings: baseWarnings,
      folder,
      favorite,
      identityTitle: cleanCell(fields.identityTitle || ''),
      identityFirstName: firstName,
      identityMiddleName: middleName,
      identityLastName: lastName,
      identityUsername,
      identityCompany: cleanCell(fields.identityCompany || ''),
      identitySsn,
      identityPassportNumber: cleanCell(fields.identityPassportNumber || ''),
      identityLicenseNumber: cleanCell(fields.identityLicenseNumber || ''),
      identityEmail,
      identityPhone: cleanCell(fields.identityPhone || ''),
      identityAddress1: cleanCell(fields.identityAddress1 || ''),
      identityAddress2: cleanCell(fields.identityAddress2 || ''),
      identityAddress3: cleanCell(fields.identityAddress3 || ''),
      identityCity: cleanCell(fields.identityCity || ''),
      identityState: cleanCell(fields.identityState || ''),
      identityPostalCode: cleanCell(fields.identityPostalCode || ''),
      identityCountry: cleanCell(fields.identityCountry || ''),
    };
  }

  if (itemType === 'note') {
    const body = pickFirstNonEmpty([notes, cleanCell(fields.password || ''), cleanCell(fields.username || '')]);
    if (!body) baseWarnings.push('No note body');
    return {
      title,
      username: '',
      password: '',
      url: '',
      notes: body,
      itemType,
      sourceIndex,
      warnings: baseWarnings,
      folder,
      favorite,
    };
  }

  if (itemType === 'sshkey') {
    const publicKey = pickFirstNonEmpty([cleanCell(fields.sshPublicKey || ''), cleanCell(fields.username || '')]);
    const privateKey = pickFirstNonEmpty([cleanCell(fields.sshPrivateKey || ''), cleanCell(fields.password || '')]);
    if (!publicKey) baseWarnings.push('No public key');
    if (!privateKey) baseWarnings.push('No private key');
    return {
      title,
      username: publicKey,
      password: privateKey,
      url: '',
      notes,
      itemType,
      sourceIndex,
      warnings: baseWarnings,
      folder,
      favorite: Boolean(fields.sshFavorite) || favorite,
      sshPublicKey: publicKey,
      sshPrivateKey: privateKey,
      sshFingerprint: cleanCell(fields.sshFingerprint || ''),
      sshFavorite: Boolean(fields.sshFavorite) || favorite,
    };
  }

  const username = cleanCell(fields.username || '');
  const password = cleanCell(fields.password || '');
  const url = cleanCell(fields.url || '');
  if (!username) baseWarnings.push('No username');
  if (!password) baseWarnings.push('No password');
  return {
    title,
    username,
    password,
    url,
    notes,
    itemType: 'login',
    sourceIndex,
    warnings: baseWarnings,
    folder,
    favorite,
  };
}

function normalizeFingerprintPart(value: string): string {
  return String(value || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
}

function buildImportFingerprint(input: {
  itemType: ImportItemType;
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
}): string {
  return JSON.stringify({
    itemType: input.itemType,
    title: normalizeFingerprintPart(input.title),
    username: normalizeFingerprintPart(input.username),
    password: normalizeFingerprintPart(input.password),
    url: normalizeFingerprintPart(input.url),
    notes: normalizeFingerprintPart(input.notes),
  });
}

function buildSoftImportFingerprint(input: {
  itemType: ImportItemType;
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
}): string {
  const itemType = normalizeFingerprintPart(input.itemType).toLowerCase() as ImportItemType;
  const title = normalizeFingerprintPart(input.title).toLowerCase();
  const username = normalizeFingerprintPart(input.username).toLowerCase();
  const passwordRaw = normalizeFingerprintPart(input.password);
  const password = itemType === 'card'
    ? passwordRaw.replace(/[\s-]+/g, '')
    : passwordRaw.toLowerCase();
  const url = normalizeFingerprintPart(input.url).toLowerCase();
  const notes = normalizeFingerprintPart(input.notes).toLowerCase();

  if (itemType === 'note') {
    return JSON.stringify({
      itemType,
      title,
      notes,
    });
  }

  if (itemType === 'sshkey') {
    return JSON.stringify({
      itemType,
      title,
      username,
      password,
    });
  }

  if (itemType === 'identity') {
    return JSON.stringify({
      itemType,
      title,
      username,
      password,
    });
  }

  if (itemType === 'card') {
    return JSON.stringify({
      itemType,
      title,
      username,
      password,
    });
  }

  return JSON.stringify({
    itemType,
    title,
    username,
    password,
    url,
  });
}

function resolveVaultItemType(item: Pick<DecryptedVaultItem, 'itemType' | 'url'>): ImportItemType {
  const normalized = cleanCell(item.itemType || '').toLowerCase();
  if (normalized === 'card' || normalized === 'identity' || normalized === 'note' || normalized === 'sshkey' || normalized === 'login') {
    return normalized;
  }

  const rawUrl = cleanCell(item.url || '');
  if (rawUrl.startsWith(CARD_META_PREFIX)) return 'card';
  if (rawUrl.startsWith(IDENTITY_META_PREFIX)) return 'identity';
  if (rawUrl.startsWith(NOTE_META_PREFIX)) return 'note';
  if (rawUrl.startsWith(SSH_META_PREFIX)) return 'sshkey';
  return 'login';
}

function buildExistingVaultFingerprint(item: DecryptedVaultItem): string {
  const itemType = resolveVaultItemType(item);
  return buildImportFingerprint({
    itemType,
    title: item.title || '',
    username: item.username || '',
    password: item.password || '',
    url: item.url || '',
    notes: item.notes || '',
  });
}

function buildExistingVaultSoftFingerprint(item: DecryptedVaultItem): string {
  const itemType = resolveVaultItemType(item);
  return buildSoftImportFingerprint({
    itemType,
    title: item.title || '',
    username: item.username || '',
    password: item.password || '',
    url: item.url || '',
    notes: item.notes || '',
  });
}

function isImportRowEmpty(row: ParsedImportRow): boolean {
  return (
    !cleanCell(row.title || '')
    && !cleanCell(row.username || '')
    && !cleanCell(row.password || '')
    && !cleanCell(row.url || '')
    && !cleanCell(row.notes || '')
    && !cleanCell(row.cardNumber || '')
    && !cleanCell(row.cardholderName || '')
    && !cleanCell(row.identityFirstName || '')
    && !cleanCell(row.identityLastName || '')
    && !cleanCell(row.sshPublicKey || '')
    && !cleanCell(row.sshPrivateKey || '')
  );
}

function buildImportDraft(row: ParsedImportRow, index: number): ImportDraft {
  const title = cleanCell(row.title || '') || `Imported item #${index + 1}`;
  const folder = cleanCell(row.folder || '');
  const notes = cleanCell(row.notes || '');

  if (row.itemType === 'card') {
    const username = pickFirstNonEmpty([row.cardholderName || '', row.username || '']);
    const password = pickFirstNonEmpty([row.cardNumber || '', row.password || '']);
    const url = buildCardMeta({
      brand: cleanCell(row.cardBrand || ''),
      expMonth: cleanCell(row.cardExpMonth || ''),
      expYear: cleanCell(row.cardExpYear || ''),
      cvv: cleanCell(row.cardCvv || ''),
      reprompt: false,
    });
    return {
      itemType: 'card',
      title,
      username,
      password,
      url,
      notes,
      folder,
      favorite: Boolean(row.favorite),
      fingerprint: buildImportFingerprint({ itemType: 'card', title, username, password, url, notes }),
    };
  }

  if (row.itemType === 'identity') {
    const fullName = cleanCell([
      row.identityFirstName || '',
      row.identityMiddleName || '',
      row.identityLastName || '',
    ].filter(Boolean).join(' '));
    const username = pickFirstNonEmpty([
      fullName,
      row.identityEmail || '',
      row.identityUsername || '',
      row.username || '',
    ]);
    const password = pickFirstNonEmpty([row.identitySsn || '', row.password || '']);
    const url = buildIdentityMeta({
      folder,
      title: cleanCell(row.identityTitle || ''),
      firstName: cleanCell(row.identityFirstName || ''),
      middleName: cleanCell(row.identityMiddleName || ''),
      lastName: cleanCell(row.identityLastName || ''),
      username: cleanCell(row.identityUsername || ''),
      company: cleanCell(row.identityCompany || ''),
      ssn: cleanCell(row.identitySsn || ''),
      passportNumber: cleanCell(row.identityPassportNumber || ''),
      licenseNumber: cleanCell(row.identityLicenseNumber || ''),
      email: cleanCell(row.identityEmail || ''),
      phone: cleanCell(row.identityPhone || ''),
      address1: cleanCell(row.identityAddress1 || ''),
      address2: cleanCell(row.identityAddress2 || ''),
      address3: cleanCell(row.identityAddress3 || ''),
      city: cleanCell(row.identityCity || ''),
      state: cleanCell(row.identityState || ''),
      postalCode: cleanCell(row.identityPostalCode || ''),
      country: cleanCell(row.identityCountry || ''),
      reprompt: false,
    });
    return {
      itemType: 'identity',
      title,
      username,
      password,
      url,
      notes,
      folder,
      favorite: Boolean(row.favorite),
      fingerprint: buildImportFingerprint({ itemType: 'identity', title, username, password, url, notes }),
    };
  }

  if (row.itemType === 'note') {
    const username = '';
    const password = '';
    const url = buildNoteMeta({
      folder,
      reprompt: false,
    });
    return {
      itemType: 'note',
      title,
      username,
      password,
      url,
      notes,
      folder,
      favorite: Boolean(row.favorite),
      fingerprint: buildImportFingerprint({ itemType: 'note', title, username, password, url, notes }),
    };
  }

  if (row.itemType === 'sshkey') {
    const username = pickFirstNonEmpty([row.sshPublicKey || '', row.username || '']);
    const password = pickFirstNonEmpty([row.sshPrivateKey || '', row.password || '']);
    const favorite = Boolean(row.sshFavorite) || Boolean(row.favorite);
    const url = buildSshMeta({
      folder,
      fingerprint: cleanCell(row.sshFingerprint || ''),
      favorite,
    });
    return {
      itemType: 'sshkey',
      title,
      username,
      password,
      url,
      notes,
      folder,
      favorite,
      fingerprint: buildImportFingerprint({ itemType: 'sshkey', title, username, password, url, notes }),
    };
  }

  const username = cleanCell(row.username || '');
  const password = cleanCell(row.password || '');
  const url = cleanCell(row.url || '');
  return {
    itemType: 'login',
    title,
    username,
    password,
    url,
    notes,
    folder,
    favorite: Boolean(row.favorite),
    fingerprint: buildImportFingerprint({ itemType: 'login', title, username, password, url, notes }),
  };
}

function mapCsvRowsToImport(rows: string[][], format: ImportFormat): ParseResult {
  if (rows.length === 0) {
    return {
      rows: [],
      warnings: ['File is empty.'],
    };
  }

  if (rows.length === 1) {
    return {
      rows: [],
      warnings: ['No data rows found. Add at least one credential row below header.'],
    };
  }

  const headers = rows[0].map((header) => normalizeHeader(header));
  const indexByHeader = new Map<string, number>();
  headers.forEach((header, idx) => {
    if (header) {
      indexByHeader.set(header, idx);
    }
  });

  const typeAliases = ['type', 'item type', 'kind', 'category', 'record type'];
  const titleAliases = ['title', 'name', 'site', 'item', 'account', 'login item', 'label'];
  const usernameAliases = ['username', 'user', 'login username', 'login user', 'email', 'identity'];
  const passwordAliases = ['password', 'pass', 'login password', 'secret'];
  const urlAliases = ['url', 'website', 'login uri', 'login_uri', 'origin', 'address', 'website url'];
  const notesAliases = ['notes', 'note', 'extra', 'comments', 'memo'];
  const folderAliases = ['folder', 'group', 'collection', 'vault', 'path'];
  const favoriteAliases = ['favorite', 'starred', 'favourite'];

  const cardholderAliases = ['cardholder', 'cardholder name', 'name on card'];
  const cardNumberAliases = ['card number', 'number', 'credit card number', 'cardnumber'];
  const cardBrandAliases = ['brand', 'card brand', 'network', 'card type'];
  const cardExpMonthAliases = ['exp month', 'expiry month', 'expiration month', 'month'];
  const cardExpYearAliases = ['exp year', 'expiry year', 'expiration year', 'year'];
  const cardCvvAliases = ['cvv', 'cvc', 'security code', 'verification number'];

  const identityTitleAliases = ['title field', 'identity title', 'honorific'];
  const identityFirstNameAliases = ['first name', 'firstname', 'given name'];
  const identityMiddleNameAliases = ['middle name', 'middlename'];
  const identityLastNameAliases = ['last name', 'lastname', 'surname', 'family name'];
  const identityUsernameAliases = ['identity username', 'profile username'];
  const identityCompanyAliases = ['company', 'organization', 'organisation'];
  const identitySsnAliases = ['ssn', 'social security number', 'national id'];
  const identityPassportAliases = ['passport', 'passport number'];
  const identityLicenseAliases = ['license', 'licence', 'driver license', 'driver licence'];
  const identityEmailAliases = ['identity email', 'profile email', 'contact email'];
  const identityPhoneAliases = ['phone', 'mobile', 'telephone'];
  const identityAddress1Aliases = ['address1', 'address line 1', 'street', 'street1'];
  const identityAddress2Aliases = ['address2', 'address line 2', 'street2'];
  const identityAddress3Aliases = ['address3', 'address line 3', 'street3'];
  const identityCityAliases = ['city', 'town'];
  const identityStateAliases = ['state', 'province', 'region'];
  const identityPostalAliases = ['postal code', 'postcode', 'zip', 'zip code'];
  const identityCountryAliases = ['country'];

  const sshPublicAliases = ['public key', 'ssh public key'];
  const sshPrivateAliases = ['private key', 'ssh private key'];
  const sshFingerprintAliases = ['fingerprint', 'ssh fingerprint'];
  const sshFavoriteAliases = ['ssh favorite', 'ssh favourite'];

  if (format === 'chrome') {
    titleAliases.unshift('name');
    usernameAliases.unshift('username');
    passwordAliases.unshift('password');
    urlAliases.unshift('url');
    notesAliases.unshift('note');
  }

  if (format === 'lastpass') {
    titleAliases.unshift('name');
    usernameAliases.unshift('username');
    passwordAliases.unshift('password');
    urlAliases.unshift('url');
    notesAliases.unshift('extra');
  }

  if (format === 'dashlane') {
    titleAliases.unshift('title');
    usernameAliases.unshift('username');
    passwordAliases.unshift('password');
    urlAliases.unshift('url');
    notesAliases.unshift('note');
  }

  const parsedRows: ParsedImportRow[] = [];
  const warnings: string[] = [];

  rows.slice(1).forEach((row, rowIndex) => {
    const flatFields: FlatImportFields = {
      typeHint: resolveColumnValue(row, indexByHeader, typeAliases),
      title: resolveColumnValue(row, indexByHeader, titleAliases),
      username: resolveColumnValue(row, indexByHeader, usernameAliases),
      password: resolveColumnValue(row, indexByHeader, passwordAliases),
      url: resolveColumnValue(row, indexByHeader, urlAliases),
      notes: resolveColumnValue(row, indexByHeader, notesAliases),
      folder: resolveColumnValue(row, indexByHeader, folderAliases),
      favorite: parseLooseBoolean(resolveColumnValue(row, indexByHeader, favoriteAliases)),

      cardholderName: resolveColumnValue(row, indexByHeader, cardholderAliases),
      cardNumber: resolveColumnValue(row, indexByHeader, cardNumberAliases),
      cardBrand: resolveColumnValue(row, indexByHeader, cardBrandAliases),
      cardExpMonth: resolveColumnValue(row, indexByHeader, cardExpMonthAliases),
      cardExpYear: resolveColumnValue(row, indexByHeader, cardExpYearAliases),
      cardCvv: resolveColumnValue(row, indexByHeader, cardCvvAliases),

      identityTitle: resolveColumnValue(row, indexByHeader, identityTitleAliases),
      identityFirstName: resolveColumnValue(row, indexByHeader, identityFirstNameAliases),
      identityMiddleName: resolveColumnValue(row, indexByHeader, identityMiddleNameAliases),
      identityLastName: resolveColumnValue(row, indexByHeader, identityLastNameAliases),
      identityUsername: resolveColumnValue(row, indexByHeader, identityUsernameAliases),
      identityCompany: resolveColumnValue(row, indexByHeader, identityCompanyAliases),
      identitySsn: resolveColumnValue(row, indexByHeader, identitySsnAliases),
      identityPassportNumber: resolveColumnValue(row, indexByHeader, identityPassportAliases),
      identityLicenseNumber: resolveColumnValue(row, indexByHeader, identityLicenseAliases),
      identityEmail: resolveColumnValue(row, indexByHeader, identityEmailAliases),
      identityPhone: resolveColumnValue(row, indexByHeader, identityPhoneAliases),
      identityAddress1: resolveColumnValue(row, indexByHeader, identityAddress1Aliases),
      identityAddress2: resolveColumnValue(row, indexByHeader, identityAddress2Aliases),
      identityAddress3: resolveColumnValue(row, indexByHeader, identityAddress3Aliases),
      identityCity: resolveColumnValue(row, indexByHeader, identityCityAliases),
      identityState: resolveColumnValue(row, indexByHeader, identityStateAliases),
      identityPostalCode: resolveColumnValue(row, indexByHeader, identityPostalAliases),
      identityCountry: resolveColumnValue(row, indexByHeader, identityCountryAliases),

      sshPublicKey: resolveColumnValue(row, indexByHeader, sshPublicAliases),
      sshPrivateKey: resolveColumnValue(row, indexByHeader, sshPrivateAliases),
      sshFingerprint: resolveColumnValue(row, indexByHeader, sshFingerprintAliases),
      sshFavorite: parseLooseBoolean(resolveColumnValue(row, indexByHeader, sshFavoriteAliases)),
    };

    const parsedRow = buildRowFromFields(flatFields, rowIndex + 2, 'Imported item');
    if (!parsedRow) {
      warnings.push(`Row ${rowIndex + 2}: skipped because all fields are empty.`);
      return;
    }
    parsedRows.push(parsedRow);
  });

  return {
    rows: parsedRows,
    warnings,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseBitwardenJson(text: string): ParseResult {
  try {
    const parsed = JSON.parse(text) as unknown;
    const rootItems = isRecord(parsed) && Array.isArray(parsed.items)
      ? parsed.items
      : Array.isArray(parsed)
        ? parsed
        : [];

    if (!Array.isArray(rootItems) || rootItems.length === 0) {
      return {
        rows: [],
        warnings: ['Bitwarden file has no items array or it is empty.'],
      };
    }

    const rows: ParsedImportRow[] = [];
    const warnings: string[] = [];

    rootItems.forEach((item, index) => {
      if (!isRecord(item)) {
        warnings.push(`Item ${index + 1}: invalid object skipped.`);
        return;
      }

      const type = Number(item.type);
      const loginObject = isRecord(item.login) ? item.login : {};
      const cardObject = isRecord(item.card) ? item.card : {};
      const identityObject = isRecord(item.identity) ? item.identity : {};
      const secureNoteObject = isRecord(item.secureNote) ? item.secureNote : {};

      let url = '';
      const uris = Array.isArray(loginObject.uris) ? loginObject.uris : [];
      for (const uriEntry of uris) {
        if (isRecord(uriEntry) && typeof uriEntry.uri === 'string' && cleanCell(uriEntry.uri)) {
          url = cleanCell(uriEntry.uri);
          break;
        }
      }

      const flatFields: FlatImportFields = {
        typeHint: type === 1 ? 'login' : type === 2 ? 'note' : type === 3 ? 'card' : type === 4 ? 'identity' : '',
        title: cleanCell(typeof item.name === 'string' ? item.name : ''),
        username: cleanCell(String(loginObject.username || '')),
        password: cleanCell(String(loginObject.password || '')),
        url,
        notes: cleanCell(typeof item.notes === 'string' ? item.notes : ''),
        folder: cleanCell(String(item.folder || item.folderId || '')),
        favorite: Boolean(item.favorite),

        cardholderName: cleanCell(String(cardObject.cardholderName || '')),
        cardNumber: cleanCell(String(cardObject.number || '')),
        cardBrand: cleanCell(String(cardObject.brand || '')),
        cardExpMonth: cleanCell(String(cardObject.expMonth || '')),
        cardExpYear: cleanCell(String(cardObject.expYear || '')),
        cardCvv: cleanCell(String(cardObject.code || cardObject.cvv || '')),

        identityTitle: cleanCell(String(identityObject.title || '')),
        identityFirstName: cleanCell(String(identityObject.firstName || '')),
        identityMiddleName: cleanCell(String(identityObject.middleName || '')),
        identityLastName: cleanCell(String(identityObject.lastName || '')),
        identityUsername: cleanCell(String(identityObject.username || '')),
        identityCompany: cleanCell(String(identityObject.company || '')),
        identitySsn: cleanCell(String(identityObject.ssn || '')),
        identityPassportNumber: cleanCell(String(identityObject.passportNumber || '')),
        identityLicenseNumber: cleanCell(String(identityObject.licenseNumber || '')),
        identityEmail: cleanCell(String(identityObject.email || '')),
        identityPhone: cleanCell(String(identityObject.phone || '')),
        identityAddress1: cleanCell(String(identityObject.address1 || '')),
        identityAddress2: cleanCell(String(identityObject.address2 || '')),
        identityAddress3: cleanCell(String(identityObject.address3 || '')),
        identityCity: cleanCell(String(identityObject.city || '')),
        identityState: cleanCell(String(identityObject.state || '')),
        identityPostalCode: cleanCell(String(identityObject.postalCode || '')),
        identityCountry: cleanCell(String(identityObject.country || '')),
      };

      if (type === 2) {
        flatFields.notes = pickFirstNonEmpty([
          cleanCell(String(secureNoteObject.notes || '')),
          flatFields.notes || '',
        ]);
      }

      const parsedRow = buildRowFromFields(flatFields, index + 1, 'Bitwarden item');
      if (!parsedRow) {
        warnings.push(`Item ${index + 1}: empty record skipped.`);
        return;
      }
      rows.push(parsedRow);
    });

    return {
      rows,
      warnings,
    };
  } catch {
    return {
      rows: [],
      warnings: ['Invalid JSON. Please select a valid Bitwarden export file.'],
    };
  }
}

function parseGenericJson(text: string): ParseResult {
  try {
    const parsed = JSON.parse(text) as unknown;
    const root = isRecord(parsed) && Array.isArray(parsed.items)
      ? parsed.items
      : isRecord(parsed) && Array.isArray((parsed as Record<string, unknown>).data)
        ? ((parsed as Record<string, unknown>).data as unknown[])
        : Array.isArray(parsed)
          ? parsed
          : isRecord(parsed)
            ? [parsed]
            : [];

    const rows: ParsedImportRow[] = [];
    const warnings: string[] = [];

    root.forEach((rawItem, index) => {
      if (!isRecord(rawItem)) return;
      const login = isRecord(rawItem.login) ? rawItem.login : rawItem;
      const card = isRecord(rawItem.card) ? rawItem.card : {};
      const identity = isRecord(rawItem.identity) ? rawItem.identity : {};
      const ssh = isRecord(rawItem.ssh) ? rawItem.ssh : {};
      const secureNote = isRecord(rawItem.secureNote) ? rawItem.secureNote : {};
      const typeHint = pickFirstNonEmpty([
        cleanCell(String(rawItem.type || '')),
        cleanCell(String(rawItem.itemType || '')),
        cleanCell(String(rawItem.kind || '')),
        cleanCell(String(rawItem.category || '')),
      ]);

      let url = pickFirstNonEmpty([
        cleanCell(String(login.url || '')),
        cleanCell(String(login.uri || '')),
        cleanCell(String(login.website || '')),
        cleanCell(String(login.address || '')),
        cleanCell(String(rawItem.url || '')),
      ]);
      if (!url && Array.isArray(login.uris)) {
        for (const uriEntry of login.uris) {
          if (isRecord(uriEntry) && typeof uriEntry.uri === 'string' && cleanCell(uriEntry.uri)) {
            url = cleanCell(uriEntry.uri);
            break;
          }
        }
      }

      const flatFields: FlatImportFields = {
        typeHint,
        title: pickFirstNonEmpty([
          cleanCell(String(rawItem.name || '')),
          cleanCell(String(rawItem.title || '')),
          cleanCell(String(rawItem.site || '')),
          cleanCell(String(rawItem.label || '')),
        ]),
        username: pickFirstNonEmpty([
          cleanCell(String(login.username || '')),
          cleanCell(String(login.user || '')),
          cleanCell(String(login.email || '')),
          cleanCell(String(rawItem.username || '')),
        ]),
        password: pickFirstNonEmpty([
          cleanCell(String(login.password || '')),
          cleanCell(String(login.pass || '')),
          cleanCell(String(login.secret || '')),
          cleanCell(String(rawItem.password || '')),
        ]),
        url,
        notes: pickFirstNonEmpty([
          cleanCell(String(rawItem.notes || '')),
          cleanCell(String(login.notes || '')),
          cleanCell(String(rawItem.note || '')),
          cleanCell(String(secureNote.notes || '')),
        ]),
        folder: pickFirstNonEmpty([
          cleanCell(String(rawItem.folder || '')),
          cleanCell(String(rawItem.group || '')),
          cleanCell(String(rawItem.collection || '')),
        ]),
        favorite: parseLooseBoolean(rawItem.favorite),

        cardholderName: pickFirstNonEmpty([
          cleanCell(String(card.cardholderName || '')),
          cleanCell(String(card.nameOnCard || '')),
        ]),
        cardNumber: pickFirstNonEmpty([
          cleanCell(String(card.number || '')),
          cleanCell(String(card.cardNumber || '')),
        ]),
        cardBrand: pickFirstNonEmpty([
          cleanCell(String(card.brand || '')),
          cleanCell(String(card.type || '')),
        ]),
        cardExpMonth: pickFirstNonEmpty([
          cleanCell(String(card.expMonth || '')),
          cleanCell(String(card.expiryMonth || '')),
        ]),
        cardExpYear: pickFirstNonEmpty([
          cleanCell(String(card.expYear || '')),
          cleanCell(String(card.expiryYear || '')),
        ]),
        cardCvv: pickFirstNonEmpty([
          cleanCell(String(card.cvv || '')),
          cleanCell(String(card.code || '')),
        ]),

        identityTitle: cleanCell(String(identity.title || '')),
        identityFirstName: cleanCell(String(identity.firstName || '')),
        identityMiddleName: cleanCell(String(identity.middleName || '')),
        identityLastName: cleanCell(String(identity.lastName || '')),
        identityUsername: cleanCell(String(identity.username || '')),
        identityCompany: cleanCell(String(identity.company || '')),
        identitySsn: cleanCell(String(identity.ssn || '')),
        identityPassportNumber: cleanCell(String(identity.passportNumber || '')),
        identityLicenseNumber: cleanCell(String(identity.licenseNumber || '')),
        identityEmail: cleanCell(String(identity.email || '')),
        identityPhone: cleanCell(String(identity.phone || '')),
        identityAddress1: cleanCell(String(identity.address1 || '')),
        identityAddress2: cleanCell(String(identity.address2 || '')),
        identityAddress3: cleanCell(String(identity.address3 || '')),
        identityCity: cleanCell(String(identity.city || '')),
        identityState: cleanCell(String(identity.state || '')),
        identityPostalCode: cleanCell(String(identity.postalCode || '')),
        identityCountry: cleanCell(String(identity.country || '')),

        sshPublicKey: pickFirstNonEmpty([
          cleanCell(String(ssh.publicKey || '')),
          cleanCell(String(rawItem.publicKey || '')),
        ]),
        sshPrivateKey: pickFirstNonEmpty([
          cleanCell(String(ssh.privateKey || '')),
          cleanCell(String(rawItem.privateKey || '')),
        ]),
        sshFingerprint: pickFirstNonEmpty([
          cleanCell(String(ssh.fingerprint || '')),
          cleanCell(String(rawItem.fingerprint || '')),
        ]),
        sshFavorite: parseLooseBoolean(ssh.favorite),
      };

      const parsedRow = buildRowFromFields(flatFields, index + 1, 'Imported item');
      if (!parsedRow) return;
      rows.push(parsedRow);
    });

    return {
      rows,
      warnings,
    };
  } catch {
    return {
      rows: [],
      warnings: ['Invalid JSON structure.'],
    };
  }
}

function stripHtmlTags(text: string): string {
  return String(text || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|tr|li|br|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseKeyValueText(text: string): ParseResult {
  const normalized = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.trim()) {
    return { rows: [], warnings: ['File is empty.'] };
  }

  if (normalized.includes(',') && normalized.includes('\n')) {
    const csvRows = mapCsvRowsToImport(parseCsv(normalized), 'generic');
    if (csvRows.rows.length > 0) {
      return csvRows;
    }
  }

  const blocks = normalized.split(/\n\s*\n/g).map((block) => block.trim()).filter(Boolean);
  const rows: ParsedImportRow[] = [];
  const warnings: string[] = [];

  blocks.forEach((block, index) => {
    const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
    const fields = new Map<string, string>();
    lines.forEach((line) => {
      const match = line.match(/^([a-zA-Z0-9 _-]{2,40})\s*[:=]\s*(.+)$/);
      if (!match) return;
      fields.set(normalizeHeader(match[1]), cleanCell(match[2]));
    });
    const flatFields: FlatImportFields = {
      typeHint: pickFirstNonEmpty([fields.get('type') || '', fields.get('item type') || '', fields.get('category') || '']),
      title: pickFirstNonEmpty([fields.get('title') || '', fields.get('name') || '', fields.get('site') || '']),
      username: pickFirstNonEmpty([fields.get('username') || '', fields.get('user') || '', fields.get('email') || '', fields.get('login') || '']),
      password: pickFirstNonEmpty([fields.get('password') || '', fields.get('pass') || '', fields.get('secret') || '']),
      url: pickFirstNonEmpty([fields.get('url') || '', fields.get('website') || '', fields.get('uri') || '', fields.get('address') || '']),
      notes: pickFirstNonEmpty([fields.get('notes') || '', fields.get('note') || '', fields.get('comments') || '', lines.length <= 3 ? '' : lines.join(' | ')]),
      folder: pickFirstNonEmpty([fields.get('folder') || '', fields.get('group') || '']),
      favorite: parseLooseBoolean(pickFirstNonEmpty([fields.get('favorite') || '', fields.get('starred') || ''])),

      cardholderName: pickFirstNonEmpty([fields.get('cardholder') || '', fields.get('cardholder name') || '', fields.get('name on card') || '']),
      cardNumber: pickFirstNonEmpty([fields.get('card number') || '', fields.get('number') || '', fields.get('credit card number') || '']),
      cardBrand: pickFirstNonEmpty([fields.get('brand') || '', fields.get('card brand') || '', fields.get('card type') || '']),
      cardExpMonth: pickFirstNonEmpty([fields.get('exp month') || '', fields.get('expiry month') || '', fields.get('expiration month') || '']),
      cardExpYear: pickFirstNonEmpty([fields.get('exp year') || '', fields.get('expiry year') || '', fields.get('expiration year') || '']),
      cardCvv: pickFirstNonEmpty([fields.get('cvv') || '', fields.get('cvc') || '', fields.get('security code') || '']),

      identityTitle: pickFirstNonEmpty([fields.get('identity title') || '', fields.get('title field') || '']),
      identityFirstName: pickFirstNonEmpty([fields.get('first name') || '', fields.get('firstname') || '']),
      identityMiddleName: pickFirstNonEmpty([fields.get('middle name') || '', fields.get('middlename') || '']),
      identityLastName: pickFirstNonEmpty([fields.get('last name') || '', fields.get('lastname') || '', fields.get('surname') || '']),
      identityUsername: pickFirstNonEmpty([fields.get('identity username') || '', fields.get('profile username') || '']),
      identityCompany: pickFirstNonEmpty([fields.get('company') || '', fields.get('organization') || '']),
      identitySsn: pickFirstNonEmpty([fields.get('ssn') || '', fields.get('social security number') || '', fields.get('national id') || '']),
      identityPassportNumber: pickFirstNonEmpty([fields.get('passport') || '', fields.get('passport number') || '']),
      identityLicenseNumber: pickFirstNonEmpty([fields.get('license') || '', fields.get('driver license') || '', fields.get('licence') || '']),
      identityEmail: pickFirstNonEmpty([fields.get('identity email') || '', fields.get('contact email') || '']),
      identityPhone: pickFirstNonEmpty([fields.get('phone') || '', fields.get('mobile') || '', fields.get('telephone') || '']),
      identityAddress1: pickFirstNonEmpty([fields.get('address1') || '', fields.get('address line 1') || '', fields.get('street') || '']),
      identityAddress2: pickFirstNonEmpty([fields.get('address2') || '', fields.get('address line 2') || '', fields.get('street2') || '']),
      identityAddress3: pickFirstNonEmpty([fields.get('address3') || '', fields.get('address line 3') || '', fields.get('street3') || '']),
      identityCity: pickFirstNonEmpty([fields.get('city') || '', fields.get('town') || '']),
      identityState: pickFirstNonEmpty([fields.get('state') || '', fields.get('province') || '', fields.get('region') || '']),
      identityPostalCode: pickFirstNonEmpty([fields.get('postal code') || '', fields.get('postcode') || '', fields.get('zip') || '', fields.get('zip code') || '']),
      identityCountry: fields.get('country') || '',

      sshPublicKey: pickFirstNonEmpty([fields.get('public key') || '', fields.get('ssh public key') || '']),
      sshPrivateKey: pickFirstNonEmpty([fields.get('private key') || '', fields.get('ssh private key') || '']),
      sshFingerprint: pickFirstNonEmpty([fields.get('fingerprint') || '', fields.get('ssh fingerprint') || '']),
      sshFavorite: parseLooseBoolean(pickFirstNonEmpty([fields.get('ssh favorite') || '', fields.get('ssh favourite') || ''])),
    };

    const parsedRow = buildRowFromFields(flatFields, index + 1, 'Imported item');
    if (!parsedRow) return;
    rows.push(parsedRow);
  });

  if (rows.length === 0) {
    warnings.push('No structured credentials found in text file.');
  }

  return { rows, warnings };
}

function parseXmlText(text: string): ParseResult {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) {
      return { rows: [], warnings: ['Invalid XML format.'] };
    }

    const candidateNodes = Array.from(doc.querySelectorAll('entry,item,record,credential,login,row,account'));
    const rows: ParsedImportRow[] = [];
    const warnings: string[] = [];

    const getField = (node: Element, aliases: string[]): string => {
      for (const alias of aliases) {
        const found = node.querySelector(alias);
        if (found?.textContent) {
          const value = cleanCell(found.textContent);
          if (value) return value;
        }
      }
      return '';
    };

    candidateNodes.forEach((node, index) => {
      const flatFields: FlatImportFields = {
        typeHint: getField(node, ['type', 'kind', 'category', 'itemType']),
        title: getField(node, ['title', 'name', 'site', 'label', 'account']),
        username: getField(node, ['username', 'user', 'email', 'login']),
        password: getField(node, ['password', 'pass', 'secret']),
        url: getField(node, ['url', 'website', 'uri', 'address', 'host']),
        notes: getField(node, ['notes', 'note', 'comments', 'memo']),
        folder: getField(node, ['folder', 'group', 'collection']),
        favorite: parseLooseBoolean(getField(node, ['favorite', 'starred'])),

        cardholderName: getField(node, ['cardholder', 'cardholderName', 'nameOnCard']),
        cardNumber: getField(node, ['cardNumber', 'number', 'creditCardNumber']),
        cardBrand: getField(node, ['brand', 'cardBrand', 'network']),
        cardExpMonth: getField(node, ['expMonth', 'expiryMonth', 'expirationMonth']),
        cardExpYear: getField(node, ['expYear', 'expiryYear', 'expirationYear']),
        cardCvv: getField(node, ['cvv', 'cvc', 'securityCode']),

        identityTitle: getField(node, ['identityTitle', 'titleField', 'honorific']),
        identityFirstName: getField(node, ['firstName', 'firstname']),
        identityMiddleName: getField(node, ['middleName', 'middlename']),
        identityLastName: getField(node, ['lastName', 'lastname', 'surname']),
        identityUsername: getField(node, ['identityUsername', 'profileUsername']),
        identityCompany: getField(node, ['company', 'organization']),
        identitySsn: getField(node, ['ssn', 'socialSecurityNumber', 'nationalId']),
        identityPassportNumber: getField(node, ['passport', 'passportNumber']),
        identityLicenseNumber: getField(node, ['license', 'driverLicense', 'licence']),
        identityEmail: getField(node, ['identityEmail', 'contactEmail']),
        identityPhone: getField(node, ['phone', 'mobile', 'telephone']),
        identityAddress1: getField(node, ['address1', 'addressLine1', 'street']),
        identityAddress2: getField(node, ['address2', 'addressLine2', 'street2']),
        identityAddress3: getField(node, ['address3', 'addressLine3', 'street3']),
        identityCity: getField(node, ['city', 'town']),
        identityState: getField(node, ['state', 'province', 'region']),
        identityPostalCode: getField(node, ['postalCode', 'postcode', 'zip', 'zipCode']),
        identityCountry: getField(node, ['country']),

        sshPublicKey: getField(node, ['publicKey', 'sshPublicKey']),
        sshPrivateKey: getField(node, ['privateKey', 'sshPrivateKey']),
        sshFingerprint: getField(node, ['fingerprint', 'sshFingerprint']),
        sshFavorite: parseLooseBoolean(getField(node, ['sshFavorite'])),
      };

      const parsedRow = buildRowFromFields(flatFields, index + 1, 'Imported item');
      if (!parsedRow) return;
      rows.push(parsedRow);
    });

    if (rows.length === 0) {
      warnings.push('No credential nodes found in XML.');
    }

    return { rows, warnings };
  } catch {
    return { rows: [], warnings: ['Unable to parse XML content.'] };
  }
}

function parseJsonLines(text: string): unknown[] {
  const lines = String(text || '').split(/\r?\n/);
  const parsed: unknown[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) continue;
    try {
      parsed.push(JSON.parse(trimmed));
    } catch {
      // ignore non-json lines
    }
  }
  return parsed;
}

function extractValueFromFieldObject(field: unknown): { key: string; value: string } | null {
  if (!isRecord(field)) return null;
  const key = pickFirstNonEmpty([
    cleanCell(String(field.designation || '')),
    cleanCell(String(field.name || '')),
    cleanCell(String(field.label || '')),
    cleanCell(String(field.id || '')),
    cleanCell(String(field.type || '')),
  ]).toLowerCase();
  const value = pickFirstNonEmpty([
    cleanCell(String(field.value || '')),
    cleanCell(String(field.v || '')),
    cleanCell(String(field.data || '')),
    cleanCell(String(field.text || '')),
  ]);
  if (!key && !value) return null;
  return { key, value };
}

function parseOnePassword1Pif(text: string): ParseResult {
  const rows: ParsedImportRow[] = [];
  const warnings: string[] = [];
  const entries = parseJsonLines(text);

  if (entries.length === 0) {
    warnings.push('1PIF format could not be parsed. No JSON-line records found.');
    return { rows, warnings };
  }

  entries.forEach((entry, index) => {
    if (!isRecord(entry)) return;

    const secureContents = isRecord(entry.secureContents) ? entry.secureContents : {};
    const details = isRecord(entry.details) ? entry.details : {};
    const combinedRoot: Record<string, unknown> = {
      ...entry,
      ...secureContents,
      ...details,
    };

    const title = pickFirstNonEmpty([
      cleanCell(String(entry.title || '')),
      cleanCell(String(combinedRoot.title || '')),
      cleanCell(String(combinedRoot.location || '')),
      cleanCell(String((isRecord(combinedRoot.overview) ? combinedRoot.overview.title : '') || '')),
    ]);

    const fieldBuckets: unknown[] = [];
    if (Array.isArray(combinedRoot.fields)) fieldBuckets.push(...combinedRoot.fields);
    if (Array.isArray(secureContents.fields)) fieldBuckets.push(...secureContents.fields);
    if (Array.isArray(details.fields)) fieldBuckets.push(...details.fields);
    if (Array.isArray(entry.sections)) {
      (entry.sections as unknown[]).forEach((section) => {
        if (isRecord(section) && Array.isArray(section.fields)) {
          fieldBuckets.push(...section.fields);
        }
      });
    }

    const extractedFields = new Map<string, string>();
    for (const rawField of fieldBuckets) {
      const field = extractValueFromFieldObject(rawField);
      if (!field) continue;
      if (field.key && field.value && !extractedFields.has(field.key)) {
        extractedFields.set(field.key, field.value);
      }
    }

    const findFieldValue = (patterns: RegExp[]): string => {
      for (const [key, value] of extractedFields.entries()) {
        if (!cleanCell(value)) continue;
        if (patterns.some((pattern) => pattern.test(key))) {
          return cleanCell(value);
        }
      }
      return '';
    };

    let url = pickFirstNonEmpty([
      cleanCell(String(combinedRoot.location || '')),
      cleanCell(String(combinedRoot.url || '')),
      cleanCell(String(combinedRoot.website || '')),
    ]);

    if (!url && Array.isArray(combinedRoot.urls)) {
      for (const urlEntry of combinedRoot.urls as unknown[]) {
        if (typeof urlEntry === 'string' && cleanCell(urlEntry)) {
          url = cleanCell(urlEntry);
          break;
        }
        if (isRecord(urlEntry)) {
          const candidate = pickFirstNonEmpty([
            cleanCell(String(urlEntry.url || '')),
            cleanCell(String(urlEntry.href || '')),
            cleanCell(String(urlEntry.location || '')),
          ]);
          if (candidate) {
            url = candidate;
            break;
          }
        }
      }
    }

    const notes = pickFirstNonEmpty([
      cleanCell(String(combinedRoot.notesPlain || '')),
      cleanCell(String(combinedRoot.notes || '')),
      cleanCell(String(combinedRoot.note || '')),
    ]);

    const flatFields: FlatImportFields = {
      typeHint: pickFirstNonEmpty([
        cleanCell(String(entry.typeName || '')),
        cleanCell(String(combinedRoot.category || '')),
        cleanCell(String(combinedRoot.type || '')),
      ]),
      title: pickFirstNonEmpty([title, deriveTitleFromUrl(url), `1Password item #${index + 1}`]),
      username: pickFirstNonEmpty([
        cleanCell(String(combinedRoot.username || '')),
        cleanCell(String(combinedRoot.email || '')),
        cleanCell(String(combinedRoot.login || '')),
        findFieldValue([/(^| )(username|user|email|login)( |$)/]),
      ]),
      password: pickFirstNonEmpty([
        cleanCell(String(combinedRoot.password || '')),
        cleanCell(String(combinedRoot.secret || '')),
        findFieldValue([/(^| )(password|pass|secret)( |$)/]),
      ]),
      url,
      notes,
      folder: pickFirstNonEmpty([
        cleanCell(String(combinedRoot.folder || '')),
        cleanCell(String(combinedRoot.vault || '')),
      ]),
      favorite: parseLooseBoolean(combinedRoot.favorite),

      cardholderName: findFieldValue([/cardholder/, /name on card/]),
      cardNumber: findFieldValue([/card number/, /credit card number/, /number$/]),
      cardBrand: findFieldValue([/brand/, /network/, /card type/]),
      cardExpMonth: findFieldValue([/exp.*month/, /expiry.*month/, /expiration.*month/]),
      cardExpYear: findFieldValue([/exp.*year/, /expiry.*year/, /expiration.*year/]),
      cardCvv: findFieldValue([/\bcvv\b/, /\bcvc\b/, /security code/]),

      identityTitle: findFieldValue([/^title$/, /honorific/, /identity title/]),
      identityFirstName: findFieldValue([/first name/, /firstname/, /given name/]),
      identityMiddleName: findFieldValue([/middle name/, /middlename/]),
      identityLastName: findFieldValue([/last name/, /lastname/, /surname/, /family name/]),
      identityUsername: findFieldValue([/identity username/, /profile username/]),
      identityCompany: findFieldValue([/company/, /organization/, /organisation/]),
      identitySsn: findFieldValue([/\bssn\b/, /social security/, /national id/]),
      identityPassportNumber: findFieldValue([/passport/]),
      identityLicenseNumber: findFieldValue([/license/, /licence/, /driver/]),
      identityEmail: findFieldValue([/identity email/, /contact email/]),
      identityPhone: findFieldValue([/\bphone\b/, /mobile/, /telephone/]),
      identityAddress1: findFieldValue([/address1/, /address line 1/, /^street$/]),
      identityAddress2: findFieldValue([/address2/, /address line 2/, /^street2$/]),
      identityAddress3: findFieldValue([/address3/, /address line 3/, /^street3$/]),
      identityCity: findFieldValue([/^city$/, /town/]),
      identityState: findFieldValue([/^state$/, /province/, /region/]),
      identityPostalCode: findFieldValue([/postal/, /postcode/, /zip/]),
      identityCountry: findFieldValue([/^country$/]),

      sshPublicKey: findFieldValue([/public key/, /ssh public key/]),
      sshPrivateKey: findFieldValue([/private key/, /ssh private key/]),
      sshFingerprint: findFieldValue([/fingerprint/, /ssh fingerprint/]),
      sshFavorite: parseLooseBoolean(findFieldValue([/ssh favorite/, /ssh favourite/])),
    };

    const parsedRow = buildRowFromFields(flatFields, index + 1, '1Password item');
    if (!parsedRow) return;
    rows.push(parsedRow);
  });

  if (rows.length === 0) {
    warnings.push('1PIF parsed but no records could be mapped.');
  }

  return { rows, warnings };
}

type ZipEntryMeta = {
  fileName: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
};

function getUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function getUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset]) |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  ) >>> 0;
}

function findEndOfCentralDirectory(bytes: Uint8Array): number {
  const minOffset = Math.max(0, bytes.length - 0xffff - 22);
  for (let index = bytes.length - 22; index >= minOffset; index -= 1) {
    if (
      bytes[index] === 0x50 &&
      bytes[index + 1] === 0x4b &&
      bytes[index + 2] === 0x05 &&
      bytes[index + 3] === 0x06
    ) {
      return index;
    }
  }
  return -1;
}

function parseZipCentralDirectory(bytes: Uint8Array): ZipEntryMeta[] {
  const eocdOffset = findEndOfCentralDirectory(bytes);
  if (eocdOffset < 0) {
    throw new Error('EOCD not found');
  }

  const totalEntries = getUint16LE(bytes, eocdOffset + 10);
  const centralDirectoryOffset = getUint32LE(bytes, eocdOffset + 16);
  const entries: ZipEntryMeta[] = [];

  let offset = centralDirectoryOffset;
  for (let index = 0; index < totalEntries; index += 1) {
    if (
      bytes[offset] !== 0x50 ||
      bytes[offset + 1] !== 0x4b ||
      bytes[offset + 2] !== 0x01 ||
      bytes[offset + 3] !== 0x02
    ) {
      break;
    }

    const compressionMethod = getUint16LE(bytes, offset + 10);
    const compressedSize = getUint32LE(bytes, offset + 20);
    const uncompressedSize = getUint32LE(bytes, offset + 24);
    const fileNameLength = getUint16LE(bytes, offset + 28);
    const extraLength = getUint16LE(bytes, offset + 30);
    const commentLength = getUint16LE(bytes, offset + 32);
    const localHeaderOffset = getUint32LE(bytes, offset + 42);
    const fileNameBytes = bytes.slice(offset + 46, offset + 46 + fileNameLength);
    const fileName = new TextDecoder().decode(fileNameBytes);

    entries.push({
      fileName,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });

    offset += 46 + fileNameLength + extraLength + commentLength;
  }

  return entries;
}

function extractZipEntryCompressedData(bytes: Uint8Array, entry: ZipEntryMeta): Uint8Array {
  const local = entry.localHeaderOffset;
  if (
    bytes[local] !== 0x50 ||
    bytes[local + 1] !== 0x4b ||
    bytes[local + 2] !== 0x03 ||
    bytes[local + 3] !== 0x04
  ) {
    throw new Error(`Invalid local file header for ${entry.fileName}`);
  }

  const localFileNameLength = getUint16LE(bytes, local + 26);
  const localExtraLength = getUint16LE(bytes, local + 28);
  const dataOffset = local + 30 + localFileNameLength + localExtraLength;
  return bytes.slice(dataOffset, dataOffset + entry.compressedSize);
}

async function inflateDeflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Deflate decompression is not available in this browser.');
  }

  const stream = new Blob([toArrayBuffer(compressed)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const decompressed = await new Response(stream).arrayBuffer();
  return new Uint8Array(decompressed);
}

function extensionFromFileName(fileName: string): string {
  const lower = fileName.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot < 0) return '';
  return lower.slice(dot + 1);
}

function isSupportedTextEntry(fileName: string): boolean {
  const ext = extensionFromFileName(fileName);
  return ['json', 'csv', 'txt', 'xml', 'html', 'htm', '1pif'].includes(ext);
}

async function extractTextEntriesFromZip(file: File): Promise<Array<{ name: string; text: string }>> {
  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const entries = parseZipCentralDirectory(bytes);
  const textEntries: Array<{ name: string; text: string }> = [];

  for (const entry of entries) {
    if (entry.fileName.endsWith('/')) continue;
    if (!isSupportedTextEntry(entry.fileName)) continue;

    const compressed = extractZipEntryCompressedData(bytes, entry);
    let rawBytes: Uint8Array;

    if (entry.compressionMethod === 0) {
      rawBytes = compressed;
    } else if (entry.compressionMethod === 8) {
      rawBytes = await inflateDeflateRaw(compressed);
    } else {
      continue;
    }

    if (entry.uncompressedSize > 0 && rawBytes.length !== entry.uncompressedSize) {
      // Continue even if size mismatch; some zip writers are inconsistent.
    }

    const text = new TextDecoder('utf-8').decode(rawBytes);
    textEntries.push({ name: entry.fileName, text });
  }

  return textEntries;
}

function mergeParseResults(parts: ParseResult[]): ParseResult {
  const rows: ParsedImportRow[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();

  parts.forEach((part) => {
    warnings.push(...part.warnings);
    part.rows.forEach((row) => {
      const fingerprint = [
        row.title.toLowerCase(),
        row.username.toLowerCase(),
        row.password.toLowerCase(),
        row.url.toLowerCase(),
      ].join('|');
      if (seen.has(fingerprint)) return;
      seen.add(fingerprint);
      rows.push(row);
    });
  });

  return { rows, warnings };
}

async function parseImportFile(
  file: File,
  format: ImportFormat,
  fileFormat: SourceFileFormat,
): Promise<ParseResult> {
  if (fileFormat === 'fsk') {
    try {
      const text = await file.text();
      const parsed = parseKeyValueText(text);
      if (parsed.rows.length > 0) {
        parsed.warnings.unshift('FSK imported via best-effort text parser.');
        return parsed;
      }
      return {
        rows: [],
        warnings: ['FSK package could not be parsed automatically. Export CSV/JSON/XML/TXT from source app and retry.'],
      };
    } catch {
      return {
        rows: [],
        warnings: ['FSK package could not be parsed automatically. Export CSV/JSON/XML/TXT from source app and retry.'],
      };
    }
  }

  if (fileFormat === 'zip' || fileFormat === '1pux') {
    try {
      const textEntries = await extractTextEntriesFromZip(file);
      if (textEntries.length === 0) {
        return {
          rows: [],
          warnings: ['ZIP package has no supported text export files (.json/.csv/.xml/.txt/.html/.1pif).'],
        };
      }

      const parsedParts: ParseResult[] = [];
      for (const entry of textEntries) {
        const ext = extensionFromFileName(entry.name);
        if (ext === 'json') {
          if (format === 'bitwarden') {
            parsedParts.push(parseBitwardenJson(entry.text));
          } else if (format === 'onepassword') {
            parsedParts.push(parseGenericJson(entry.text));
          } else {
            parsedParts.push(parseGenericJson(entry.text));
          }
          continue;
        }
        if (ext === 'csv') {
          parsedParts.push(mapCsvRowsToImport(parseCsv(entry.text), format));
          continue;
        }
        if (ext === 'xml') {
          parsedParts.push(parseXmlText(entry.text));
          continue;
        }
        if (ext === 'html' || ext === 'htm') {
          parsedParts.push(parseKeyValueText(stripHtmlTags(entry.text)));
          continue;
        }
        if (ext === '1pif') {
          parsedParts.push(parseOnePassword1Pif(entry.text));
          continue;
        }
        parsedParts.push(parseKeyValueText(entry.text));
      }

      const merged = mergeParseResults(parsedParts);
      if (merged.rows.length === 0) {
        merged.warnings.unshift('ZIP parsed but no login rows could be mapped.');
      }
      return merged;
    } catch {
      return {
        rows: [],
        warnings: ['Unable to parse ZIP package. Export JSON/CSV/XML/TXT from source app and retry.'],
      };
    }
  }

  const content = await file.text();

  if (fileFormat === '1pif') {
    return parseOnePassword1Pif(content);
  }

  if (fileFormat === 'csv') {
    return mapCsvRowsToImport(parseCsv(content), format);
  }

  if (fileFormat === 'json') {
    if (format === 'bitwarden') {
      return parseBitwardenJson(content);
    }
    if (format === 'onepassword') {
      const parsed = parseGenericJson(content);
      parsed.warnings.unshift('1Password JSON imported via generic parser.');
      return parsed;
    }
    return parseGenericJson(content);
  }

  if (fileFormat === 'xml') {
    return parseXmlText(content);
  }

  if (fileFormat === 'html') {
    return parseKeyValueText(stripHtmlTags(content));
  }

  return parseKeyValueText(content);
}

function escapeCsvCell(value: string): string {
  const safe = String(value || '');
  if (safe.includes('"') || safe.includes(',') || safe.includes('\n')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function buildCsvExport(
  items: DecryptedVaultItem[],
  includeNotes: boolean,
  exportedAt: string,
  exportWatermark: string,
): string {
  const headers = ['title', 'username', 'password', 'url', 'notes', 'itemType', 'createdAt', 'updatedAt', 'exportedAt', 'exportWatermark'];
  const rows = items.map((item) => [
    item.title,
    item.username,
    item.password,
    item.url,
    includeNotes ? item.notes : '',
    item.itemType,
    item.createdAt,
    item.updatedAt,
    exportedAt,
    exportWatermark,
  ]);

  return [
    headers.join(','),
    ...rows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(',')),
  ].join('\n');
}

function downloadTextFile(
  filename: string,
  content: string,
  mimeType: string,
  options?: { expiresInMs?: number },
) {
  const requestedExpiry = Number(options?.expiresInMs);
  const expiresInMs = Number.isFinite(requestedExpiry)
    ? Math.max(1000, Math.min(10 * 60 * 1000, requestedExpiry))
    : EXPORT_DOWNLOAD_BLOB_TTL_MS;
  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  let revoked = false;
  const revokeObjectUrl = () => {
    if (revoked) return;
    revoked = true;
    URL.revokeObjectURL(objectUrl);
  };
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(revokeObjectUrl, expiresInMs);
}

async function encryptExportPayload(plainText: string, passphrase: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const profile = {
    memoryKib: 32 * 1024,
    iterations: 2,
    parallelism: 1,
  };

  const keyBytes = await argon2idAsync(passphrase, salt, {
    t: profile.iterations,
    m: profile.memoryKib,
    p: profile.parallelism,
    dkLen: 32,
    maxmem: 2 ** 32 - 1,
    asyncTick: 10,
    version: 0x13,
  });

  const key = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );

  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    new TextEncoder().encode(plainText),
  );

  return {
    format: 'zerokey-encrypted-export',
    version: 1,
    algorithm: 'aes-256-gcm',
    kdf: {
      name: 'argon2id',
      memoryKib: profile.memoryKib,
      iterations: profile.iterations,
      parallelism: profile.parallelism,
      salt: toBase64(salt),
    },
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encrypted)),
    createdAt: new Date().toISOString(),
  };
}

function getStatusClass(status: TransmissionStatus): string {
  if (status === 'success') return 'text-emerald-300 border-emerald-500/20 bg-emerald-500/10';
  if (status === 'warning') return 'text-amber-300 border-amber-500/20 bg-amber-500/10';
  if (status === 'error') return 'text-rose-300 border-rose-500/20 bg-rose-500/10';
  return 'text-cyan-300 border-cyan-500/20 bg-cyan-500/10';
}

function getSourceConfig(sourceId: ImportSourceId): ImportSourceConfig {
  return IMPORT_SOURCES.find((source) => source.id === sourceId) ?? IMPORT_SOURCES[0];
}

function resolveParserFormat(sourceId: ImportSourceId, fileFormat: SourceFileFormat): ImportFormat {
  const source = getSourceConfig(sourceId);
  const direct = source.parserByFormat[fileFormat];
  if (direct) return direct;
  const fallbackType = source.formats[0];
  const fallback = source.parserByFormat[fallbackType];
  return fallback || 'generic';
}

function getAcceptedFileExtensions(fileFormat: SourceFileFormat): string {
  if (fileFormat === 'json') return '.json,application/json,text/json';
  if (fileFormat === 'xml') return '.xml,text/xml,application/xml';
  if (fileFormat === 'txt') return '.txt,text/plain';
  if (fileFormat === 'html') return '.html,.htm,text/html';
  if (fileFormat === 'zip') return '.zip,application/zip';
  if (fileFormat === 'fsk') return '.fsk,application/octet-stream';
  if (fileFormat === '1pif') return '.1pif,text/plain';
  if (fileFormat === '1pux') return '.1pux,.zip,application/zip';
  return '.csv,text/csv';
}

function isLikelyValidForFormat(file: File, fileFormat: SourceFileFormat): boolean {
  const lower = file.name.toLowerCase();
  if (fileFormat === 'json') return lower.endsWith('.json');
  if (fileFormat === 'xml') return lower.endsWith('.xml');
  if (fileFormat === 'txt') return lower.endsWith('.txt');
  if (fileFormat === 'html') return lower.endsWith('.html') || lower.endsWith('.htm');
  if (fileFormat === 'zip') return lower.endsWith('.zip');
  if (fileFormat === 'fsk') return lower.endsWith('.fsk');
  if (fileFormat === '1pif') return lower.endsWith('.1pif');
  if (fileFormat === '1pux') return lower.endsWith('.1pux') || lower.endsWith('.zip');
  return lower.endsWith('.csv');
}

export default function ImportExport() {
  const { isUnlocked, getItemEncryptor, decryptItemSecret } = useVaultKey();

  const normalizeItemEncVersion = (value: unknown): number => (
    Number.isInteger(value) && Number(value) > 0 ? Number(value) : 1
  );

  const buildItemFieldAad = (params: {
    itemId: string;
    itemType: string;
    fieldName: string;
    itemEncVersion: number;
  }): string | null => {
    const safeItemId = String(params.itemId || '').trim();
    if (!safeItemId) return null;
    const safeVersion = normalizeItemEncVersion(params.itemEncVersion);
    if (safeVersion < 2) return null;
    return buildVaultFieldAad({
      vaultId: PERSONAL_VAULT_BINDING_ID,
      itemId: safeItemId,
      itemType: String(params.itemType || 'login') || 'login',
      fieldName: params.fieldName,
      encryptionVersion: safeVersion,
    });
  };

  const createFieldEncryptor = (
    encryptor: Awaited<ReturnType<typeof getItemEncryptor>>,
    itemId: string,
    itemType: string,
  ) => (fieldName: string, value: string) => (
    encryptor.encrypt(
      value,
      buildItemFieldAad({
        itemId,
        itemType,
        fieldName,
        itemEncVersion: encryptor.itemEncVersion,
      }),
    )
  );

  const sanitizeFolderValue = (value: string): string => {
    const safeFolder = cleanCell(String(value || ''));
    if (!safeFolder || safeFolder.toLowerCase() === 'nofolder') return '';
    return safeFolder;
  };

  const encryptFolderValueForPayload = async (
    folderValue: string,
    encryptField: ReturnType<typeof createFieldEncryptor>,
  ): Promise<string | null> => {
    const safeFolder = sanitizeFolderValue(folderValue);
    if (!safeFolder) return null;
    const encryptedFolder = await encryptField('folderEncrypted', safeFolder);
    return encodeVaultFolderEnvelope(encryptedFolder.ciphertext, encryptedFolder.nonce);
  };

  const generateVaultItemId = (): string => {
    if (typeof crypto?.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (entry) => entry.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };

  const [importSource, setImportSource] = useState<ImportSourceId>('bitwarden');
  const [importFileFormat, setImportFileFormat] = useState<SourceFileFormat>('json');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewRows, setPreviewRows] = useState<ParsedImportRow[]>([]);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [isParsing, setIsParsing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  const [exportFormat, setExportFormat] = useState<ExportFormat>('json');
  const [includeNotes, setIncludeNotes] = useState(true);
  const [encryptionPassphrase, setEncryptionPassphrase] = useState('');
  const [plainExportAcknowledged, setPlainExportAcknowledged] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [lastExportCount, setLastExportCount] = useState(0);
  const [stepUpChallenge, setStepUpChallenge] = useState<StepUpChallenge | null>(null);
  const [stepUpCode, setStepUpCode] = useState('');
  const [stepUpRecoveryCode, setStepUpRecoveryCode] = useState('');
  const [useStepUpRecovery, setUseStepUpRecovery] = useState(false);
  const [stepUpBusy, setStepUpBusy] = useState(false);
  const [pendingStepUpIntent, setPendingStepUpIntent] = useState<PendingStepUpIntent>(null);

  const [transmissionLog, setTransmissionLog] = useState<TransmissionEntry[]>([]);

  const previewTopRows = useMemo(() => previewRows.slice(0, 10), [previewRows]);
  const previewHasRows = previewRows.length > 0;
  const selectedSourceConfig = useMemo(() => getSourceConfig(importSource), [importSource]);
  const importFormat = useMemo(
    () => resolveParserFormat(importSource, importFileFormat),
    [importSource, importFileFormat],
  );

  const pushTransmission = useCallback((message: string, status: TransmissionStatus = 'info') => {
    const entry: TransmissionEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      message,
      status,
      createdAt: new Date().toLocaleTimeString(),
    };
    setTransmissionLog((prev) => [entry, ...prev].slice(0, 40));
  }, []);

  const formatDateTime = (value: string | null) => {
    if (!value) return '--';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return '--';
    return parsed.toLocaleString('en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  const resetStepUpState = () => {
    setStepUpChallenge(null);
    setStepUpCode('');
    setStepUpRecoveryCode('');
    setUseStepUpRecovery(false);
    setStepUpBusy(false);
    setPendingStepUpIntent(null);
  };

  const launchStepUpFlow = async (action: string, pendingIntent: Exclude<PendingStepUpIntent, null>) => {
    try {
      const challenge = await requestStepUpChallenge(action);
      setStepUpChallenge(challenge);
      setStepUpCode('');
      setStepUpRecoveryCode('');
      setUseStepUpRecovery(false);
      setPendingStepUpIntent(pendingIntent);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to start step-up challenge.'));
    }
  };

  const maybeHandleStepUpError = async (
    error: unknown,
    pendingIntent: Exclude<PendingStepUpIntent, null>,
  ) => {
    if (!axios.isAxiosError(error)) return false;
    if (error.response?.status !== 403) return false;
    if (!error.response?.data?.stepUpRequired) return false;
    const action = String(error.response?.data?.action || '').trim();
    if (!action) return false;
    await launchStepUpFlow(action, pendingIntent);
    return true;
  };

  const replayPendingStepUpIntent = async (intent: Exclude<PendingStepUpIntent, null>) => {
    if (intent === 'import_large') {
      await handleRunImport();
      return;
    }
    await handleExport();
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
      const pendingIntent = pendingStepUpIntent;
      resetStepUpState();
      if (pendingIntent) {
        await replayPendingStepUpIntent(pendingIntent);
      }
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Step-up verification failed.'));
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
      const pendingIntent = pendingStepUpIntent;
      resetStepUpState();
      if (pendingIntent) {
        await replayPendingStepUpIntent(pendingIntent);
      }
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Passkey step-up failed.'));
      setStepUpBusy(false);
    }
  };

  const clearImportPreview = useCallback(() => {
    setPreviewRows([]);
    setParseWarnings([]);
    setImportResult(null);
    setImportProgress(0);
  }, []);

  const clearSelectedImportFileBuffer = useCallback(() => {
    setSelectedFile(null);
    if (importFileInputRef.current) {
      importFileInputRef.current.value = '';
    }
  }, []);

  const handleSourceSelect = (sourceId: ImportSourceId) => {
    const source = getSourceConfig(sourceId);
    setImportSource(source.id);
    setImportFileFormat((prev) => (source.formats.includes(prev) ? prev : source.formats[0]));
    setSelectedFile(null);
    clearImportPreview();
  };

  const handleImportFileSelect = (file: File | null) => {
    if (!file) {
      clearSelectedImportFileBuffer();
      return;
    }
    if (!isLikelyValidForFormat(file, importFileFormat)) {
      toast.error(`Invalid file type. Please choose a ${importFileFormat.toUpperCase()} file.`);
      return;
    }
    setSelectedFile(file);
    clearImportPreview();
    appendLocalActivityEvent({
      category: 'vault',
      action: 'import_source_selected',
      status: 'info',
      targetType: 'import_export',
      targetLabel: 'Import/Export',
      metadata: {
        source: importSource,
        fileFormat: importFileFormat,
        parser: importFormat,
        fileName: file.name,
      },
    });
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    handleImportFileSelect(file);
  };

  const handleAnalyzeImport = async () => {
    if (!selectedFile) {
      toast.error('Select a file first.');
      return;
    }

    setIsParsing(true);
    setImportResult(null);
    setImportProgress(0);

    try {
      const parsed = await parseImportFile(selectedFile, importFormat, importFileFormat);
      let analyzedRows = parsed.rows;
      const analysisWarnings = [...parsed.warnings];
      let duplicateDetected = 0;
      let weakDetected = 0;
      let reusedDetected = 0;
      let reusedAgainstExistingDetected = 0;
      let pwnedDetected = 0;
      let pwnedUnavailable = false;

      const existingStrict = new Set<string>();
      const existingSoft = new Set<string>();
      let existingItemsForSecurity: DecryptedVaultItem[] = [];

      if (isUnlocked && getAuthConfig()) {
        try {
          const existingItems = await fetchDecryptedVaultItems();
          existingItemsForSecurity = existingItems;
          existingItems.forEach((item) => {
            existingStrict.add(buildExistingVaultFingerprint(item));
            existingSoft.add(buildExistingVaultSoftFingerprint(item));
          });
        } catch {
          analysisWarnings.push('Duplicate pre-check unavailable right now (could not read existing vault).');
        }
      }

      if (analyzedRows.length > 0) {
        const seenStrict = new Set<string>();
        const seenSoft = new Set<string>();
        const uniqueRows: ParsedImportRow[] = [];

        for (let index = 0; index < analyzedRows.length; index += 1) {
          const row = analyzedRows[index];
          if (isImportRowEmpty(row)) {
            continue;
          }

          const draft = buildImportDraft(row, index);
          const soft = buildSoftImportFingerprint({
            itemType: draft.itemType,
            title: draft.title,
            username: draft.username,
            password: draft.password,
            url: draft.url,
            notes: draft.notes,
          });

          const isDuplicate = (
            existingStrict.has(draft.fingerprint)
            || existingSoft.has(soft)
            || seenStrict.has(draft.fingerprint)
            || seenSoft.has(soft)
          );

          if (isDuplicate) {
            duplicateDetected += 1;
            if (duplicateDetected <= 8) {
              analysisWarnings.push(`Row ${row.sourceIndex}: duplicate detected, will be skipped on import (${draft.title}).`);
            }
            continue;
          }

          uniqueRows.push(row);
          seenStrict.add(draft.fingerprint);
          seenSoft.add(soft);
        }

        analyzedRows = uniqueRows;
      }

      if (analyzedRows.length > 0) {
        const importDraftRows = analyzedRows.map((row, index) => ({
          row,
          index,
          draft: buildImportDraft(row, index),
        }));
        const loginDraftRows = importDraftRows.filter((entry) => entry.draft.itemType === 'login');

        if (loginDraftRows.length > 0) {
          const securityStatusByImportIndex = buildSecurityStatusMap(
            loginDraftRows.map((entry) => ({
              id: String(entry.index),
              itemType: 'login',
              title: entry.draft.title,
              username: entry.draft.username,
              password: entry.draft.password,
              url: entry.draft.url,
            })),
          );

          const existingLoginReuseKeys = new Set(
            existingItemsForSecurity
              .filter((item) => resolveVaultItemType(item) === 'login')
              .map((item) => cleanCell(item.password || '').toLowerCase())
              .filter(Boolean),
          );

          const loginPasswords = Array.from(new Set(
            loginDraftRows
              .map((entry) => cleanCell(entry.draft.password || ''))
              .filter(Boolean),
          ));
          let pwnedCountsByPassword: Record<string, number> = {};
          if (loginPasswords.length > 0) {
            const pwnedBatchResult = await checkPasswordsBatch(loginPasswords);
            pwnedCountsByPassword = pwnedBatchResult.countsByPassword || {};
            pwnedUnavailable = Boolean(pwnedBatchResult.unavailable);
          }

          analyzedRows = analyzedRows.map((row, index) => {
            const draft = buildImportDraft(row, index);
            if (draft.itemType !== 'login') return row;

            const rowWarnings = new Set<string>(Array.isArray(row.warnings) ? row.warnings : []);
            const securityStatus = securityStatusByImportIndex[String(index)];
            if (securityStatus === 'weak') {
              weakDetected += 1;
              rowWarnings.add('Weak password detected');
            }
            if (securityStatus === 'reused') {
              reusedDetected += 1;
              rowWarnings.add('Reused password (inside import file)');
            }

            const loginPassword = cleanCell(draft.password || '');
            const reuseKey = loginPassword.toLowerCase();
            if (reuseKey && existingLoginReuseKeys.has(reuseKey)) {
              reusedAgainstExistingDetected += 1;
              rowWarnings.add('Password already used in your vault');
            }

            const pwnedCount = Number(pwnedCountsByPassword[loginPassword]) || 0;
            if (pwnedCount > 0) {
              pwnedDetected += 1;
              rowWarnings.add(`Pwned password (${pwnedCount.toLocaleString()} breach hits)`);
            }

            return {
              ...row,
              warnings: Array.from(rowWarnings),
            };
          });
        }
      }

      if (duplicateDetected > 8) {
        analysisWarnings.push(`Additional ${duplicateDetected - 8} duplicate row(s) detected.`);
      }
      if (weakDetected > 0) {
        analysisWarnings.push(`${weakDetected} login row(s) flagged weak password.`);
      }
      if (reusedDetected > 0) {
        analysisWarnings.push(`${reusedDetected} login row(s) reuse a password within this import.`);
      }
      if (reusedAgainstExistingDetected > 0) {
        analysisWarnings.push(`${reusedAgainstExistingDetected} login row(s) reuse a password already present in vault.`);
      }
      if (pwnedDetected > 0) {
        analysisWarnings.push(`${pwnedDetected} login row(s) matched known breach corpus.`);
      }
      if (pwnedUnavailable) {
        analysisWarnings.push('Pwned breach check unavailable right now. Import can continue, but breach visibility is partial.');
      }

      setPreviewRows(analyzedRows);
      setParseWarnings(analysisWarnings);

      if (analyzedRows.length === 0) {
        toast.warning('No importable rows found in this file.');
        pushTransmission('Import analysis complete: 0 rows detected.', 'warning');
      } else {
        const duplicateSuffix = duplicateDetected > 0 ? ` (${duplicateDetected} duplicate skipped in preview)` : '';
        toast.success(`Parsed ${analyzedRows.length} row(s). Review and import.${duplicateSuffix}`);
        pushTransmission(`Import analysis complete: ${analyzedRows.length} row(s) ready${duplicateSuffix}.`, duplicateDetected > 0 ? 'warning' : 'success');
      }

      appendLocalActivityEvent({
        category: 'vault',
        action: 'import_file_analyzed',
        status: analyzedRows.length > 0 ? (duplicateDetected > 0 ? 'warning' : 'success') : 'warning',
        targetType: 'import_export',
        targetLabel: 'Import/Export',
        metadata: {
          source: importSource,
          fileType: importFileFormat,
          format: importFormat,
          parsedRows: analyzedRows.length,
          duplicateDetected,
          weakDetected,
          reusedDetected,
          reusedAgainstExistingDetected,
          pwnedDetected,
          pwnedUnavailable,
          warningCount: analysisWarnings.length,
        },
      });
    } catch {
      toast.error('Unable to parse file. Please verify format and retry.');
      pushTransmission('Import analysis failed due to parsing error.', 'error');
    } finally {
      setIsParsing(false);
    }
  };

  const handleRunImport = async () => {
    if (!previewHasRows) {
      toast.error('Analyze file first. No rows available to import.');
      return;
    }

    if (!isUnlocked) {
      toast.error('Unlock vault first to import credentials.');
      return;
    }

    const authConfig = getAuthConfig();
    if (!authConfig) {
      toast.error('Session missing. Please login again.');
      return;
    }

    if (previewRows.length >= LARGE_IMPORT_STEP_UP_MIN_ROWS) {
      try {
        await axios.post(
          apiUrl('/api/vault/import-start'),
          {
            rowCount: previewRows.length,
            source: importSource,
            fileType: importFileFormat,
            format: importFormat,
          },
          authConfig,
        );
      } catch (error: unknown) {
        if (await maybeHandleStepUpError(error, 'import_large')) {
          return;
        }
        toast.error(getApiErrorMessage(error, 'Unable to authorize large import right now.'));
        return;
      }
    }

    setIsImporting(true);
    setImportProgress(0);

    let created = 0;
    let failed = 0;
    let skipped = 0;
    let duplicateSkipped = 0;
    const knownStrictFingerprints = new Set<string>();
    const knownSoftFingerprints = new Set<string>();

    appendLocalActivityEvent({
      category: 'vault',
      action: 'vault_import_started',
      status: 'info',
      targetType: 'import_export',
      targetLabel: 'Import/Export',
      metadata: {
        source: importSource,
        fileType: importFileFormat,
        format: importFormat,
        totalRows: previewRows.length,
      },
    });

    try {
      try {
        const existingItems = await fetchDecryptedVaultItems();
        existingItems.forEach((item) => {
          knownStrictFingerprints.add(buildExistingVaultFingerprint(item));
          knownSoftFingerprints.add(buildExistingVaultSoftFingerprint(item));
        });
        pushTransmission(`Duplicate guard loaded (${existingItems.length} existing item(s)).`, 'info');
      } catch {
        pushTransmission('Duplicate guard could not load existing vault items. Import will continue.', 'warning');
      }

      for (let index = 0; index < previewRows.length; index += 1) {
        const row = previewRows[index];

        if (isImportRowEmpty(row)) {
          skipped += 1;
          setImportProgress(Math.round(((index + 1) / previewRows.length) * 100));
          continue;
        }

        const draft = buildImportDraft(row, index);
        const softFingerprint = buildSoftImportFingerprint({
          itemType: draft.itemType,
          title: draft.title,
          username: draft.username,
          password: draft.password,
          url: draft.url,
          notes: draft.notes,
        });

        if (knownStrictFingerprints.has(draft.fingerprint) || knownSoftFingerprints.has(softFingerprint)) {
          skipped += 1;
          duplicateSkipped += 1;
          if (duplicateSkipped <= 5) {
            pushTransmission(`Row ${row.sourceIndex}: duplicate skipped (${draft.title}).`, 'warning');
          }
          setImportProgress(Math.round(((index + 1) / previewRows.length) * 100));
          continue;
        }

        try {
          const targetItemId = generateVaultItemId();
          const encryptor = await getItemEncryptor();
          const encryptField = createFieldEncryptor(encryptor, targetItemId, draft.itemType);
          const encryptedFolder = await encryptFolderValueForPayload(draft.folder, encryptField);
          const [sitePayload, usernamePayload, passwordPayload, urlPayload, notesPayload] = await Promise.all([
            encryptField('siteEncrypted', draft.title),
            encryptField('usernameEncrypted', draft.username),
            encryptField('passwordEncrypted', draft.password),
            draft.url ? encryptField('urlEncrypted', draft.url) : Promise.resolve(null),
            draft.notes ? encryptField('notesEncrypted', draft.notes) : Promise.resolve(null),
          ]);

          const payload: Record<string, unknown> = {
            clientItemId: targetItemId,
            siteEncrypted: sitePayload.ciphertext,
            siteNonce: sitePayload.nonce,
            usernameEncrypted: usernamePayload.ciphertext,
            usernameNonce: usernamePayload.nonce,
            passwordEncrypted: passwordPayload.ciphertext,
            passwordNonce: passwordPayload.nonce,
            urlEncrypted: urlPayload ? urlPayload.ciphertext : null,
            urlNonce: urlPayload ? urlPayload.nonce : null,
            notesEncrypted: notesPayload ? notesPayload.ciphertext : null,
            notesNonce: notesPayload ? notesPayload.nonce : null,
            itemType: draft.itemType,
            favorite: draft.favorite,
            folder: encryptedFolder,
            wrappedItemKey: encryptor.wrappedItemKey,
            itemKeyWrapNonce: encryptor.itemKeyWrapNonce,
            itemEncVersion: encryptor.itemEncVersion,
          };

          if (draft.itemType === 'sshkey') {
            payload.fingerprint = null;
          }

          await axios.post(apiUrl('/api/vault'), payload, authConfig);
          knownStrictFingerprints.add(draft.fingerprint);
          knownSoftFingerprints.add(softFingerprint);
          created += 1;
        } catch {
          failed += 1;
        }

        setImportProgress(Math.round(((index + 1) / previewRows.length) * 100));
      }
    } finally {
      const result: ImportResult = { created, failed, skipped };
      setImportResult(result);
      setIsImporting(false);

      appendLocalActivityEvent({
        category: 'vault',
        action: 'vault_import_completed',
        status: failed > 0 || duplicateSkipped > 0 ? 'warning' : 'success',
        targetType: 'import_export',
        targetLabel: 'Import/Export',
        metadata: {
          source: importSource,
          fileType: importFileFormat,
          format: importFormat,
          created,
          failed,
          skipped,
          duplicateSkipped,
        },
      });

      const duplicateSuffix = duplicateSkipped > 0 ? `, ${duplicateSkipped} duplicate skipped` : '';

      if (created > 0) {
        const toastMessage = `Import complete: ${created} created, ${failed} failed, ${skipped} skipped${duplicateSuffix}.`;
        if (failed > 0 || duplicateSkipped > 0) {
          toast.warning(toastMessage);
          pushTransmission(`Import complete (${created} created, ${failed} failed, ${skipped} skipped${duplicateSuffix}).`, 'warning');
        } else {
          toast.success(toastMessage);
          pushTransmission(`Import complete (${created} created, ${failed} failed, ${skipped} skipped).`, 'success');
        }
      } else {
        toast.warning(`No rows imported. Failed: ${failed}, skipped: ${skipped}${duplicateSuffix}.`);
        pushTransmission(`Import finished with no created rows (${failed} failed, ${skipped} skipped${duplicateSuffix}).`, 'warning');
      }

      if (duplicateSkipped > 5) {
        pushTransmission(`Additional ${duplicateSkipped - 5} duplicate rows were skipped.`, 'warning');
      }

      clearSelectedImportFileBuffer();
    }
  };

  const fetchDecryptedVaultItems = useCallback(async (): Promise<DecryptedVaultItem[]> => {
    const authConfig = getAuthConfig();
    if (!authConfig) {
      throw new Error('Session missing');
    }

    const res = await axios.get(apiUrl('/api/vault'), authConfig);
    const rows = Array.isArray(res.data) ? (res.data as VaultApiRow[]) : [];

    const decryptedRows = await Promise.all(
      rows.map(async (row): Promise<DecryptedVaultItem | null> => {
        try {
          const resolvedItemType = String(row.itemType || 'login') || 'login';
          const resolvedEncVersion = normalizeItemEncVersion(row.itemEncVersion);
          const aadFor = (fieldName: string) => buildItemFieldAad({
            itemId: String(row.id || ''),
            itemType: resolvedItemType,
            fieldName,
            itemEncVersion: resolvedEncVersion,
          });
          const [title, username, password, url, notes] = await Promise.all([
            decryptItemSecret(row, row.siteEncrypted, row.siteNonce, aadFor('siteEncrypted')),
            decryptItemSecret(row, row.usernameEncrypted, row.usernameNonce, aadFor('usernameEncrypted')),
            decryptItemSecret(row, row.passwordEncrypted, row.passwordNonce, aadFor('passwordEncrypted')),
            row.urlEncrypted && row.urlNonce
              ? decryptItemSecret(row, row.urlEncrypted, row.urlNonce, aadFor('urlEncrypted'))
              : Promise.resolve(''),
            row.notesEncrypted && row.notesNonce
              ? decryptItemSecret(row, row.notesEncrypted, row.notesNonce, aadFor('notesEncrypted'))
              : Promise.resolve(''),
          ]);

          return {
            id: String(row.id),
            itemType: String(row.itemType || 'login'),
            title,
            username,
            password,
            url,
            notes,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          };
        } catch {
          return null;
        }
      }),
    );

    return decryptedRows.filter((item): item is DecryptedVaultItem => Boolean(item));
  }, [buildItemFieldAad, decryptItemSecret, normalizeItemEncVersion]);

  const handleExport = async () => {
    if (!isUnlocked) {
      toast.error('Unlock vault first to export data.');
      return;
    }

    const isPlainExport = exportFormat === 'json' || exportFormat === 'csv';
    if (isPlainExport && !plainExportAcknowledged) {
      toast.error('Acknowledge plain export risk before continuing.');
      return;
    }

    if (exportFormat === 'encrypted' && encryptionPassphrase.trim().length < 8) {
      toast.error('For encrypted export, enter at least 8 characters passphrase.');
      return;
    }

    const authConfig = getAuthConfig();
    if (!authConfig) {
      toast.error('Session missing. Please login again.');
      return;
    }

    setIsExporting(true);

    try {
      const exportAuthResponse = await axios.post(apiUrl('/api/vault/export-start'), {}, authConfig);
      const authorizedAtRaw = String(exportAuthResponse.data?.authorizedAt || '');
      const expiresAtRaw = String(exportAuthResponse.data?.expiresAt || '');
      const nowMs = Date.now();
      const authorizedAtMs = Date.parse(authorizedAtRaw);
      const expiresAtMs = Date.parse(expiresAtRaw);
      const fallbackExpiresAtMs = nowMs + EXPORT_AUTH_WINDOW_MS;
      const effectiveExpiresAtMs = Number.isFinite(expiresAtMs) ? expiresAtMs : fallbackExpiresAtMs;
      if (!Number.isFinite(effectiveExpiresAtMs) || effectiveExpiresAtMs <= nowMs) {
        throw new Error('Export authorization expired. Start export again.');
      }
      const exportWindowMs = Number.isFinite(authorizedAtMs)
        ? Math.max(0, effectiveExpiresAtMs - authorizedAtMs)
        : EXPORT_AUTH_WINDOW_MS;
      const exportWindowSeconds = Math.max(1, Math.round(exportWindowMs / 1000));
      appendLocalActivityEvent({
        category: 'vault',
        action: 'vault_export_started',
        status: 'info',
        targetType: 'import_export',
        targetLabel: 'Import/Export',
        metadata: {
          format: exportFormat,
          includeNotes,
          plainExport: isPlainExport,
          authorizationTtlSeconds: exportWindowSeconds,
        },
      });
      pushTransmission(`Export authorized for ~${exportWindowSeconds}s.`, 'info');
      pushTransmission('Fetching vault records for export...', 'info');
      const items = await fetchDecryptedVaultItems();
      setLastExportCount(items.length);
      if (Date.now() > effectiveExpiresAtMs) {
        throw new Error('Export authorization expired before package generation. Retry export.');
      }

      const exportedAtIso = new Date().toISOString();
      const exportWatermark = `ZeroKey export generated at ${exportedAtIso} (${items.length} item(s))`;

      const payload = {
        format: 'zerokey-vault-export',
        version: 1,
        exportedAt: exportedAtIso,
        watermark: exportWatermark,
        itemCount: items.length,
        items: items.map((item) => ({
          id: item.id,
          itemType: item.itemType,
          title: item.title,
          username: item.username,
          password: item.password,
          url: item.url,
          notes: includeNotes ? item.notes : '',
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
        })),
      };

      const dateStamp = exportedAtIso.replace(/[:.]/g, '-');

      if (exportFormat === 'json') {
        downloadTextFile(
          `zerokey-export-${dateStamp}.json`,
          JSON.stringify(payload, null, 2),
          'application/json;charset=utf-8',
          { expiresInMs: EXPORT_DOWNLOAD_BLOB_TTL_MS },
        );
      } else if (exportFormat === 'csv') {
        const csv = buildCsvExport(items, includeNotes, exportedAtIso, exportWatermark);
        downloadTextFile(
          `zerokey-export-${dateStamp}.csv`,
          csv,
          'text/csv;charset=utf-8',
          { expiresInMs: EXPORT_DOWNLOAD_BLOB_TTL_MS },
        );
      } else {
        const encryptedEnvelope = await encryptExportPayload(
          JSON.stringify(payload),
          encryptionPassphrase.trim(),
        );
        downloadTextFile(
          `zerokey-export-${dateStamp}.zkx`,
          JSON.stringify(encryptedEnvelope, null, 2),
          'application/json;charset=utf-8',
          { expiresInMs: EXPORT_DOWNLOAD_BLOB_TTL_MS },
        );
      }

      appendLocalActivityEvent({
        category: 'vault',
        action: 'vault_export_completed',
        status: 'success',
        targetType: 'import_export',
        targetLabel: 'Import/Export',
        metadata: {
          format: exportFormat,
          includeNotes,
          itemCount: items.length,
          plainExport: isPlainExport,
          blobExpiresInMs: EXPORT_DOWNLOAD_BLOB_TTL_MS,
        },
      });

      pushTransmission(`Export complete (${items.length} items, format: ${exportFormat}).`, 'success');
      toast.success(`Export ready: ${items.length} item(s).`);
      if (isPlainExport) {
        setPlainExportAcknowledged(false);
      }
    } catch (error: unknown) {
      if (await maybeHandleStepUpError(error, 'export')) {
        return;
      }
      appendLocalActivityEvent({
        category: 'vault',
        action: 'vault_export_failed',
        status: 'failed',
        targetType: 'import_export',
        targetLabel: 'Import/Export',
        metadata: {
          format: exportFormat,
        },
      });

      pushTransmission('Export failed. Check session/vault unlock and retry.', 'error');
      toast.error(getApiErrorMessage(error, 'Unable to export vault right now.'));
    } finally {
      setIsExporting(false);
    }
  };

  const canRunImport = previewHasRows && !isImporting && isUnlocked;

  return (
    <div className="space-y-8 max-w-6xl mx-auto pb-10">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 px-2">
        <div>
          <h1 className="text-[28px] lg:text-[32px] font-bold text-white tracking-tight">
            Import / Export
          </h1>
          <p className="text-gray-400 mt-2.5 text-[13px] font-medium tracking-wide">
            Real credential migration flow with browser-side vault encryption
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3 min-w-[320px]">
          <div className="rounded-2xl border border-white/5 bg-[#0d1117]/40 p-4">
            <p className="text-[10px] text-gray-500 uppercase tracking-widest font-bold">Preview Rows</p>
            <p className="text-2xl text-white font-black mt-1">{previewRows.length}</p>
          </div>
          <div className="rounded-2xl border border-white/5 bg-[#0d1117]/40 p-4">
            <p className="text-[10px] text-gray-500 uppercase tracking-widest font-bold">Warnings</p>
            <p className="text-2xl text-amber-300 font-black mt-1">{parseWarnings.length}</p>
          </div>
          <div className="rounded-2xl border border-white/5 bg-[#0d1117]/40 p-4">
            <p className="text-[10px] text-gray-500 uppercase tracking-widest font-bold">Last Export</p>
            <p className="text-2xl text-cyan-300 font-black mt-1">{lastExportCount}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="rounded-3xl border border-white/5 bg-[#0d1117]/40 p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-white uppercase tracking-wide flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 shadow-lg bg-gradient-to-br from-blue-500 to-indigo-600 shadow-blue-500/20">
                <FileUp className="w-5 h-5 text-white" />
              </div>
              Import Vault Data
            </h2>
            {!isUnlocked && (
              <span className="text-[10px] uppercase tracking-wider font-bold text-amber-300 border border-amber-500/20 bg-amber-500/10 rounded-full px-2 py-1">
                Vault Locked
              </span>
            )}
          </div>

          <div className="space-y-2.5">
            <label className="text-[11px] font-bold uppercase tracking-widest text-gray-500">Select Source</label>
            <div className="max-h-[360px] overflow-y-auto pr-1 space-y-4 rounded-xl border border-white/10 bg-black/20 p-3">
              {IMPORT_SOURCE_GROUPS.map((group) => (
                <div key={group.id} className="space-y-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">{group.label}</p>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {group.sources.map((source) => (
                      <button
                        key={source.id}
                        type="button"
                        onClick={() => handleSourceSelect(source.id)}
                        className={`text-left p-3.5 rounded-xl border transition-all ${importSource === source.id
                          ? 'border-cyan-500/35 bg-cyan-500/10'
                          : 'border-white/10 bg-white/[0.01] hover:bg-white/[0.04]'
                          }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[12px] font-semibold text-white">{source.label}</p>
                          <span className="text-[10px] uppercase tracking-widest text-cyan-300">
                            {source.formats.join('/')}
                          </span>
                        </div>
                        <p className="text-[10px] text-gray-500 mt-1">{source.description}</p>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-black/20 p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-widest text-gray-500 font-bold">Current Import Config</p>
                <p className="text-[14px] font-semibold text-white mt-1">
                  {selectedSourceConfig.label} · {importFileFormat.toUpperCase()}
                </p>
                <p className="text-[11px] text-gray-500 mt-1 truncate">
                  {selectedFile ? selectedFile.name : 'No file selected yet'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {selectedSourceConfig.formats.map((formatType) => (
                <button
                  key={formatType}
                  type="button"
                  onClick={() => {
                    setImportFileFormat(formatType);
                    setSelectedFile(null);
                    clearImportPreview();
                  }}
                  className={`px-3 py-1.5 rounded-lg border text-[10px] font-bold uppercase tracking-widest transition-all ${importFileFormat === formatType
                    ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
                    : 'border-white/10 bg-white/[0.02] text-slate-300 hover:bg-white/[0.06]'
                    }`}
                >
                  {formatType}
                </button>
              ))}
            </div>
            <div
              role="button"
              tabIndex={0}
              onDragOver={(event) => {
                event.preventDefault();
              }}
              onDrop={(event) => {
                event.preventDefault();
                handleImportFileSelect(event.dataTransfer.files?.[0] ?? null);
              }}
              onClick={() => importFileInputRef.current?.click()}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  importFileInputRef.current?.click();
                }
              }}
              className="rounded-xl border border-dashed border-cyan-500/35 bg-cyan-500/10 px-4 py-4 text-center cursor-pointer hover:bg-cyan-500/15 transition-colors"
            >
              <Upload className="w-5 h-5 text-cyan-300 mx-auto mb-1.5" />
              <p className="text-[12px] font-semibold text-cyan-100">Click or drop file to upload</p>
              <p className="text-[10px] text-cyan-200/70 mt-1">
                Allowed: {importFileFormat.toUpperCase()} ({getAcceptedFileExtensions(importFileFormat)})
              </p>
              <input
                ref={importFileInputRef}
                type="file"
                accept={getAcceptedFileExtensions(importFileFormat)}
                onChange={handleFileChange}
                className="hidden"
              />
            </div>
            <p className="text-[10px] text-gray-500">
              Parser mode: <span className="text-cyan-300 font-semibold">{importFormat}</span>
            </p>
            <p className="text-[10px] text-gray-500">
              Raw import files are parsed client-side and are not uploaded as plain files.
            </p>
          </div>

          <div className="flex gap-3">
            <Button
              variant="outline"
              onClick={() => void handleAnalyzeImport()}
              disabled={!selectedFile || isParsing || isImporting}
              className="flex-1 h-11 border-white/10 bg-black/20 hover:bg-white/[0.06]"
            >
              {isParsing ? <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> : <Upload className="w-4 h-4 mr-2" />}
              {isParsing ? 'Analyzing...' : 'Analyze File'}
            </Button>
            <Button
              onClick={() => void handleRunImport()}
              disabled={!canRunImport}
              className="flex-1 h-11 bg-cyan-600 hover:bg-cyan-500 text-[#04111f] font-bold"
            >
              {isImporting ? <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> : <FileUp className="w-4 h-4 mr-2" />}
              {isImporting ? 'Importing...' : 'Run Import'}
            </Button>
          </div>

          {isImporting && (
            <div className="space-y-2">
              <div className="h-2 rounded-full bg-black/40 border border-white/10 overflow-hidden">
                <div className="h-full bg-cyan-500 transition-all" style={{ width: `${importProgress}%` }} />
              </div>
              <p className="text-[11px] text-gray-400">Progress: {importProgress}%</p>
            </div>
          )}

          {importResult && (
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3">
                <p className="text-[10px] uppercase tracking-widest text-emerald-300">Created</p>
                <p className="text-xl font-bold text-white">{importResult.created}</p>
              </div>
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 p-3">
                <p className="text-[10px] uppercase tracking-widest text-rose-300">Failed</p>
                <p className="text-xl font-bold text-white">{importResult.failed}</p>
              </div>
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-3">
                <p className="text-[10px] uppercase tracking-widest text-amber-300">Skipped</p>
                <p className="text-xl font-bold text-white">{importResult.skipped}</p>
              </div>
            </div>
          )}

          {parseWarnings.length > 0 && (
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-widest text-amber-300 flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5" />
                Parse Warnings
              </p>
              <ul className="space-y-1 max-h-28 overflow-y-auto pr-1 text-[11px] text-amber-100/90">
                {parseWarnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="rounded-xl border border-white/10 bg-black/20 p-3 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-widest text-gray-500">Preview (Top 10)</p>
            {previewTopRows.length > 0 ? (
              <div className="max-h-56 overflow-y-auto pr-1 space-y-2">
                {previewTopRows.map((row) => (
                  <div key={`${row.sourceIndex}-${row.title}-${row.username}`} className="rounded-lg border border-white/5 bg-white/[0.01] p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[12px] font-semibold text-white truncate">{row.title || 'Untitled'}</p>
                      <span className="text-[10px] text-gray-500">Row {row.sourceIndex}</span>
                    </div>
                    <p className="text-[11px] text-gray-400 truncate">{row.username || 'No username'}</p>
                    {row.url && <p className="text-[11px] text-cyan-300 truncate">{row.url}</p>}
                    {row.warnings.length > 0 && (
                      <p className="text-[10px] text-amber-300 mt-1">{row.warnings.join(', ')}</p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[12px] text-gray-500">No preview yet. Analyze a file first.</p>
            )}
          </div>
        </section>

        <section className="rounded-3xl border border-white/5 bg-[#0d1117]/40 p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-white uppercase tracking-wide flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 shadow-lg bg-gradient-to-br from-emerald-500 to-teal-600 shadow-emerald-500/20">
                <FileDown className="w-5 h-5 text-white" />
              </div>
              Export Vault Data
            </h2>
            <span className="text-[10px] uppercase tracking-wider font-bold text-cyan-300 border border-cyan-500/20 bg-cyan-500/10 rounded-full px-2 py-1">
              End-to-End Aware
            </span>
          </div>

          <div className="space-y-2">
            <label className="text-[11px] font-bold uppercase tracking-widest text-gray-500">Export Format</label>
            <div className="grid grid-cols-3 gap-2">
              {EXPORT_FORMATS.map((format) => (
                <button
                  key={format.key}
                  type="button"
                  onClick={() => setExportFormat(format.key)}
                  className={`text-left p-3 rounded-xl border transition-all ${exportFormat === format.key
                    ? 'border-cyan-500/30 bg-cyan-500/10'
                    : 'border-white/10 bg-white/[0.01] hover:bg-white/[0.03]'
                    }`}
                >
                  <p className="text-[12px] font-semibold text-white">{format.label}</p>
                  <p className="text-[10px] text-gray-500 mt-1">{format.desc}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-white/10 bg-black/20 p-3">
            <div>
              <p className="text-[12px] font-semibold text-gray-200">Include Notes</p>
              <p className="text-[10px] text-gray-500">Include notes field in export payload</p>
            </div>
            <button
              type="button"
              onClick={() => setIncludeNotes((prev) => !prev)}
              className={`h-7 w-14 rounded-full border transition-colors ${includeNotes ? 'bg-cyan-500/30 border-cyan-400/40' : 'bg-black/30 border-white/20'
                }`}
            >
              <span
                className={`block h-5 w-5 rounded-full bg-white transition-transform ${includeNotes ? 'translate-x-7' : 'translate-x-1'
                  }`}
              />
            </button>
          </div>

          {(exportFormat === 'json' || exportFormat === 'csv') && (
            <button
              type="button"
              onClick={() => setPlainExportAcknowledged((prev) => !prev)}
              className={`w-full text-left rounded-xl border p-3 transition-colors ${
                plainExportAcknowledged
                  ? 'border-amber-400/40 bg-amber-500/12 text-amber-100'
                  : 'border-amber-500/25 bg-amber-500/8 text-amber-200'
              }`}
            >
              <p className="text-[11px] font-semibold uppercase tracking-widest">Plain Export Acknowledgement</p>
              <p className="text-[11px] mt-1">
                {plainExportAcknowledged
                  ? 'Confirmed: I understand plain JSON/CSV exports can expose secrets if mishandled.'
                  : 'Click to confirm you understand plain JSON/CSV exports contain readable secrets.'}
              </p>
            </button>
          )}

          {exportFormat === 'encrypted' && (
            <div className="space-y-2">
              <label htmlFor="encryption-passphrase" className="text-[11px] font-bold uppercase tracking-widest text-gray-500">
                Export Passphrase
              </label>
              <Input
                id="encryption-passphrase"
                type="password"
                value={encryptionPassphrase}
                onChange={(event) => setEncryptionPassphrase(event.target.value)}
                placeholder="Minimum 8 characters"
                className="bg-black/20 border-white/10"
              />
              <p className="text-[10px] text-gray-500">This passphrase is required to decrypt the exported package.</p>
            </div>
          )}

          <Button
            onClick={() => void handleExport()}
            disabled={isExporting}
            className="w-full h-11 bg-cyan-600 hover:bg-cyan-500 text-[#04111f] font-bold"
          >
            {isExporting ? <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> : <Download className="w-4 h-4 mr-2" />}
            {isExporting ? 'Preparing Export...' : 'Export Vault'}
          </Button>

          <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/10 p-3 text-[11px] text-cyan-100">
            <p className="font-semibold mb-1 flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5" />
              Export Security Notes
            </p>
            <p>Data decrypts in browser first. Encrypted export wraps the whole package with Argon2id + AES-256-GCM.</p>
          </div>

          <div className="rounded-xl border border-white/10 bg-black/20 p-3 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-widest text-gray-500">Transmission Log</p>
            {transmissionLog.length > 0 ? (
              <div className="max-h-56 overflow-y-auto pr-1 space-y-2">
                {transmissionLog.map((entry) => (
                  <div
                    key={entry.id}
                    className={`rounded-lg border px-2.5 py-2 text-[11px] ${getStatusClass(entry.status)}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold uppercase tracking-wider">{entry.status}</span>
                      <span className="text-[10px] opacity-75">{entry.createdAt}</span>
                    </div>
                    <p className="mt-1">{entry.message}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[12px] text-gray-500">No transmissions yet.</p>
            )}
          </div>
        </section>
      </div>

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

      <AboutSection
        title="About Import/Export"
        description="Move credentials in and out without breaking your encrypted vault workflow."
        bullets={[
          'Import encrypts each row in browser before posting to /api/vault.',
          'JSON and CSV exports are decrypted for portability and auditing.',
          'Encrypted export produces passphrase-protected package for safer transfer.',
        ]}
      />

      <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 p-4 text-amber-100 text-sm">
        <p className="font-semibold mb-1 flex items-center gap-2">
          <Lock className="w-4 h-4" />
          Locked vault behavior
        </p>
        <p>
          Import and export both require unlocked vault state. This prevents accidental server-side plaintext handling.
        </p>
      </div>
    </div>
  );
}


