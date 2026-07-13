import React, { useEffect, useLayoutEffect, useState, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { useLocation } from 'react-router-dom';
import {
    Plus,
    Trash2,
    Eye,
    EyeOff,
    Search,
    KeyRound,
    Copy,
    CopyCheck,
    AlertCircle,
    MoreVertical,
    Globe,
    CreditCard,
    FileText,
    User,
    Key,
    Folder,
    ChevronDown,
    ChevronRight,
    Star,
    Copy as CopyIcon,
    RotateCcw,
    ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { clearAuthToken } from '@/lib/authToken';
import { apiUrl } from '@/lib/apiBase';
import { buildVaultFieldAad, PERSONAL_VAULT_BINDING_ID } from '@/lib/vaultCrypto';
import { checkPasswordWithPwned, checkPasswordsBatch } from '@/lib/pwnedPasswords';
import { appendLocalPasswordHistoryEvent } from '@/lib/passwordHistoryLocal';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { copyTextToClipboardSecure } from '@/lib/clipboardSecurity';
import {
    getTravelModeHiddenIdSet,
    onTravelModeStateUpdated,
    readTravelModeState,
} from '@/lib/travelModeState';
import {
    decodeVaultFolderEnvelope,
    encodeVaultFolderEnvelope,
} from '@/lib/vaultFolderEnvelope';
import StepUpModal from '@/components/security/StepUpModal';
import {
    requestStepUpChallenge,
    verifyStepUpChallenge,
} from '@/lib/stepUpApi';
import {
    credentialToAssertionPayload,
    requestPasskeyAssertionOptions,
    toNavigatorAssertionOptions,
    verifyPasskeyAssertion,
} from '@/lib/passkeysApi';

const HIDDEN_PASSWORD = '************';

const CARD_META_PREFIX = '__zerokey_card__:';
const IDENTITY_META_PREFIX = '__zerokey_identity__:';
const NOTE_META_PREFIX = '__zerokey_note__:';
const SSH_META_PREFIX = '__zerokey_ssh__:';
const SENSITIVE_REVEAL_STEP_UP_WINDOW_MS = 10 * 60 * 1000;
const PASSWORD_REVEAL_STEP_UP_THRESHOLD = 3;
const PASSWORD_REVEAL_WINDOW_MS = 10 * 60 * 1000;

const buildCardMeta = ({ brand, expMonth, expYear, cvv, reprompt }) => {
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

const parseCardMeta = (rawUrl = '') => {
    if (!rawUrl || !rawUrl.startsWith(CARD_META_PREFIX)) return null;
    try {
        return JSON.parse(rawUrl.slice(CARD_META_PREFIX.length));
    } catch {
        return null;
    }
};

const buildIdentityMeta = (identity) => {
    const payload = {
        itemType: 'identity',
        folder: identity.folder || '',
        title: identity.title || '',
        firstName: identity.firstName || '',
        middleName: identity.middleName || '',
        lastName: identity.lastName || '',
        username: identity.username || '',
        company: identity.company || '',
        ssn: identity.ssn || '',
        passportNumber: identity.passportNumber || '',
        licenseNumber: identity.licenseNumber || '',
        email: identity.email || '',
        phone: identity.phone || '',
        address1: identity.address1 || '',
        address2: identity.address2 || '',
        address3: identity.address3 || '',
        city: identity.city || '',
        state: identity.state || '',
        postalCode: identity.postalCode || '',
        country: identity.country || '',
        reprompt: Boolean(identity.reprompt),
    };
    return `${IDENTITY_META_PREFIX}${JSON.stringify(payload)}`;
};

const parseIdentityMeta = (rawUrl = '') => {
    if (!rawUrl || !rawUrl.startsWith(IDENTITY_META_PREFIX)) return null;
    try {
        return JSON.parse(rawUrl.slice(IDENTITY_META_PREFIX.length));
    } catch {
        return null;
    }
};

const buildNoteMeta = (note) => {
    const payload = {
        itemType: 'note',
        folder: note.folder || '',
        reprompt: Boolean(note.reprompt),
    };
    return `${NOTE_META_PREFIX}${JSON.stringify(payload)}`;
};

const parseNoteMeta = (rawUrl = '') => {
    if (!rawUrl || !rawUrl.startsWith(NOTE_META_PREFIX)) return null;
    try {
        return JSON.parse(rawUrl.slice(NOTE_META_PREFIX.length));
    } catch {
        return null;
    }
};

const buildSshMeta = (sshKey) => {
    const payload = {
        itemType: 'sshkey',
        folder: sshKey.folder || '',
        fingerprint: sshKey.fingerprint || '',
        favorite: Boolean(sshKey.favorite),
    };
    return `${SSH_META_PREFIX}${JSON.stringify(payload)}`;
};

const parseSshMeta = (rawUrl = '') => {
    if (!rawUrl || !rawUrl.startsWith(SSH_META_PREFIX)) return null;
    try {
        return JSON.parse(rawUrl.slice(SSH_META_PREFIX.length));
    } catch {
        return null;
    }
};

const HIDDEN_SSH_KEY = '***************';

const normalizeFolderLabel = (value = '') => value.trim().replace(/\s+/g, ' ');

const bytesToBase64 = (bytes) => {
    let binary = '';
    bytes.forEach((b) => {
        binary += String.fromCharCode(b);
    });
    return btoa(binary);
};

const base64ToBytes = (value) => {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
};

const concatUint8 = (...chunks) => {
    const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const output = new Uint8Array(totalLength);
    let offset = 0;
    chunks.forEach((chunk) => {
        output.set(chunk, offset);
        offset += chunk.length;
    });
    return output;
};

const encodeUint32 = (value) => {
    const output = new Uint8Array(4);
    new DataView(output.buffer).setUint32(0, value >>> 0, false);
    return output;
};

const encodeSshString = (bytes) => concatUint8(encodeUint32(bytes.length), bytes);

const extractEd25519SeedFromPkcs8 = (privateKeyBytes) => {
    for (let i = 0; i <= privateKeyBytes.length - 34; i += 1) {
        if (privateKeyBytes[i] === 0x04 && privateKeyBytes[i + 1] === 0x20) {
            return privateKeyBytes.slice(i + 2, i + 34);
        }
    }
    throw new Error('Unable to parse Ed25519 seed from PKCS8 key.');
};

const formatOpenSshPrivateKey = (privateSeed, publicKeyBytes, comment = 'zerokey') => {
    const encoder = new TextEncoder();
    const keyTypeBytes = encoder.encode('ssh-ed25519');
    const commentBytes = encoder.encode(comment);
    const publicBlob = buildSshKeyBlob(publicKeyBytes);
    const privateKeyPayload = concatUint8(privateSeed, publicKeyBytes);

    const checkInt = crypto.getRandomValues(new Uint32Array(1))[0];
    let privateBlock = concatUint8(
        encodeUint32(checkInt),
        encodeUint32(checkInt),
        encodeSshString(keyTypeBytes),
        encodeSshString(publicKeyBytes),
        encodeSshString(privateKeyPayload),
        encodeSshString(commentBytes)
    );

    const padLen = (8 - (privateBlock.length % 8)) % 8;
    if (padLen > 0) {
        const padding = new Uint8Array(padLen);
        for (let i = 0; i < padLen; i += 1) {
            padding[i] = i + 1;
        }
        privateBlock = concatUint8(privateBlock, padding);
    }

    const opensshMagic = encoder.encode('openssh-key-v1\0');
    const noneBytes = encoder.encode('none');
    const keyFileBytes = concatUint8(
        opensshMagic,
        encodeSshString(noneBytes),
        encodeSshString(noneBytes),
        encodeSshString(new Uint8Array(0)),
        encodeUint32(1),
        encodeSshString(publicBlob),
        encodeSshString(privateBlock)
    );

    const base64 = bytesToBase64(keyFileBytes);
    const lines = base64.match(/.{1,70}/g) || [];
    return `-----BEGIN OPENSSH PRIVATE KEY-----\n${lines.join('\n')}\n-----END OPENSSH PRIVATE KEY-----`;
};

const buildSshKeyBlob = (publicKeyBytes) => {
    const encoder = new TextEncoder();
    const algoBytes = encoder.encode('ssh-ed25519');
    const totalLength = 4 + algoBytes.length + 4 + publicKeyBytes.length;
    const buffer = new Uint8Array(totalLength);
    const view = new DataView(buffer.buffer);
    view.setUint32(0, algoBytes.length, false);
    buffer.set(algoBytes, 4);
    view.setUint32(4 + algoBytes.length, publicKeyBytes.length, false);
    buffer.set(publicKeyBytes, 8 + algoBytes.length);
    return buffer;
};

const formatSshPublicKey = (publicKeyBytes, comment = 'zerokey') => {
    const blob = buildSshKeyBlob(publicKeyBytes);
    const base64 = bytesToBase64(blob);
    return `ssh-ed25519 ${base64} ${comment}`.trim();
};

const extractSshPublicKeyBytes = (value = '') => {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parts = trimmed.split(/\s+/);
    if (parts[0] === 'ssh-ed25519' && parts[1]) {
        try {
            return base64ToBytes(parts[1]);
        } catch {
            return null;
        }
    }
    if (/^[A-Za-z0-9+/]+=*$/.test(trimmed)) {
        try {
            const decoded = base64ToBytes(trimmed);
            if (decoded.length === 32) {
                return buildSshKeyBlob(decoded);
            }
            return decoded;
        } catch {
            return null;
        }
    }
    return null;
};

const createSshFingerprint = async (publicKeyBytes) => {
    const digest = await crypto.subtle.digest('SHA-256', publicKeyBytes);
    const fingerprint = bytesToBase64(new Uint8Array(digest)).replace(/=+$/, '');
    return `SHA256:${fingerprint}`;
};

const emptyLoginForm = {
    title: '',
    username: '',
    password: '',
    authenticatorKey: '',
    url: '',
    folder: '',
    notes: '',
};

const emptyCardForm = {
    title: '',
    folder: '',
    cardholderName: '',
    number: '',
    brand: '',
    expMonth: '',
    expYear: '',
    cvv: '',
    notes: '',
    reprompt: false,
};

const emptyIdentityForm = {
    titleItem: '',
    folder: '',
    title: '',
    firstName: '',
    middleName: '',
    lastName: '',
    username: '',
    company: '',
    ssn: '',
    passportNumber: '',
    licenseNumber: '',
    email: '',
    phone: '',
    address1: '',
    address2: '',
    address3: '',
    city: '',
    state: '',
    postalCode: '',
    country: '',
    notes: '',
    reprompt: false,
};

const emptyNoteForm = {
    title: '',
    folder: '',
    notes: '',
    reprompt: false,
};

const emptySshForm = {
    title: '',
    folder: '',
    privateKey: '',
    publicKey: '',
    fingerprint: '',
    notes: '',
    favorite: false,
};

const cardBrandOptions = ['Visa', 'Mastercard', 'RuPay', 'American Express', 'Discover', 'Other'];
const identityTitleOptions = ['Mr', 'Mrs', 'Ms', 'Mx', 'Dr'];

const normalizeUrl = (rawUrl = '') => {
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed)) return trimmed;
    return `https://${trimmed}`;
};

const extractDomain = (rawUrl = '') => {
    const normalized = normalizeUrl(rawUrl);
    if (!normalized) return '';
    try {
        return new URL(normalized).hostname.toLowerCase().replace(/^www\./, '');
    } catch {
        return '';
    }
};

const AUTHENTICATOR_BASE32_PATTERN = /^[A-Z2-7]+=*$/;
const AUTHENTICATOR_TOTP_STEP_SECONDS = 30;
const AUTHENTICATOR_TOTP_DIGITS = 6;

const normalizeAuthenticatorSecret = (input = '') => {
    const raw = String(input || '').trim();
    if (!raw) return '';
    if (/^otpauth:\/\//i.test(raw)) {
        try {
            const parsed = new URL(raw);
            const uriSecret = parsed.searchParams.get('secret') || '';
            return normalizeAuthenticatorSecret(uriSecret);
        } catch {
            return raw;
        }
    }
    return raw.toUpperCase().replace(/[\s-]+/g, '');
};

const isLikelyAuthenticatorSecret = (value = '') => {
    const normalized = normalizeAuthenticatorSecret(value).replace(/=+$/g, '');
    return normalized.length >= 16 && AUTHENTICATOR_BASE32_PATTERN.test(normalized);
};

const base32ToBytes = (input = '') => {
    const cleaned = String(input || '').toUpperCase().replace(/=+$/g, '');
    let bits = 0;
    let value = 0;
    const output = [];

    for (const char of cleaned) {
        const index = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(char);
        if (index < 0) {
            throw new Error('Invalid base32 secret');
        }
        value = (value << 5) | index;
        bits += 5;
        if (bits >= 8) {
            output.push((value >>> (bits - 8)) & 255);
            bits -= 8;
        }
    }

    return new Uint8Array(output);
};

const createCounterBuffer = (counter) => {
    const buffer = new ArrayBuffer(8);
    const view = new DataView(buffer);
    const high = Math.floor(counter / 0x100000000);
    const low = counter >>> 0;
    view.setUint32(0, high, false);
    view.setUint32(4, low, false);
    return buffer;
};

const generateAuthenticatorTotpCode = async (secretInput, timestampMs = Date.now()) => {
    const normalized = normalizeAuthenticatorSecret(secretInput);
    if (!isLikelyAuthenticatorSecret(normalized)) {
        throw new Error('Invalid authenticator secret');
    }

    const secretBytes = base32ToBytes(normalized);
    const cryptoKey = await crypto.subtle.importKey(
        'raw',
        secretBytes,
        { name: 'HMAC', hash: 'SHA-1' },
        false,
        ['sign']
    );

    const counter = Math.floor(timestampMs / 1000 / AUTHENTICATOR_TOTP_STEP_SECONDS);
    const signature = await crypto.subtle.sign('HMAC', cryptoKey, createCounterBuffer(counter));
    const digest = new Uint8Array(signature);
    const offset = digest[digest.length - 1] & 0x0f;
    const binary = (
        ((digest[offset] & 0x7f) << 24)
        | ((digest[offset + 1] & 0xff) << 16)
        | ((digest[offset + 2] & 0xff) << 8)
        | (digest[offset + 3] & 0xff)
    );
    const modulo = 10 ** AUTHENTICATOR_TOTP_DIGITS;
    return String(binary % modulo).padStart(AUTHENTICATOR_TOTP_DIGITS, '0');
};

const resolveItemFolder = (item) => {
    if (!item) return '';
    const itemType = item.itemType || 'login';
    const rawFolder = itemType === 'note'
        ? (item.noteFolder || item.folder || '')
        : itemType === 'sshkey'
            ? (item.sshFolder || item.folder || '')
            : itemType === 'identity'
                ? (item.identityFolder || item.folder || '')
                : itemType === 'card'
                    ? (item.cardFolder || item.folder || '')
                    : (item.folder || '');
    if (!rawFolder || rawFolder === 'nofolder') return '';
    return rawFolder;
};

const COMMON_WEAK_SECRETS = new Set([
    'password',
    'password123',
    '123456',
    '12345678',
    '123456789',
    'qwerty',
    'qwerty123',
    'admin',
    'admin123',
    'letmein',
    'welcome',
    'iloveyou',
    'abc123',
]);

const toContextTokens = (...values) => {
    const tokens = values
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .match(/[a-z0-9]+/g) || [];

    return Array.from(
        new Set(tokens.filter((token) => token.length >= 3))
    );
};

const normalizeVaultSearchToken = (value = '') => String(value || '').trim().toLowerCase();

const buildVaultSearchIndexValue = (item) => [
    normalizeVaultSearchToken(item?.title),
    normalizeVaultSearchToken(item?.username),
    normalizeVaultSearchToken(item?.sshFingerprint),
].filter(Boolean).join('\n');

const buildVaultSearchIndexMap = (items = []) => {
    const next = {};
    (Array.isArray(items) ? items : []).forEach((item) => {
        const itemId = String(item?.id || '').trim();
        if (!itemId) return;
        next[itemId] = buildVaultSearchIndexValue(item);
    });
    return next;
};

const hasSequentialRun = (secret = '', runLength = 4) => {
    const normalized = (secret || '').toLowerCase();
    if (normalized.length < runLength) return false;

    for (let i = 0; i <= normalized.length - runLength; i += 1) {
        let ascending = true;
        let descending = true;
        for (let j = 1; j < runLength; j += 1) {
            const diff = normalized.charCodeAt(i + j) - normalized.charCodeAt(i + j - 1);
            if (diff !== 1) ascending = false;
            if (diff !== -1) descending = false;
        }
        if (ascending || descending) return true;
    }

    return false;
};

const scoreLoginSecret = (secret = '', contextTokens = []) => {
    const value = secret.trim();
    if (!value) return 'weak';

    const lower = value.toLowerCase();
    if (COMMON_WEAK_SECRETS.has(lower)) return 'weak';

    let score = 0;
    if (value.length >= 8) score += 20;
    if (value.length >= 12) score += 20;
    if (value.length >= 16) score += 20;
    if (value.length >= 20) score += 10;

    const hasLower = /[a-z]/.test(value);
    const hasUpper = /[A-Z]/.test(value);
    const hasNumber = /[0-9]/.test(value);
    const hasSymbol = /[^A-Za-z0-9]/.test(value);
    const classCount = [hasLower, hasUpper, hasNumber, hasSymbol].filter(Boolean).length;
    score += classCount * 10;

    if (/^(.)\1{3,}$/.test(value)) score -= 25;
    if (/^\d+$/.test(value) || /^[a-zA-Z]+$/.test(value)) score -= 15;
    if (hasSequentialRun(value)) score -= 15;

    if (contextTokens.some((token) => token && lower.includes(token))) {
        score -= 15;
    }

    if (score >= 70) return 'strong';
    if (score >= 45) return 'medium';
    return 'weak';
};

const getSecurityContextForItem = (item) => {
    if (!item || item.decryptError) {
        return { secret: '', reuseKey: '', contextTokens: [] };
    }

    const itemType = item.itemType || 'login';
    const secret = itemType === 'login'
        ? String(item.password || '').trim()
        : '';

    if (!secret || secret === 'Unable to decrypt' || secret === HIDDEN_PASSWORD) {
        return {
            secret: '',
            reuseKey: '',
            contextTokens: toContextTokens(item.title, item.username, extractDomain(item.url)),
        };
    }

    const contextTokens = toContextTokens(
        item.title,
        item.username,
        extractDomain(item.url)
    );

    return {
        secret,
        reuseKey: secret.toLowerCase(),
        contextTokens,
    };
};

const buildSecurityStatusMap = (items = []) => {
    const reusableCount = new Map();
    const contexts = (Array.isArray(items) ? items : []).map((item) => {
        const ctx = getSecurityContextForItem(item);
        const itemType = item.itemType || 'login';
        if (itemType === 'login' && ctx.reuseKey) {
            reusableCount.set(ctx.reuseKey, (reusableCount.get(ctx.reuseKey) || 0) + 1);
        }
        return { id: item.id, itemType, ...ctx };
    });

    const statusMap = {};

    contexts.forEach((ctx) => {
        if (ctx.itemType !== 'login') {
            statusMap[ctx.id] = 'na';
            return;
        }

        if (!ctx.secret) {
            statusMap[ctx.id] = 'weak';
            return;
        }

        if (ctx.reuseKey && (reusableCount.get(ctx.reuseKey) || 0) > 1) {
            statusMap[ctx.id] = 'reused';
            return;
        }

        statusMap[ctx.id] = scoreLoginSecret(ctx.secret, ctx.contextTokens);
    });

    return statusMap;
};

const VaultRow = React.lazy(() => import('./vault/VaultRow'));
const VaultFolderModal = React.lazy(() => import('@/components/vault/VaultFolderModal'));
const VaultAddFolderModal = React.lazy(() => import('@/components/vault/VaultAddFolderModal'));
const VaultConfirmDialog = React.lazy(() => import('@/components/vault/VaultConfirmDialog'));

const Vault = () => {
    const location = useLocation();
    const { isUnlocked, encryptSecret, getItemEncryptor, decryptItemSecret } = useVaultKey();
    const [items, setItems] = useState([]);
    const [search, setSearch] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [showForm, setShowForm] = useState(false);
    const [formMode, setFormMode] = useState('login');
    const [editingId, setEditingId] = useState(null);
    const [editingOriginalLoginPassword, setEditingOriginalLoginPassword] = useState('');
    const [showNewMenu, setShowNewMenu] = useState(false);
    const [activeFilter, setActiveFilter] = useState('all');
    const newMenuRef = useRef(null);

    const [formData, setFormData] = useState(emptyLoginForm);
    const [cardFormData, setCardFormData] = useState(emptyCardForm);
    const [identityFormData, setIdentityFormData] = useState(emptyIdentityForm);
    const [noteFormData, setNoteFormData] = useState(emptyNoteForm);
    const [sshFormData, setSshFormData] = useState(emptySshForm);
    const [showPasswordMap, setShowPasswordMap] = useState({});
    const [copiedMap, setCopiedMap] = useState({});
    const [selectedIds, setSelectedIds] = useState([]);
    const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
    const [headerMenuPos, setHeaderMenuPos] = useState({ top: 0, left: 0 });
    const headerMenuBtnRef = useRef(null);
    const headerMenuRef = useRef(null);
    const [showGeneratorPanel, setShowGeneratorPanel] = useState(false);
    const [genInclude, setGenInclude] = useState({ upper: true, lower: true, numbers: true, special: true });
    const [genAvoidAmbiguous, setGenAvoidAmbiguous] = useState(false);
    const [genLength, setGenLength] = useState(20);
    const [showCardSecretMap, setShowCardSecretMap] = useState({ number: false, cvv: false });
    const [showIdentitySecretMap, setShowIdentitySecretMap] = useState({ ssn: false, passportNumber: false });
    const [showSshPrivate, setShowSshPrivate] = useState(false);
    const [passwordPwnedCheck, setPasswordPwnedCheck] = useState({
        status: 'idle',
        count: 0,
        unavailable: false,
    });
    const [authenticatorPreview, setAuthenticatorPreview] = useState({
        status: 'idle',
        code: '',
        secondsRemaining: AUTHENTICATOR_TOTP_STEP_SECONDS,
    });
    const [travelModeState, setTravelModeState] = useState(() => readTravelModeState());
    const [pwnedStatusById, setPwnedStatusById] = useState({});
    const [sshGenerating, setSshGenerating] = useState(false);
    const [editingMeta, setEditingMeta] = useState(null);
    const [confirmDialog, setConfirmDialog] = useState({
        open: false,
        title: '',
        description: '',
        confirmLabel: 'Confirm',
        variant: 'danger',
        onConfirm: null,
    });
    const [stepUpChallenge, setStepUpChallenge] = useState(null);
    const [stepUpCode, setStepUpCode] = useState('');
    const [stepUpRecoveryCode, setStepUpRecoveryCode] = useState('');
    const [useStepUpRecovery, setUseStepUpRecovery] = useState(false);
    const [stepUpBusy, setStepUpBusy] = useState(false);
    const [sensitiveRevealStepUpUntil, setSensitiveRevealStepUpUntil] = useState(0);
    const pendingStepUpReplayRef = useRef(null);
    const passwordRevealTimestampsRef = useRef([]);
    const [sectionOpen, setSectionOpen] = useState({
        vaults: true,
        items: true,
        folders: true,
    });
    const [folders, setFolders] = useState([]);
    const [searchIndexById, setSearchIndexById] = useState({});
    const [showFolderModal, setShowFolderModal] = useState(false);
    const [showAddFolderModal, setShowAddFolderModal] = useState(false);
    const [addFolderValue, setAddFolderValue] = useState('');
    const [addFolderError, setAddFolderError] = useState('');
    const [addFolderSaving, setAddFolderSaving] = useState(false);
    const [newFolderName, setNewFolderName] = useState('');
    const [folderError, setFolderError] = useState('');
    const folderInputRef = useRef(null);

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const type = (params.get('type') || '').toLowerCase();
        const security = (params.get('security') || '').toLowerCase();
        if (type === 'all' || type === 'login' || type === 'card' || type === 'identity' || type === 'note' || type === 'sshkey') {
            setActiveFilter(type);
            return;
        }
        if (security === 'weak' || security === 'reused' || security === 'pwned') {
            setActiveFilter(security);
        }
    }, [location.search]);

    useEffect(() => onTravelModeStateUpdated((nextState) => {
        setTravelModeState(nextState);
    }), []);

    useEffect(() => {
        const handler = (e) => {
            if (newMenuRef.current && !newMenuRef.current.contains(e.target)) {
                setShowNewMenu(false);
            }
            if (headerMenuRef.current && !headerMenuRef.current.contains(e.target) &&
                headerMenuBtnRef.current && !headerMenuBtnRef.current.contains(e.target)) {
                setHeaderMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    useEffect(() => {
        if (!showFolderModal) return;
        const id = window.setTimeout(() => {
            folderInputRef.current?.focus();
        }, 0);
        return () => window.clearTimeout(id);
    }, [showFolderModal]);

    useEffect(() => {
        if (!headerMenuOpen) return;
        const handler = () => setHeaderMenuOpen(false);
        window.addEventListener('scroll', handler, true);
        return () => window.removeEventListener('scroll', handler, true);
    }, [headerMenuOpen]);

    const getAuthConfig = () => {
        return { headers: { } };
    };

    const resolveEncryptorSeed = (itemId = null) => {
        if (!itemId) return null;
        const existing = items.find((entry) => entry.id === itemId);
        if (!existing) return null;
        if (!existing.wrappedItemKey || !existing.itemKeyWrapNonce) {
            return null;
        }
        return {
            wrappedItemKey: existing.wrappedItemKey,
            itemKeyWrapNonce: existing.itemKeyWrapNonce,
            itemEncVersion: existing.itemEncVersion,
        };
    };

    const withEnvelopePayload = (payload, encryptor) => ({
        ...payload,
        wrappedItemKey: encryptor.wrappedItemKey,
        itemKeyWrapNonce: encryptor.itemKeyWrapNonce,
        itemEncVersion: encryptor.itemEncVersion,
    });

    const normalizeItemEncVersion = (value) => (
        Number.isInteger(value) && Number(value) > 0 ? Number(value) : 1
    );

    const buildItemFieldAad = ({ itemId, itemType, fieldName, itemEncVersion }) => {
        const safeItemId = String(itemId || '').trim();
        if (!safeItemId) return null;
        const safeVersion = normalizeItemEncVersion(itemEncVersion);
        if (safeVersion < 2) return null;
        return buildVaultFieldAad({
            vaultId: PERSONAL_VAULT_BINDING_ID,
            itemId: safeItemId,
            itemType: String(itemType || 'login') || 'login',
            fieldName,
            encryptionVersion: safeVersion,
        });
    };

    const createFieldEncryptor = (encryptor, itemId, itemType = 'login') => (fieldName, value) => (
        encryptor.encrypt(
            value,
            buildItemFieldAad({
                itemId,
                itemType,
                fieldName,
                itemEncVersion: encryptor.itemEncVersion,
            })
        )
    );

    const encryptFolderValueForPayload = async (folderValue, encryptField) => {
        const safeFolder = sanitizeFolderValue(folderValue);
        if (!safeFolder) return null;
        const encryptedFolder = await encryptField('folderEncrypted', safeFolder);
        return encodeVaultFolderEnvelope(encryptedFolder.ciphertext, encryptedFolder.nonce);
    };

    const generateVaultItemId = () => {
        if (typeof crypto?.randomUUID === 'function') {
            return crypto.randomUUID();
        }
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = Array.from(bytes, (entry) => entry.toString(16).padStart(2, '0')).join('');
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    };

    const fetchItems = async ({ trash = false } = {}) => {
        if (!isUnlocked) { setItems([]); setLoading(false); return; }
        try {
            setLoading(true);
            const res = await axios.get(
                apiUrl(`/api/vault${trash ? '?trash=1' : ''}`),
                getAuthConfig()
            );
            const decryptedItems = await Promise.all(
                (Array.isArray(res.data) ? res.data : []).map(async (item) => {
                    try {
                        const resolvedItemType = typeof item.itemType === 'string' && item.itemType.trim().length > 0
                            ? item.itemType
                            : 'login';
                        const resolvedEncVersion = normalizeItemEncVersion(item.itemEncVersion);
                        const aadFor = (fieldName) => buildItemFieldAad({
                            itemId: item.id,
                            itemType: resolvedItemType,
                            fieldName,
                            itemEncVersion: resolvedEncVersion,
                        });
                        const folderEnvelope = decodeVaultFolderEnvelope(item.folder);
                        const [title, username, password, url, notes, authenticatorKey] = await Promise.all([
                            decryptItemSecret(item, item.siteEncrypted, item.siteNonce, aadFor('siteEncrypted')),
                            decryptItemSecret(item, item.usernameEncrypted, item.usernameNonce, aadFor('usernameEncrypted')),
                            decryptItemSecret(item, item.passwordEncrypted, item.passwordNonce, aadFor('passwordEncrypted')),
                            item.urlEncrypted && item.urlNonce
                                ? decryptItemSecret(item, item.urlEncrypted, item.urlNonce, aadFor('urlEncrypted'))
                                : Promise.resolve(''),
                            item.notesEncrypted && item.notesNonce
                                ? decryptItemSecret(item, item.notesEncrypted, item.notesNonce, aadFor('notesEncrypted'))
                                : Promise.resolve(''),
                            item.totpSecretEncrypted && item.totpSecretNonce
                                ? decryptItemSecret(item, item.totpSecretEncrypted, item.totpSecretNonce, aadFor('totpSecretEncrypted'))
                                : Promise.resolve(''),
                        ]);
                        let resolvedFolder = '';
                        if (folderEnvelope) {
                            try {
                                resolvedFolder = await decryptItemSecret(
                                    item,
                                    folderEnvelope.ciphertext,
                                    folderEnvelope.nonce,
                                    aadFor('folderEncrypted'),
                                );
                            } catch {
                                resolvedFolder = '';
                            }
                        } else if (typeof item.folder === 'string') {
                            resolvedFolder = item.folder;
                        }
                        const normalizedFolder = sanitizeFolderValue(resolvedFolder);
                        const cardMeta = parseCardMeta(url);
                        if (cardMeta?.itemType === 'card') {
                            return {
                                ...item,
                                title,
                                username,
                                password,
                                url: '',
                                notes,
                                itemType: 'card',
                                cardholderName: username,
                                cardNumber: password,
                                cardBrand: cardMeta.brand || '',
                                cardExpMonth: cardMeta.expMonth || '',
                                cardExpYear: cardMeta.expYear || '',
                                cardCvv: cardMeta.cvv || '',
                                cardReprompt: Boolean(cardMeta.reprompt),
                                folder: normalizedFolder || '',
                                cardFolder: normalizedFolder || '',
                                decryptError: false
                            };
                        }
                        const identityMeta = parseIdentityMeta(url);
                        if (identityMeta?.itemType === 'identity') {
                            return {
                                ...item,
                                title,
                                username,
                                password,
                                url: '',
                                notes,
                                itemType: 'identity',
                                identityTitle: identityMeta.title || '',
                                identityFirstName: identityMeta.firstName || '',
                                identityMiddleName: identityMeta.middleName || '',
                                identityLastName: identityMeta.lastName || '',
                                identityUsername: identityMeta.username || '',
                                identityCompany: identityMeta.company || '',
                                identitySsn: identityMeta.ssn || password || '',
                                identityPassportNumber: identityMeta.passportNumber || '',
                                identityLicenseNumber: identityMeta.licenseNumber || '',
                                identityEmail: identityMeta.email || '',
                                identityPhone: identityMeta.phone || '',
                                identityAddress1: identityMeta.address1 || '',
                                identityAddress2: identityMeta.address2 || '',
                                identityAddress3: identityMeta.address3 || '',
                                identityCity: identityMeta.city || '',
                                identityState: identityMeta.state || '',
                                identityPostalCode: identityMeta.postalCode || '',
                                identityCountry: identityMeta.country || '',
                                identityReprompt: Boolean(identityMeta.reprompt),
                                folder: normalizedFolder || '',
                                identityFolder: identityMeta.folder || normalizedFolder || '',
                                decryptError: false,
                            };
                        }
                        const noteMeta = parseNoteMeta(url);
                        if (noteMeta?.itemType === 'note') {
                            return {
                                ...item,
                                title,
                                username: '',
                                password: '',
                                url: '',
                                notes,
                                itemType: 'note',
                                folder: normalizedFolder || '',
                                noteFolder: noteMeta.folder || normalizedFolder || '',
                                noteReprompt: Boolean(noteMeta.reprompt),
                                decryptError: false,
                            };
                        }
                        const sshMeta = parseSshMeta(url);
                        if (sshMeta?.itemType === 'sshkey' || item.itemType === 'sshkey') {
                            return {
                                ...item,
                                title,
                                username,
                                password,
                                url: '',
                                notes,
                                itemType: 'sshkey',
                                sshPrivateKey: password || '',
                                sshPublicKey: username || '',
                                sshFingerprint: sshMeta.fingerprint || item.fingerprint || '',
                                sshFavorite: typeof item.favorite === 'boolean' ? item.favorite : Boolean(sshMeta.favorite),
                                folder: normalizedFolder || '',
                                sshFolder: normalizedFolder || sshMeta.folder || '',
                                decryptError: false,
                            };
                        }
                        return {
                            ...item,
                            title,
                            username,
                            password,
                            authenticatorKey: normalizeAuthenticatorSecret(authenticatorKey || ''),
                            url,
                            notes,
                            itemType: 'login',
                            folder: normalizedFolder || '',
                            decryptError: false,
                        };
                    } catch {
                        return {
                            ...item,
                            title: 'Unable to decrypt',
                            username: '',
                            password: 'Unable to decrypt',
                            authenticatorKey: '',
                            url: '',
                            notes: '',
                            itemType: 'login',
                            decryptError: true,
                        };
                    }
                })
            );
            setItems(decryptedItems);
            setError(null);
        } catch (err) {
            if (err?.response?.status === 401 || err?.response?.status === 400) {
                clearAuthToken();
                setError('Session expired. Please log in again.');
            } else {
                setError('Failed to fetch vault items');
            }
        }
        finally { setLoading(false); }
    };

    const visibleItems = useMemo(() => {
        if (!travelModeState.enabled) return items;
        if (activeFilter === 'trash') return items;
        const hiddenIds = getTravelModeHiddenIdSet(travelModeState);
        if (!hiddenIds.size) return items;
        return items.filter((item) => !hiddenIds.has(String(item.id)));
    }, [activeFilter, items, travelModeState]);

    useEffect(() => {
        if (!isUnlocked) {
            setSearchIndexById({});
            return;
        }
        setSearchIndexById(buildVaultSearchIndexMap(visibleItems));
    }, [isUnlocked, visibleItems]);

    const lastTrashModeRef = useRef(false);
    const initialFetchRef = useRef(false);
    useEffect(() => {
        if (!isUnlocked) {
            initialFetchRef.current = false;
            lastTrashModeRef.current = false;
            setItems([]);
            setLoading(false);
            setError(null);
            setSearch('');
            setShowForm(false);
            setShowNewMenu(false);
            setEditingId(null);
            setEditingMeta(null);
            setEditingOriginalLoginPassword('');
            setHeaderMenuOpen(false);
            setCopiedMap({});
            setShowPasswordMap({});
            setSelectedIds([]);
            setFormMode('login');
            setFormData(emptyLoginForm);
            setCardFormData(emptyCardForm);
            setIdentityFormData(emptyIdentityForm);
            setNoteFormData(emptyNoteForm);
            setSshFormData(emptySshForm);
            setShowGeneratorPanel(false);
            setShowCardSecretMap({ number: false, cvv: false });
            setShowIdentitySecretMap({ ssn: false, passportNumber: false });
            setShowSshPrivate(false);
            setPasswordPwnedCheck({ status: 'idle', count: 0, unavailable: false });
            setAuthenticatorPreview({
                status: 'idle',
                code: '',
                secondsRemaining: AUTHENTICATOR_TOTP_STEP_SECONDS,
            });
            setPwnedStatusById({});
            setFolders([]);
            setSearchIndexById({});
            setAddFolderValue('');
            setAddFolderError('');
            setNewFolderName('');
            setFolderError('');
        }
    }, [isUnlocked]);

    useEffect(() => {
        setSelectedIds([]);
    }, [activeFilter]);
    useEffect(() => {
        if (!isUnlocked) return;
        const isTrash = activeFilter === 'trash';
        if (!initialFetchRef.current) {
            initialFetchRef.current = true;
            lastTrashModeRef.current = isTrash;
            fetchItems({ trash: isTrash });
            return;
        }
        if (isTrash !== lastTrashModeRef.current) {
            lastTrashModeRef.current = isTrash;
            fetchItems({ trash: isTrash });
        }
    }, [activeFilter, isUnlocked]);

    useEffect(() => {
        if (!items.length) return;
        setFolders((prev) => {
            const merged = [...prev];
            let changed = false;
            items.forEach((item) => {
                const folderName = normalizeFolderLabel(resolveItemFolder(item));
                if (!folderName) return;
                const exists = merged.some((entry) => entry.toLowerCase() === folderName.toLowerCase());
                if (!exists) {
                    merged.push(folderName);
                    changed = true;
                }
            });
            if (!changed) return prev;
            return merged.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
        });
    }, [items]);

    useEffect(() => {
        if (formMode !== 'login' || !showForm) {
            setPasswordPwnedCheck({ status: 'idle', count: 0, unavailable: false });
            return;
        }

        const password = String(formData.password || '').trim();
        if (!password || password === 'Unable to decrypt') {
            setPasswordPwnedCheck({ status: 'idle', count: 0, unavailable: false });
            return;
        }

        let active = true;
        setPasswordPwnedCheck((prev) => ({ ...prev, status: 'checking', unavailable: false }));

        const timeoutId = window.setTimeout(async () => {
            const result = await checkPasswordWithPwned(password);
            if (!active) return;
            if (result.unavailable) {
                setPasswordPwnedCheck({ status: 'unavailable', count: 0, unavailable: true });
                return;
            }
            if (result.pwned) {
                setPasswordPwnedCheck({ status: 'pwned', count: result.count, unavailable: false });
                return;
            }
            setPasswordPwnedCheck({ status: 'safe', count: 0, unavailable: false });
        }, 450);

        return () => {
            active = false;
            window.clearTimeout(timeoutId);
        };
    }, [formData.password, formMode, showForm]);

    useEffect(() => {
        if (formMode !== 'login' || !showForm) {
            setAuthenticatorPreview({
                status: 'idle',
                code: '',
                secondsRemaining: AUTHENTICATOR_TOTP_STEP_SECONDS,
            });
            return;
        }

        const secret = normalizeAuthenticatorSecret(formData.authenticatorKey || '');
        if (!secret) {
            setAuthenticatorPreview({
                status: 'idle',
                code: '',
                secondsRemaining: AUTHENTICATOR_TOTP_STEP_SECONDS,
            });
            return;
        }

        if (!isLikelyAuthenticatorSecret(secret)) {
            setAuthenticatorPreview({
                status: 'invalid',
                code: '',
                secondsRemaining: AUTHENTICATOR_TOTP_STEP_SECONDS,
            });
            return;
        }

        let active = true;
        const updateTotpPreview = async () => {
            try {
                const now = Date.now();
                const code = await generateAuthenticatorTotpCode(secret, now);
                if (!active) return;
                const stepPosition = Math.floor(now / 1000) % AUTHENTICATOR_TOTP_STEP_SECONDS;
                const secondsRemaining = AUTHENTICATOR_TOTP_STEP_SECONDS - stepPosition;
                setAuthenticatorPreview({
                    status: 'ready',
                    code,
                    secondsRemaining: secondsRemaining || AUTHENTICATOR_TOTP_STEP_SECONDS,
                });
            } catch {
                if (!active) return;
                setAuthenticatorPreview({
                    status: 'invalid',
                    code: '',
                    secondsRemaining: AUTHENTICATOR_TOTP_STEP_SECONDS,
                });
            }
        };

        void updateTotpPreview();
        const intervalId = window.setInterval(() => {
            void updateTotpPreview();
        }, 1000);

        return () => {
            active = false;
            window.clearInterval(intervalId);
        };
    }, [formData.authenticatorKey, formMode, showForm]);

    useEffect(() => {
        let active = true;
        const loginItems = visibleItems.filter((item) => {
            const itemType = item.itemType || 'login';
            const password = String(item.password || '').trim();
            return (
                itemType === 'login'
                && !item.decryptError
                && Boolean(password)
                && password !== 'Unable to decrypt'
            );
        });

        if (loginItems.length === 0) {
            setPwnedStatusById({});
            return () => { active = false; };
        }

        const uniquePasswords = Array.from(
            new Set(
                loginItems
                    .map((item) => String(item.password || '').trim())
                    .filter(Boolean)
            )
        );

        if (uniquePasswords.length === 0) {
            setPwnedStatusById({});
            return () => { active = false; };
        }

        const syncPwnedStatuses = async () => {
            try {
                const { countsByPassword, unavailable } = await checkPasswordsBatch(uniquePasswords);
                if (!active) return;
                const next = {};
                loginItems.forEach((item) => {
                    const password = String(item.password || '').trim();
                    const count = Number(countsByPassword[password]) || 0;
                    next[item.id] = unavailable ? 'unknown' : (count > 0 ? 'pwned' : 'clean');
                });
                setPwnedStatusById(next);
            } catch {
                if (!active) return;
                setPwnedStatusById({});
            }
        };

        syncPwnedStatuses();

        return () => {
            active = false;
        };
    }, [visibleItems]);

    useEffect(() => {
        let active = true;
        const updateFingerprint = async () => {
            const candidate = sshFormData.publicKey || '';
            if (!candidate.trim()) {
                if (active) {
                    setSshFormData((prev) => ({ ...prev, fingerprint: '' }));
                }
                return;
            }
            const publicKeyBytes = extractSshPublicKeyBytes(candidate);
            if (!publicKeyBytes) return;
            try {
                const fingerprint = await createSshFingerprint(publicKeyBytes);
                if (active) {
                    setSshFormData((prev) => ({ ...prev, fingerprint }));
                }
            } catch {
                // Ignore fingerprint errors.
            }
        };
        updateFingerprint();
        return () => {
            active = false;
        };
    }, [sshFormData.publicKey]);

    useEffect(() => {
        if (formMode !== 'sshkey') return;
        if (editingId) return;
        if (sshFormData.privateKey || sshFormData.publicKey) return;
        generateSshKeyPair();
    }, [formMode, editingId, sshFormData.privateKey, sshFormData.publicKey]);

    const handleInputChange = (e) => setFormData({ ...formData, [e.target.name]: e.target.value });
    const handleCardInputChange = (e) => {
        const { name, type, checked, value } = e.target;
        setCardFormData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
    };
    const handleIdentityInputChange = (e) => {
        const { name, type, checked, value } = e.target;
        setIdentityFormData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
    };
    const handleSshInputChange = (e) => {
        const { name, type, checked, value } = e.target;
        setSshFormData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
    };
    const handleNoteInputChange = (e) => {
        const { name, type, checked, value } = e.target;
        setNoteFormData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
    };
    const toggleCardSecretVisibility = async (field) => {
        const isShowing = Boolean(showCardSecretMap[field]);
        if (isShowing) {
            setShowCardSecretMap((prev) => ({ ...prev, [field]: false }));
            return;
        }

        const revealField = () => {
            setShowCardSecretMap((prev) => ({ ...prev, [field]: true }));
        };
        if (hasFreshSensitiveRevealStepUp()) {
            revealField();
            return;
        }
        await launchStepUpFlow('vault_sensitive_reveal', revealField);
    };

    const toggleIdentitySecretVisibility = async (field) => {
        const isShowing = Boolean(showIdentitySecretMap[field]);
        if (isShowing) {
            setShowIdentitySecretMap((prev) => ({ ...prev, [field]: false }));
            return;
        }

        const revealField = () => {
            setShowIdentitySecretMap((prev) => ({ ...prev, [field]: true }));
        };
        if (hasFreshSensitiveRevealStepUp()) {
            revealField();
            return;
        }
        await launchStepUpFlow('vault_sensitive_reveal', revealField);
    };

    const getVaultActionError = (err, fallbackMessage) => {
        const status = err?.response?.status;
        const apiError = err?.response?.data?.error;
        if (status === 404 && !apiError) {
            return 'Backend route missing. Restart backend server and try again.';
        }
        return apiError || err?.message || fallbackMessage;
    };

    const formatStepUpDateTime = useCallback((value) => {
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
    }, []);

    const resetStepUpState = useCallback(() => {
        setStepUpChallenge(null);
        setStepUpCode('');
        setStepUpRecoveryCode('');
        setUseStepUpRecovery(false);
        setStepUpBusy(false);
        pendingStepUpReplayRef.current = null;
    }, []);

    const launchStepUpFlow = useCallback(async (action, replayAction) => {
        try {
            const challenge = await requestStepUpChallenge(action);
            pendingStepUpReplayRef.current = typeof replayAction === 'function' ? replayAction : null;
            setStepUpChallenge(challenge);
            setStepUpCode('');
            setStepUpRecoveryCode('');
            setUseStepUpRecovery(false);
        } catch (error) {
            toast.error(getVaultActionError(error, 'Unable to start step-up challenge.'));
        }
    }, []);

    const maybeHandleStepUpError = useCallback(async (error, replayAction) => {
        if (!axios.isAxiosError(error)) return false;
        if (error.response?.status !== 403) return false;
        if (!error.response?.data?.stepUpRequired) return false;
        const action = String(error.response?.data?.action || '').trim();
        if (!action) return false;
        await launchStepUpFlow(action, replayAction);
        return true;
    }, [launchStepUpFlow]);

    const handleVerifyStepUpCode = useCallback(async () => {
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
            const replayAction = pendingStepUpReplayRef.current;
            if (stepUpChallenge.action === 'vault_sensitive_reveal') {
                setSensitiveRevealStepUpUntil(Date.now() + SENSITIVE_REVEAL_STEP_UP_WINDOW_MS);
            }
            resetStepUpState();
            toast.success('Step-up verified.');
            if (typeof replayAction === 'function') {
                await replayAction();
            }
        } catch (error) {
            toast.error(getVaultActionError(error, 'Step-up verification failed.'));
            setStepUpBusy(false);
        }
    }, [resetStepUpState, stepUpChallenge, stepUpCode, stepUpRecoveryCode]);

    const handleVerifyStepUpPasskey = useCallback(async () => {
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
                assertion,
                optionsPayload.challengeId,
            );
            await verifyPasskeyAssertion(payload);
            const replayAction = pendingStepUpReplayRef.current;
            if (stepUpChallenge.action === 'vault_sensitive_reveal') {
                setSensitiveRevealStepUpUntil(Date.now() + SENSITIVE_REVEAL_STEP_UP_WINDOW_MS);
            }
            resetStepUpState();
            toast.success('Passkey step-up verified.');
            if (typeof replayAction === 'function') {
                await replayAction();
            }
        } catch (error) {
            toast.error(getVaultActionError(error, 'Passkey step-up failed.'));
            setStepUpBusy(false);
        }
    }, [resetStepUpState, stepUpChallenge]);

    const hasFreshSensitiveRevealStepUp = useCallback(
        () => sensitiveRevealStepUpUntil > Date.now(),
        [sensitiveRevealStepUpUntil],
    );

    const recordPasswordRevealAttempt = useCallback(() => {
        const now = Date.now();
        const recent = passwordRevealTimestampsRef.current.filter(
            (timestamp) => (now - timestamp) <= PASSWORD_REVEAL_WINDOW_MS,
        );
        recent.push(now);
        passwordRevealTimestampsRef.current = recent;
    }, []);

    const shouldRequirePasswordRevealStepUp = useCallback(() => {
        const now = Date.now();
        const recent = passwordRevealTimestampsRef.current.filter(
            (timestamp) => (now - timestamp) <= PASSWORD_REVEAL_WINDOW_MS,
        );
        passwordRevealTimestampsRef.current = recent;
        return recent.length >= PASSWORD_REVEAL_STEP_UP_THRESHOLD;
    }, []);

    const normalizeActivityItemType = (itemType) => {
        const value = typeof itemType === 'string' ? itemType.trim().toLowerCase() : '';
        return value || 'login';
    };

    const resolveActivityTargetLabel = (itemType, title) => {
        const cleanTitle = typeof title === 'string' ? title.trim() : '';
        if (cleanTitle) return cleanTitle;
        return `${normalizeActivityItemType(itemType)} item`;
    };

    const appendVaultActivity = ({
        action,
        status = 'success',
        itemType = 'login',
        itemId = null,
        title = '',
        metadata = null,
    }) => {
        appendLocalActivityEvent({
            category: 'vault',
            action,
            status,
            targetType: normalizeActivityItemType(itemType),
            targetId: itemId || null,
            targetLabel: resolveActivityTargetLabel(itemType, title),
            metadata: {
                sourceFlow: 'vault_ui',
                ...(metadata || {}),
            },
        });
    };

    const sanitizeFolderValue = (value) => {
        const cleaned = normalizeFolderLabel(value || '');
        if (!cleaned || cleaned.toLowerCase() === 'nofolder') return '';
        return cleaned;
    };

    const closeAddFolderModal = () => {
        setShowAddFolderModal(false);
        setAddFolderValue('');
        setAddFolderError('');
        setAddFolderSaving(false);
    };

    const openAddFolderModal = () => {
        if (selectedIds.length === 0) {
            toast.error('Select at least one item first.');
            return;
        }
        setAddFolderError('');
        setAddFolderValue('nofolder');
        setShowAddFolderModal(true);
    };

    const sortedFolders = useMemo(() => {
        return [...folders].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    }, [folders]);

    const closeFolderModal = () => {
        setShowFolderModal(false);
        setNewFolderName('');
        setFolderError('');
    };

    const handleCreateFolder = (e) => {
        e.preventDefault();
        setFolderError('');
        const cleaned = sanitizeFolderValue(newFolderName);
        if (!cleaned) {
            setFolderError('Folder name is required.');
            return;
        }
        const exists = folders.some((entry) => entry.toLowerCase() === cleaned.toLowerCase());
        if (exists) {
            setFolderError('Folder already exists.');
            return;
        }
        const next = [...folders, cleaned].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
        setFolders(next);
        closeFolderModal();
        toast.success('Folder created');
    };

    const toggleSection = (key) => {
        setSectionOpen((prev) => ({ ...prev, [key]: !prev[key] }));
    };

    const closeConfirmDialog = () => {
        setConfirmDialog((prev) => ({ ...prev, open: false, onConfirm: null }));
    };

    const openConfirmDialog = ({ title, description, confirmLabel = 'Confirm', variant = 'danger', onConfirm }) => {
        setConfirmDialog({
            open: true,
            title,
            description,
            confirmLabel,
            variant,
            onConfirm,
        });
    };

    const [formError, setFormError] = useState(null);
    const [saving, setSaving] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (formMode === 'card') {
            await handleCardSubmit();
            return;
        }
        if (formMode === 'identity') {
            await handleIdentitySubmit();
            return;
        }
        if (formMode === 'note') {
            await handleNoteSubmit();
            return;
        }
        if (formMode === 'sshkey') {
            await handleSshSubmit();
            return;
        }
        setFormError(null);
        if (!isUnlocked) { setFormError('Vault is locked. Please unlock your vault first from the vault page.'); return; }
        if (formData.password === 'Unable to decrypt') { setFormError('Please enter a valid password before saving.'); return; }
        const normalizedPassword = String(formData.password || '').trim();
        if (!normalizedPassword) { setFormError('Password is required.'); return; }
        const normalizedAuthenticatorSecret = normalizeAuthenticatorSecret(formData.authenticatorKey || '');
        if (normalizedAuthenticatorSecret && !isLikelyAuthenticatorSecret(normalizedAuthenticatorSecret)) {
            setFormError('Authenticator key should be a valid base32 secret or an otpauth:// URI.');
            return;
        }
        setSaving(true);
        try {
            let securityRisk = null;
            let securityRiskCount = 0;
            setPasswordPwnedCheck((prev) => ({ ...prev, status: 'checking', unavailable: false }));
            const pwnedResult = await checkPasswordWithPwned(normalizedPassword);
            if (pwnedResult.unavailable) {
                setPasswordPwnedCheck({ status: 'unavailable', count: 0, unavailable: true });
                toast.warning('Compromised password check is unavailable right now. Saved with local validation only.');
            } else if (pwnedResult.pwned) {
                setPasswordPwnedCheck({ status: 'pwned', count: pwnedResult.count, unavailable: false });
                securityRisk = 'pwned_password';
                securityRiskCount = Number(pwnedResult.count) || 0;
                toast.warning(`Password breached (${pwnedResult.count.toLocaleString()} matches). Saving with risk flag.`);
            } else {
                setPasswordPwnedCheck({ status: 'safe', count: 0, unavailable: false });
            }

            const folderValue = sanitizeFolderValue(formData.folder);
            const encryptor = await getItemEncryptor(resolveEncryptorSeed(editingId));
            const targetItemId = editingId || generateVaultItemId();
            const encryptField = createFieldEncryptor(encryptor, targetItemId, 'login');
            const [sitePayload, usernamePayload, passwordPayload] = await Promise.all([
                encryptField('siteEncrypted', formData.title),
                encryptField('usernameEncrypted', formData.username || ''),
                encryptField('passwordEncrypted', formData.password),
            ]);
            const totpPayload = normalizedAuthenticatorSecret
                ? await encryptField('totpSecretEncrypted', normalizedAuthenticatorSecret)
                : null;
            const urlPayload = formData.url && formData.url.trim().length > 0
                ? await encryptField('urlEncrypted', formData.url.trim())
                : null;
            const notesPayload = formData.notes && formData.notes.trim().length > 0
                ? await encryptField('notesEncrypted', formData.notes.trim())
                : null;
            const encryptedFolder = await encryptFolderValueForPayload(folderValue, encryptField);
            const payload = withEnvelopePayload({
                siteEncrypted: sitePayload.ciphertext, siteNonce: sitePayload.nonce,
                usernameEncrypted: usernamePayload.ciphertext, usernameNonce: usernamePayload.nonce,
                passwordEncrypted: passwordPayload.ciphertext, passwordNonce: passwordPayload.nonce,
                totpSecretEncrypted: totpPayload ? totpPayload.ciphertext : null, totpSecretNonce: totpPayload ? totpPayload.nonce : null,
                urlEncrypted: urlPayload ? urlPayload.ciphertext : null, urlNonce: urlPayload ? urlPayload.nonce : null,
                notesEncrypted: notesPayload ? notesPayload.ciphertext : null, notesNonce: notesPayload ? notesPayload.nonce : null,
                itemType: 'login',
                folder: encryptedFolder,
                securityRisk,
                securityRiskCount,
            }, encryptor);
            if (!editingId) {
                payload.clientItemId = targetItemId;
            }
            let savedItem = null;
            if (editingId) {
                const response = await axios.put(apiUrl(`/api/vault/${editingId}`), payload, getAuthConfig());
                savedItem = response?.data || null;
            } else {
                const response = await axios.post(apiUrl('/api/vault'), payload, getAuthConfig());
                savedItem = response?.data || null;
            }

            const shouldPersistAuthenticator = Boolean(normalizedAuthenticatorSecret);
            const authenticatorPersisted = Boolean(
                savedItem
                && typeof savedItem.totpSecretEncrypted === 'string'
                && savedItem.totpSecretEncrypted.length > 0
                && typeof savedItem.totpSecretNonce === 'string'
                && savedItem.totpSecretNonce.length > 0
            );

            if (shouldPersistAuthenticator && !authenticatorPersisted) {
                setFormError('Authenticator key save failed. Restart the backend and try again.');
                toast.error('Authenticator key save failed. Restart backend and re-save.');
                return;
            }
            toast.success(securityRisk ? (editingId ? 'Login updated with risk flag' : 'Login saved with risk flag') : (editingId ? 'Login updated' : 'Login saved'));
            appendVaultActivity({
                action: editingId ? 'vault_password_changed' : 'vault_item_created',
                status: securityRisk ? 'warning' : 'success',
                itemType: 'login',
                itemId: savedItem?.id || editingId || null,
                title: formData.title || 'login item',
                metadata: {
                    securityRisk,
                    securityRiskCount,
                },
            });
            if (editingId) {
                appendLocalPasswordHistoryEvent({
                    action: 'vault_password_changed',
                    status: securityRisk ? 'warning' : 'success',
                    targetType: 'login',
                    targetId: savedItem?.id || editingId,
                    targetLabel: formData.title || 'login item',
                    metadata: {
                        securityRisk,
                        securityRiskCount,
                        passwordPairRedacted: true,
                        oldPasswordLength: typeof editingOriginalLoginPassword === 'string'
                            ? editingOriginalLoginPassword.length
                            : null,
                        newPasswordLength: normalizedPassword.length,
                    },
                    localPair: {
                        before: typeof editingOriginalLoginPassword === 'string'
                            ? editingOriginalLoginPassword
                            : null,
                        after: normalizedPassword,
                    },
                });
            } else {
                appendLocalPasswordHistoryEvent({
                    action: 'vault_item_created',
                    status: securityRisk ? 'warning' : 'success',
                    targetType: 'login',
                    targetId: savedItem?.id || null,
                    targetLabel: formData.title || 'login item',
                    metadata: {
                        securityRisk,
                        securityRiskCount,
                        newPasswordLength: normalizedPassword.length,
                    },
                    localPair: {
                        before: null,
                        after: normalizedPassword,
                    },
                });
            }
            await fetchItems(); resetForm();
        } catch (err) {
            setFormError(err?.response?.data?.error || 'Failed to save item.');
        } finally { setSaving(false); }
    };

    const handleCardSubmit = async () => {
        setFormError(null);
        if (!isUnlocked) { setFormError('Vault is locked. Please unlock your vault first from the vault page.'); return; }
        if (!cardFormData.title.trim()) { setFormError('Card item name is required.'); return; }
        if (!cardFormData.number.trim()) { setFormError('Card number is required.'); return; }
        setSaving(true);
        try {
            const folderValue = sanitizeFolderValue(cardFormData.folder);
            const cardMetaRaw = buildCardMeta(cardFormData);
            const encryptor = await getItemEncryptor(resolveEncryptorSeed(editingId));
            const targetItemId = editingId || generateVaultItemId();
            const encryptField = createFieldEncryptor(encryptor, targetItemId, 'card');
            const [sitePayload, cardholderPayload, cardNumberPayload, metaPayload] = await Promise.all([
                encryptField('siteEncrypted', cardFormData.title.trim()),
                encryptField('usernameEncrypted', cardFormData.cardholderName || ''),
                encryptField('passwordEncrypted', cardFormData.number),
                encryptField('urlEncrypted', cardMetaRaw),
            ]);
            const notesPayload = cardFormData.notes && cardFormData.notes.trim().length > 0
                ? await encryptField('notesEncrypted', cardFormData.notes.trim())
                : null;
            const encryptedFolder = await encryptFolderValueForPayload(folderValue, encryptField);
            const payload = withEnvelopePayload({
                siteEncrypted: sitePayload.ciphertext, siteNonce: sitePayload.nonce,
                usernameEncrypted: cardholderPayload.ciphertext, usernameNonce: cardholderPayload.nonce,
                passwordEncrypted: cardNumberPayload.ciphertext, passwordNonce: cardNumberPayload.nonce,
                urlEncrypted: metaPayload.ciphertext, urlNonce: metaPayload.nonce,
                notesEncrypted: notesPayload ? notesPayload.ciphertext : null, notesNonce: notesPayload ? notesPayload.nonce : null,
                itemType: 'card',
                folder: encryptedFolder,
            }, encryptor);
            if (!editingId) {
                payload.clientItemId = targetItemId;
            }
            let savedItem = null;
            if (editingId) {
                const response = await axios.put(apiUrl(`/api/vault/${editingId}`), payload, getAuthConfig());
                savedItem = response?.data || null;
                toast.success('Card updated');
            } else {
                const response = await axios.post(apiUrl('/api/vault'), payload, getAuthConfig());
                savedItem = response?.data || null;
                toast.success('Card saved');
            }
            appendVaultActivity({
                action: editingId ? 'vault_item_updated' : 'vault_item_created',
                status: 'success',
                itemType: 'card',
                itemId: savedItem?.id || editingId || null,
                title: cardFormData.title || 'card item',
            });
            await fetchItems();
            resetForm();
        } catch (err) {
            setFormError(err?.response?.data?.error || 'Failed to save card.');
        } finally {
            setSaving(false);
        }
    };

    const handleIdentitySubmit = async () => {
        setFormError(null);
        if (!isUnlocked) { setFormError('Vault is locked. Please unlock your vault first from the vault page.'); return; }
        if (!identityFormData.titleItem.trim()) { setFormError('Identity item name is required.'); return; }
        setSaving(true);
        try {
            const folderValue = sanitizeFolderValue(identityFormData.folder);
            const encryptor = await getItemEncryptor(resolveEncryptorSeed(editingId));
            const targetItemId = editingId || generateVaultItemId();
            const encryptField = createFieldEncryptor(encryptor, targetItemId, 'identity');
            const fullName = [identityFormData.firstName, identityFormData.middleName, identityFormData.lastName]
                .map((v) => v.trim())
                .filter(Boolean)
                .join(' ');
            const identityMetaRaw = buildIdentityMeta({ ...identityFormData, folder: folderValue });
            const [sitePayload, namePayload, ssnPayload, metaPayload] = await Promise.all([
                encryptField('siteEncrypted', identityFormData.titleItem.trim()),
                encryptField('usernameEncrypted', fullName || identityFormData.email || identityFormData.username || ''),
                encryptField('passwordEncrypted', identityFormData.ssn || ''),
                encryptField('urlEncrypted', identityMetaRaw),
            ]);
            const notesPayload = identityFormData.notes && identityFormData.notes.trim().length > 0
                ? await encryptField('notesEncrypted', identityFormData.notes.trim())
                : null;
            const encryptedFolder = await encryptFolderValueForPayload(folderValue, encryptField);
            const payload = withEnvelopePayload({
                siteEncrypted: sitePayload.ciphertext, siteNonce: sitePayload.nonce,
                usernameEncrypted: namePayload.ciphertext, usernameNonce: namePayload.nonce,
                passwordEncrypted: ssnPayload.ciphertext, passwordNonce: ssnPayload.nonce,
                urlEncrypted: metaPayload.ciphertext, urlNonce: metaPayload.nonce,
                notesEncrypted: notesPayload ? notesPayload.ciphertext : null, notesNonce: notesPayload ? notesPayload.nonce : null,
                itemType: 'identity',
                folder: encryptedFolder,
            }, encryptor);
            if (!editingId) {
                payload.clientItemId = targetItemId;
            }
            let savedItem = null;
            if (editingId) {
                const response = await axios.put(apiUrl(`/api/vault/${editingId}`), payload, getAuthConfig());
                savedItem = response?.data || null;
                toast.success('Identity updated');
            } else {
                const response = await axios.post(apiUrl('/api/vault'), payload, getAuthConfig());
                savedItem = response?.data || null;
                toast.success('Identity saved');
            }
            appendVaultActivity({
                action: editingId ? 'vault_item_updated' : 'vault_item_created',
                status: 'success',
                itemType: 'identity',
                itemId: savedItem?.id || editingId || null,
                title: identityFormData.titleItem || 'identity item',
            });
            await fetchItems();
            resetForm();
        } catch (err) {
            setFormError(err?.response?.data?.error || 'Failed to save identity.');
        } finally {
            setSaving(false);
        }
    };

    const handleNoteSubmit = async () => {
        setFormError(null);
        if (!isUnlocked) { setFormError('Vault is locked. Please unlock your vault first from the vault page.'); return; }
        if (!noteFormData.title.trim()) { setFormError('Note item name is required.'); return; }
        setSaving(true);
        try {
            const folderValue = sanitizeFolderValue(noteFormData.folder);
            const noteMetaRaw = buildNoteMeta({ ...noteFormData, folder: folderValue });
            const encryptor = await getItemEncryptor(resolveEncryptorSeed(editingId));
            const targetItemId = editingId || generateVaultItemId();
            const encryptField = createFieldEncryptor(encryptor, targetItemId, 'note');
            const [sitePayload, usernamePayload, passwordPayload, metaPayload] = await Promise.all([
                encryptField('siteEncrypted', noteFormData.title.trim()),
                encryptField('usernameEncrypted', ''),
                encryptField('passwordEncrypted', ''),
                encryptField('urlEncrypted', noteMetaRaw),
            ]);
            const notesPayload = noteFormData.notes && noteFormData.notes.trim().length > 0
                ? await encryptField('notesEncrypted', noteFormData.notes)
                : null;
            const encryptedFolder = await encryptFolderValueForPayload(folderValue, encryptField);
            const payload = withEnvelopePayload({
                siteEncrypted: sitePayload.ciphertext, siteNonce: sitePayload.nonce,
                usernameEncrypted: usernamePayload.ciphertext, usernameNonce: usernamePayload.nonce,
                passwordEncrypted: passwordPayload.ciphertext, passwordNonce: passwordPayload.nonce,
                urlEncrypted: metaPayload.ciphertext, urlNonce: metaPayload.nonce,
                notesEncrypted: notesPayload ? notesPayload.ciphertext : null, notesNonce: notesPayload ? notesPayload.nonce : null,
                itemType: 'note',
                folder: encryptedFolder,
            }, encryptor);
            if (!editingId) {
                payload.clientItemId = targetItemId;
            }
            let savedItem = null;
            if (editingId) {
                const response = await axios.put(apiUrl(`/api/vault/${editingId}`), payload, getAuthConfig());
                savedItem = response?.data || null;
                toast.success('Note updated');
            } else {
                const response = await axios.post(apiUrl('/api/vault'), payload, getAuthConfig());
                savedItem = response?.data || null;
                toast.success('Note saved');
            }
            appendVaultActivity({
                action: editingId ? 'vault_item_updated' : 'vault_item_created',
                status: 'success',
                itemType: 'note',
                itemId: savedItem?.id || editingId || null,
                title: noteFormData.title || 'note item',
            });
            await fetchItems();
            resetForm();
        } catch (err) {
            setFormError(err?.response?.data?.error || 'Failed to save note.');
        } finally {
            setSaving(false);
        }
    };

    const handleSshSubmit = async () => {
        setFormError(null);
        if (!isUnlocked) { setFormError('Vault is locked. Please unlock your vault first from the vault page.'); return; }
        if (!sshFormData.title.trim()) { setFormError('SSH key item name is required.'); return; }
        if (!sshFormData.privateKey.trim()) { setFormError('Private key is required.'); return; }
        if (!sshFormData.publicKey.trim()) { setFormError('Public key is required.'); return; }
        setSaving(true);
        try {
            const folderValue = sanitizeFolderValue(sshFormData.folder);
            const sshMetaRaw = buildSshMeta({ ...sshFormData, folder: folderValue });
            const encryptor = await getItemEncryptor(resolveEncryptorSeed(editingId));
            const targetItemId = editingId || generateVaultItemId();
            const encryptField = createFieldEncryptor(encryptor, targetItemId, 'sshkey');
            const [sitePayload, publicPayload, privatePayload, metaPayload] = await Promise.all([
                encryptField('siteEncrypted', sshFormData.title.trim()),
                encryptField('usernameEncrypted', sshFormData.publicKey.trim()),
                encryptField('passwordEncrypted', sshFormData.privateKey.trim()),
                encryptField('urlEncrypted', sshMetaRaw),
            ]);
            const notesPayload = sshFormData.notes && sshFormData.notes.trim().length > 0
                ? await encryptField('notesEncrypted', sshFormData.notes.trim())
                : null;
            const encryptedFolder = await encryptFolderValueForPayload(folderValue, encryptField);
            const payload = withEnvelopePayload({
                siteEncrypted: sitePayload.ciphertext, siteNonce: sitePayload.nonce,
                usernameEncrypted: publicPayload.ciphertext, usernameNonce: publicPayload.nonce,
                passwordEncrypted: privatePayload.ciphertext, passwordNonce: privatePayload.nonce,
                urlEncrypted: metaPayload.ciphertext, urlNonce: metaPayload.nonce,
                notesEncrypted: notesPayload ? notesPayload.ciphertext : null, notesNonce: notesPayload ? notesPayload.nonce : null,
                itemType: 'sshkey',
                // Fingerprint lives inside encrypted SSH metadata (urlEncrypted/urlNonce).
                // Keep plaintext DB fingerprint column empty for zero-knowledge consistency.
                fingerprint: null,
                favorite: Boolean(sshFormData.favorite),
                folder: encryptedFolder,
            }, encryptor);
            if (!editingId) {
                payload.clientItemId = targetItemId;
            }
            if (editingId) {
                const response = await axios.put(apiUrl(`/api/vault/${editingId}`), payload, getAuthConfig());
                appendVaultActivity({
                    action: 'vault_item_updated',
                    status: 'success',
                    itemType: 'sshkey',
                    itemId: response?.data?.id || editingId || null,
                    title: sshFormData.title || 'sshkey item',
                });
                toast.success('SSH key updated');
            } else {
                const response = await axios.post(apiUrl('/api/vault'), payload, getAuthConfig());
                appendVaultActivity({
                    action: 'vault_item_created',
                    status: 'success',
                    itemType: 'sshkey',
                    itemId: response?.data?.id || null,
                    title: sshFormData.title || 'sshkey item',
                });
                toast.success('SSH key saved');
            }
            await fetchItems();
            resetForm();
        } catch (err) {
            setFormError(err?.response?.data?.error || 'Failed to save SSH key.');
        } finally {
            setSaving(false);
        }
    };

    const moveItemToTrash = async (id, targetItem = null) => {
        try {
            await axios.delete(apiUrl(`/api/vault/${id}`), getAuthConfig());
            setItems((prev) => prev.filter((item) => item.id !== id));
            appendVaultActivity({
                action: 'vault_item_deleted',
                status: 'warning',
                itemType: targetItem?.itemType || 'login',
                itemId: targetItem?.id || id,
                title: targetItem?.title || '',
            });
            toast.success('Item moved to Trash');
        } catch (err) {
            if (await maybeHandleStepUpError(err, async () => {
                await moveItemToTrash(id, targetItem);
            })) {
                return;
            }
            const message = getVaultActionError(err, 'Failed to delete item');
            setError(message);
            toast.error(message);
        }
    };

    const handleDelete = async (id) => {
        const isTrash = activeFilter === 'trash';
        const targetItem = items.find((item) => item.id === id) || null;
        openConfirmDialog({
            title: isTrash ? 'Permanently delete item?' : 'Move item to Trash?',
            description: isTrash
                ? 'This will permanently delete the item. This action cannot be undone.'
                : 'The item will be moved to Trash and automatically deleted after 30 days.',
            confirmLabel: isTrash ? 'Delete permanently' : 'Move to Trash',
            variant: 'danger',
            onConfirm: async () => {
                if (isTrash) {
                    await handlePermanentDelete(id);
                    return;
                }
                await moveItemToTrash(id, targetItem);
            },
        });
    };

    const editItem = (item) => {
        if (item.itemType === 'card') {
            setFormMode('card');
            setCardFormData({
                title: item.title || '',
                folder: item.cardFolder || item.folder || '',
                cardholderName: item.cardholderName || item.username || '',
                number: item.decryptError ? '' : (item.cardNumber || item.password || ''),
                brand: item.cardBrand || '',
                expMonth: item.cardExpMonth || '',
                expYear: item.cardExpYear || '',
                cvv: item.cardCvv || '',
                notes: item.notes || '',
                reprompt: Boolean(item.cardReprompt),
            });
            setEditingId(item.id);
            setShowForm(true);
            return;
        }
        if (item.itemType === 'identity') {
            setFormMode('identity');
            setIdentityFormData({
                titleItem: item.title || '',
                folder: item.identityFolder || item.folder || '',
                title: item.identityTitle || '',
                firstName: item.identityFirstName || '',
                middleName: item.identityMiddleName || '',
                lastName: item.identityLastName || '',
                username: item.identityUsername || '',
                company: item.identityCompany || '',
                ssn: item.identitySsn || '',
                passportNumber: item.identityPassportNumber || '',
                licenseNumber: item.identityLicenseNumber || '',
                email: item.identityEmail || '',
                phone: item.identityPhone || '',
                address1: item.identityAddress1 || '',
                address2: item.identityAddress2 || '',
                address3: item.identityAddress3 || '',
                city: item.identityCity || '',
                state: item.identityState || '',
                postalCode: item.identityPostalCode || '',
                country: item.identityCountry || '',
                notes: item.notes || '',
                reprompt: Boolean(item.identityReprompt),
            });
            setEditingId(item.id);
            setShowForm(true);
            return;
        }
        if (item.itemType === 'note') {
            setFormMode('note');
            setNoteFormData({
                title: item.title || '',
                folder: item.noteFolder || item.folder || '',
                notes: item.notes || '',
                reprompt: Boolean(item.noteReprompt),
            });
            setEditingId(item.id);
            setShowForm(true);
            return;
        }
        if (item.itemType === 'sshkey') {
            setFormMode('sshkey');
            setSshFormData({
                title: item.title || '',
                folder: item.sshFolder || item.folder || '',
                privateKey: item.decryptError ? '' : item.sshPrivateKey || item.password || '',
                publicKey: item.sshPublicKey || item.username || '',
                fingerprint: item.sshFingerprint || '',
                notes: item.notes || '',
                favorite: Boolean(item.sshFavorite),
            });
            setShowSshPrivate(false);
            setEditingMeta({ createdAt: item.createdAt, updatedAt: item.updatedAt });
            setEditingId(item.id);
            setShowForm(true);
            return;
        }
        setFormMode('login');
        setEditingOriginalLoginPassword(item.decryptError ? '' : (item.password || ''));
        setFormData({
            title: item.title,
            username: item.username || '',
            password: item.decryptError ? '' : item.password || '',
            authenticatorKey: item.decryptError ? '' : normalizeAuthenticatorSecret(item.authenticatorKey || ''),
            url: item.url || '',
            folder: item.folder || '',
            notes: item.notes || '',
        });
        setEditingId(item.id); setShowForm(true);
    };

    const resetForm = () => {
        setFormMode('login');
        setFormData(emptyLoginForm);
        setCardFormData(emptyCardForm);
        setIdentityFormData(emptyIdentityForm);
        setNoteFormData(emptyNoteForm);
        setSshFormData(emptySshForm);
        setShowCardSecretMap({ number: false, cvv: false });
        setShowIdentitySecretMap({ ssn: false, passportNumber: false });
        setShowSshPrivate(false);
        setPasswordPwnedCheck({ status: 'idle', count: 0, unavailable: false });
        setEditingMeta(null);
        setEditingOriginalLoginPassword('');
        setEditingId(null);
        setShowForm(false);
    };
    const togglePasswordVisibility = async (id) => {
        const targetItem = items.find((entry) => entry.id === id) || null;
        const isShowing = Boolean(showPasswordMap[id]);
        if (isShowing) {
            setShowPasswordMap((prev) => ({ ...prev, [id]: false }));
            return;
        }

        const revealPassword = () => {
            setShowPasswordMap((prev) => ({ ...prev, [id]: true }));
            recordPasswordRevealAttempt();
            if (!targetItem || targetItem.decryptError) return;
            appendVaultActivity({
                action: 'vault_password_revealed',
                status: 'info',
                itemType: targetItem.itemType || 'login',
                itemId: targetItem.id || id,
                title: targetItem.title || '',
                metadata: {
                    field: 'password',
                },
            });
        };

        if (hasFreshSensitiveRevealStepUp()) {
            revealPassword();
            return;
        }
        if (shouldRequirePasswordRevealStepUp()) {
            await launchStepUpFlow('vault_sensitive_reveal', revealPassword);
            return;
        }
        revealPassword();
    };

    const generateStrongPassword = () => {
        const uppercase = genAvoidAmbiguous ? 'ABCDEFGHJKLMNPQRSTUVWXYZ' : 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
        const lowercase = genAvoidAmbiguous ? 'abcdefghjkmnpqrstuvwxyz' : 'abcdefghijklmnopqrstuvwxyz';
        const numbers = genAvoidAmbiguous ? '23456789' : '0123456789';
        const symbols = '!@#$%^&*';

        let pool = '';
        if (genInclude.upper) pool += uppercase;
        if (genInclude.lower) pool += lowercase;
        if (genInclude.numbers) pool += numbers;
        if (genInclude.special) pool += symbols;
        if (!pool) pool = lowercase + numbers;

        let password = '';
        // Keep at least one number/special when corresponding include toggle is enabled.
        if (genInclude.numbers) password += numbers[Math.floor(Math.random() * numbers.length)];
        if (genInclude.special) password += symbols[Math.floor(Math.random() * symbols.length)];
        // Fill the rest
        while (password.length < genLength) password += pool[Math.floor(Math.random() * pool.length)];
        // Shuffle
        password = password.split('').sort(() => Math.random() - 0.5).join('').substring(0, genLength);
        setFormData(prev => ({ ...prev, password }));
        setShowPasswordMap(prev => ({ ...prev, preview: true }));
    };

    const copyToClipboard = async (text, id) => {
        if (!text || text === 'Unable to decrypt') return;
        const normalizedId = typeof id === 'string' ? id.trim() : '';
        const copiedItemId = normalizedId.startsWith('pass_')
            ? normalizedId.slice(5)
            : '';
        const copiedItem = copiedItemId
            ? items.find((entry) => entry.id === copiedItemId) || null
            : null;
        const isPasswordCopy = normalizedId.startsWith('pass_') || normalizedId === 'form_password';
        setShowPasswordMap((prev) => ({
            ...prev,
            [id]: false,
            preview: false,
            form_password: false,
            form_authenticator_key: false,
            form_authenticator_otp: false,
        }));
        setShowCardSecretMap({ number: false, cvv: false });
        setShowIdentitySecretMap({ ssn: false, passportNumber: false });
        setShowSshPrivate(false);
        const copiedOk = await copyTextToClipboardSecure(text);
        if (!copiedOk) {
            toast.error('Unable to copy value.');
            return;
        }
        if (isPasswordCopy) {
            appendVaultActivity({
                action: 'vault_password_copied',
                status: 'info',
                itemType: copiedItem?.itemType || 'login',
                itemId: copiedItem?.id || copiedItemId || null,
                title: copiedItem?.title || '',
                metadata: {
                    field: 'password',
                },
            });
        }
        setCopiedMap((prev) => ({ ...prev, [id]: true }));
        setTimeout(() => setCopiedMap((prev) => ({ ...prev, [id]: false })), 2000);
    };

    const generateSshKeyPair = async () => {
        if (!crypto?.subtle?.generateKey) {
            setFormError('SSH key generation is not supported in this browser.');
            return;
        }
        setFormError(null);
        setSshGenerating(true);
        try {
            const keyPair = await crypto.subtle.generateKey(
                { name: 'Ed25519' },
                true,
                ['sign', 'verify']
            );
            const [privateKeyBuffer, publicKeyBuffer] = await Promise.all([
                crypto.subtle.exportKey('pkcs8', keyPair.privateKey),
                crypto.subtle.exportKey('raw', keyPair.publicKey),
            ]);
            const privateKeyBytes = new Uint8Array(privateKeyBuffer);
            const publicKeyBytes = new Uint8Array(publicKeyBuffer);
            const privateSeed = extractEd25519SeedFromPkcs8(privateKeyBytes);
            const keyBlob = buildSshKeyBlob(publicKeyBytes);
            const privateKey = formatOpenSshPrivateKey(privateSeed, publicKeyBytes);
            const publicKey = formatSshPublicKey(publicKeyBytes);
            const fingerprint = await createSshFingerprint(keyBlob);
            setSshFormData((prev) => ({
                ...prev,
                privateKey,
                publicKey,
                fingerprint,
            }));
            setShowSshPrivate(true);
        } catch (_err) {
            setFormError('Failed to generate SSH key pair.');
        } finally {
            setSshGenerating(false);
        }
    };

    const securityStatusById = useMemo(() => buildSecurityStatusMap(visibleItems), [visibleItems]);
    const normalizedSearchQuery = normalizeVaultSearchToken(search);
    const filteredItems = visibleItems.filter((item) => {
        const indexedSearchValue = searchIndexById[String(item.id)] || buildVaultSearchIndexValue(item);
        const matchesSearch = !normalizedSearchQuery || indexedSearchValue.includes(normalizedSearchQuery);

        const itemType = item.itemType || 'login';
        const isFavorite = Boolean(item.favorite) || (itemType === 'sshkey' && Boolean(item.sshFavorite));
        const itemFolder = resolveItemFolder(item).toLowerCase();
        const folderFilter = activeFilter.startsWith('folder:') ? activeFilter.slice(7).toLowerCase() : '';
        const matchesFilter = folderFilter
            ? itemFolder === folderFilter
            : (
                activeFilter === 'all' ||
                (activeFilter === 'favorites' && isFavorite) ||
                (activeFilter === 'login' && itemType === 'login') ||
                (activeFilter === 'card' && itemType === 'card') ||
                (activeFilter === 'identity' && itemType === 'identity') ||
                (activeFilter === 'note' && itemType === 'note') ||
                (activeFilter === 'sshkey' && itemType === 'sshkey') ||
                (activeFilter === 'weak' && itemType === 'login' && securityStatusById[item.id] === 'weak') ||
                (activeFilter === 'reused' && itemType === 'login' && securityStatusById[item.id] === 'reused') ||
                (activeFilter === 'pwned' && itemType === 'login' && pwnedStatusById[item.id] === 'pwned') ||
                (activeFilter === 'nofolder' && !itemFolder) ||
                (activeFilter === 'trash')
            );

        return matchesSearch && matchesFilter;
    });

    const toggleSelectItem = (id) => {
        setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
    };

    const toggleSelectAll = () => {
        if (selectedIds.length === filteredItems.length) {
            setSelectedIds([]);
        } else {
            setSelectedIds(filteredItems.map(item => item.id));
        }
    };

    const handleBulkDelete = async () => {
        if (selectedIds.length === 0) return;
        try {
            const selectedItems = items.filter((item) => selectedIds.includes(item.id));
            await axios.post(
                apiUrl('/api/vault/bulk-delete'),
                { ids: selectedIds },
                getAuthConfig(),
            );
            selectedItems.forEach((item) => {
                appendVaultActivity({
                    action: 'vault_item_deleted',
                    status: 'warning',
                    itemType: item.itemType || 'login',
                    itemId: item.id,
                    title: item.title || '',
                });
            });
            setItems(items.filter(item => !selectedIds.includes(item.id)));
            setSelectedIds([]);
            setHeaderMenuOpen(false);
            toast.success(`Moved ${selectedIds.length} item${selectedIds.length === 1 ? '' : 's'} to Trash`);
        } catch (err) {
            if (await maybeHandleStepUpError(err, handleBulkDelete)) {
                return;
            }
            const message = getVaultActionError(err, 'Failed to delete selected items');
            setError(message);
            toast.error(message);
        }
    };

    const handleBulkPermanentDelete = async () => {
        if (selectedIds.length === 0) return;
        try {
            const selectedItems = items.filter((item) => selectedIds.includes(item.id));
            await axios.post(
                apiUrl('/api/vault/bulk-purge'),
                { ids: selectedIds },
                getAuthConfig(),
            );
            selectedItems.forEach((item) => {
                appendVaultActivity({
                    action: 'vault_item_purged',
                    status: 'warning',
                    itemType: item.itemType || 'login',
                    itemId: item.id,
                    title: item.title || '',
                });
            });
            setItems(items.filter(item => !selectedIds.includes(item.id)));
            setSelectedIds([]);
            setHeaderMenuOpen(false);
            toast.success(`Permanently deleted ${selectedIds.length} item${selectedIds.length === 1 ? '' : 's'}`);
        } catch (err) {
            if (await maybeHandleStepUpError(err, handleBulkPermanentDelete)) {
                return;
            }
            const message = getVaultActionError(err, 'Failed to permanently delete selected items');
            toast.error(message);
        }
    };

    const handleBulkRestore = async () => {
        if (selectedIds.length === 0) return;
        try {
            const selectedItems = items.filter((item) => selectedIds.includes(item.id));
            await Promise.all(selectedIds.map(id => axios.post(apiUrl(`/api/vault/${id}/restore`), {}, getAuthConfig())));
            selectedItems.forEach((item) => {
                appendVaultActivity({
                    action: 'vault_item_restored',
                    status: 'success',
                    itemType: item.itemType || 'login',
                    itemId: item.id,
                    title: item.title || '',
                });
            });
            setItems(items.filter(item => !selectedIds.includes(item.id)));
            setSelectedIds([]);
            setHeaderMenuOpen(false);
            toast.success(`Restored ${selectedIds.length} item${selectedIds.length === 1 ? '' : 's'}`);
        } catch (err) {
            const message = getVaultActionError(err, 'Failed to restore selected items');
            toast.error(message);
        }
    };

    const buildFolderUpdatePayload = async (item, folderValue) => {
        const safeFolderValue = sanitizeFolderValue(folderValue);
        const existingEnvelope = resolveEncryptorSeed(item.id);
        const encryptor = existingEnvelope ? await getItemEncryptor(existingEnvelope) : null;
        const payload = {};
        const itemType = item.itemType || 'login';
        const encryptWithExistingScheme = async (fieldName, value) => {
            const aad = buildItemFieldAad({
                itemId: item.id,
                itemType,
                fieldName,
                itemEncVersion: encryptor ? encryptor.itemEncVersion : item.itemEncVersion,
            });
            if (encryptor) {
                return encryptor.encrypt(value, aad);
            }
            return encryptSecret(value, aad);
        };
        if (encryptor) {
            payload.wrappedItemKey = encryptor.wrappedItemKey;
            payload.itemKeyWrapNonce = encryptor.itemKeyWrapNonce;
            payload.itemEncVersion = encryptor.itemEncVersion;
        }
        if (safeFolderValue) {
            const encryptedFolder = await encryptWithExistingScheme('folderEncrypted', safeFolderValue);
            payload.folder = encodeVaultFolderEnvelope(encryptedFolder.ciphertext, encryptedFolder.nonce);
        } else {
            payload.folder = null;
        }

        if (itemType === 'identity') {
            const identityMetaRaw = buildIdentityMeta({
                folder: safeFolderValue,
                title: item.identityTitle || '',
                firstName: item.identityFirstName || '',
                middleName: item.identityMiddleName || '',
                lastName: item.identityLastName || '',
                username: item.identityUsername || '',
                company: item.identityCompany || '',
                ssn: item.identitySsn || '',
                passportNumber: item.identityPassportNumber || '',
                licenseNumber: item.identityLicenseNumber || '',
                email: item.identityEmail || '',
                phone: item.identityPhone || '',
                address1: item.identityAddress1 || '',
                address2: item.identityAddress2 || '',
                address3: item.identityAddress3 || '',
                city: item.identityCity || '',
                state: item.identityState || '',
                postalCode: item.identityPostalCode || '',
                country: item.identityCountry || '',
                reprompt: Boolean(item.identityReprompt),
            });
            const metaPayload = await encryptWithExistingScheme('urlEncrypted', identityMetaRaw);
            payload.urlEncrypted = metaPayload.ciphertext;
            payload.urlNonce = metaPayload.nonce;
        }

        if (itemType === 'note') {
            const noteMetaRaw = buildNoteMeta({
                folder: safeFolderValue,
                reprompt: Boolean(item.noteReprompt),
            });
            const metaPayload = await encryptWithExistingScheme('urlEncrypted', noteMetaRaw);
            payload.urlEncrypted = metaPayload.ciphertext;
            payload.urlNonce = metaPayload.nonce;
        }

        if (itemType === 'sshkey') {
            const sshMetaRaw = buildSshMeta({
                folder: safeFolderValue,
                fingerprint: item.sshFingerprint || '',
                favorite: Boolean(item.sshFavorite) || Boolean(item.favorite),
            });
            const metaPayload = await encryptWithExistingScheme('urlEncrypted', sshMetaRaw);
            payload.urlEncrypted = metaPayload.ciphertext;
            payload.urlNonce = metaPayload.nonce;
            payload.favorite = Boolean(item.sshFavorite) || Boolean(item.favorite);
        }

        return payload;
    };

    const applyFolderToItem = (item, folderValue) => {
        const nextFolder = folderValue || '';
        const itemType = item.itemType || 'login';
        if (itemType === 'identity') {
            return { ...item, folder: nextFolder, identityFolder: nextFolder };
        }
        if (itemType === 'note') {
            return { ...item, folder: nextFolder, noteFolder: nextFolder };
        }
        if (itemType === 'sshkey') {
            return { ...item, folder: nextFolder, sshFolder: nextFolder };
        }
        if (itemType === 'card') {
            return { ...item, folder: nextFolder, cardFolder: nextFolder };
        }
        return { ...item, folder: nextFolder };
    };

    const handleAddToFolderSubmit = async (e) => {
        e.preventDefault();
        setAddFolderError('');

        if (!isUnlocked) {
            setAddFolderError('Vault is locked. Please unlock to continue.');
            return;
        }

        if (!addFolderValue) {
            setAddFolderError('Please choose a folder.');
            return;
        }

        const folderValue = sanitizeFolderValue(addFolderValue);
        const selectedItems = items.filter((item) => selectedIds.includes(item.id));
        if (selectedItems.length === 0) {
            setAddFolderError('Please select at least one item.');
            return;
        }

        setAddFolderSaving(true);
        try {
            await Promise.all(selectedItems.map(async (item) => {
                const payload = await buildFolderUpdatePayload(item, folderValue);
                await axios.put(apiUrl(`/api/vault/${item.id}`), payload, getAuthConfig());
            }));
            selectedItems.forEach((item) => {
                appendVaultActivity({
                    action: 'vault_item_moved_folder',
                    status: 'success',
                    itemType: item.itemType || 'login',
                    itemId: item.id,
                    title: item.title || '',
                    metadata: {
                        hasFolder: Boolean(folderValue),
                    },
                });
            });

            setItems((prev) => prev.map((item) => (
                selectedIds.includes(item.id) ? applyFolderToItem(item, folderValue) : item
            )));

            if (folderValue) {
                setFolders((prev) => {
                    if (prev.some((entry) => entry.toLowerCase() === folderValue.toLowerCase())) {
                        return prev;
                    }
                    return [...prev, folderValue].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
                });
            }

            toast.success(`Added ${selectedItems.length} item${selectedItems.length === 1 ? '' : 's'} to folder`);
            setSelectedIds([]);
            setHeaderMenuOpen(false);
            closeAddFolderModal();
        } catch (err) {
            const message = getVaultActionError(err, 'Failed to add items to folder');
            toast.error(message);
        } finally {
            setAddFolderSaving(false);
        }
    };

    const handleRestore = async (id) => {
        try {
            await axios.post(apiUrl(`/api/vault/${id}/restore`), {}, getAuthConfig());
            const targetItem = items.find((item) => item.id === id) || null;
            appendVaultActivity({
                action: 'vault_item_restored',
                status: 'success',
                itemType: targetItem?.itemType || 'login',
                itemId: targetItem?.id || id,
                title: targetItem?.title || '',
            });
            setItems(items.filter((item) => item.id !== id));
            toast.success('Item restored');
        } catch (err) {
            const message = getVaultActionError(err, 'Failed to restore item');
            toast.error(message);
        }
    };

    const handlePermanentDelete = async (id) => {
        try {
            await axios.delete(apiUrl(`/api/vault/${id}/purge`), getAuthConfig());
            const targetItem = items.find((item) => item.id === id) || null;
            appendVaultActivity({
                action: 'vault_item_purged',
                status: 'warning',
                itemType: targetItem?.itemType || 'login',
                itemId: targetItem?.id || id,
                title: targetItem?.title || '',
            });
            setItems(items.filter((item) => item.id !== id));
            toast.success('Item permanently deleted');
        } catch (err) {
            if (await maybeHandleStepUpError(err, async () => {
                await handlePermanentDelete(id);
            })) {
                return;
            }
            const message = getVaultActionError(err, 'Failed to permanently delete item');
            toast.error(message);
        }
    };

    const handleToggleFavorite = async (item) => {
        const current = Boolean(item.favorite) || (item.itemType === 'sshkey' && Boolean(item.sshFavorite));
        const nextValue = !current;
        setItems((prev) => prev.map((entry) => (
            entry.id === item.id
                ? { ...entry, favorite: nextValue, sshFavorite: entry.itemType === 'sshkey' ? nextValue : entry.sshFavorite }
                : entry
        )));
        try {
            await axios.put(apiUrl(`/api/vault/${item.id}`), { favorite: nextValue }, getAuthConfig());
            appendVaultActivity({
                action: nextValue ? 'vault_item_favorited' : 'vault_item_unfavorited',
                status: 'success',
                itemType: item.itemType || 'login',
                itemId: item.id,
                title: item.title || '',
                metadata: {
                    favorite: nextValue,
                },
            });
            toast.success(nextValue ? 'Added to Favorites' : 'Removed from Favorites');
        } catch {
            setItems((prev) => prev.map((entry) => (
                entry.id === item.id
                    ? { ...entry, favorite: current, sshFavorite: entry.itemType === 'sshkey' ? current : entry.sshFavorite }
                    : entry
            )));
            toast.error('Failed to update favorite');
        }
    };

    const handleShowAttachments = () => {
        toast('Attachments let you store files like PDFs or images with a vault item. This is coming soon.');
    };

    const buildEncryptedPayloadForVaultItem = async (item, targetItemId) => {
        const itemType = item.itemType || 'login';
        const folderValue = sanitizeFolderValue(resolveItemFolder(item));
        const favorite = Boolean(item.favorite) || (itemType === 'sshkey' && Boolean(item.sshFavorite));
        let payload = null;
        const encryptor = await getItemEncryptor();
        const encryptField = createFieldEncryptor(encryptor, targetItemId, itemType);
        const encryptedFolder = await encryptFolderValueForPayload(folderValue, encryptField);

        if (itemType === 'card') {
            const cardMetaRaw = buildCardMeta({
                brand: item.cardBrand || '',
                expMonth: item.cardExpMonth || '',
                expYear: item.cardExpYear || '',
                cvv: item.cardCvv || '',
                reprompt: Boolean(item.cardReprompt),
            });
            const [sitePayload, cardholderPayload, cardNumberPayload, metaPayload] = await Promise.all([
                encryptField('siteEncrypted', item.title || ''),
                encryptField('usernameEncrypted', item.cardholderName || item.username || ''),
                encryptField('passwordEncrypted', item.cardNumber || item.password || ''),
                encryptField('urlEncrypted', cardMetaRaw),
            ]);
            const notesPayload = item.notes && item.notes.trim().length > 0
                ? await encryptField('notesEncrypted', item.notes.trim())
                : null;
            payload = withEnvelopePayload({
                siteEncrypted: sitePayload.ciphertext, siteNonce: sitePayload.nonce,
                usernameEncrypted: cardholderPayload.ciphertext, usernameNonce: cardholderPayload.nonce,
                passwordEncrypted: cardNumberPayload.ciphertext, passwordNonce: cardNumberPayload.nonce,
                urlEncrypted: metaPayload.ciphertext, urlNonce: metaPayload.nonce,
                notesEncrypted: notesPayload ? notesPayload.ciphertext : null, notesNonce: notesPayload ? notesPayload.nonce : null,
                itemType: 'card',
                favorite,
                folder: encryptedFolder,
            }, encryptor);
        } else if (itemType === 'identity') {
            const fullName = [item.identityFirstName, item.identityMiddleName, item.identityLastName]
                .filter(Boolean)
                .join(' ')
                .trim();
            const identityMetaRaw = buildIdentityMeta({
                folder: folderValue,
                title: item.identityTitle || '',
                firstName: item.identityFirstName || '',
                middleName: item.identityMiddleName || '',
                lastName: item.identityLastName || '',
                username: item.identityUsername || '',
                company: item.identityCompany || '',
                ssn: item.identitySsn || '',
                passportNumber: item.identityPassportNumber || '',
                licenseNumber: item.identityLicenseNumber || '',
                email: item.identityEmail || '',
                phone: item.identityPhone || '',
                address1: item.identityAddress1 || '',
                address2: item.identityAddress2 || '',
                address3: item.identityAddress3 || '',
                city: item.identityCity || '',
                state: item.identityState || '',
                postalCode: item.identityPostalCode || '',
                country: item.identityCountry || '',
                reprompt: Boolean(item.identityReprompt),
            });
            const [sitePayload, namePayload, ssnPayload, metaPayload] = await Promise.all([
                encryptField('siteEncrypted', item.title || ''),
                encryptField('usernameEncrypted', fullName || item.identityEmail || item.identityUsername || item.username || ''),
                encryptField('passwordEncrypted', item.identitySsn || item.password || ''),
                encryptField('urlEncrypted', identityMetaRaw),
            ]);
            const notesPayload = item.notes && item.notes.trim().length > 0
                ? await encryptField('notesEncrypted', item.notes.trim())
                : null;
            payload = withEnvelopePayload({
                siteEncrypted: sitePayload.ciphertext, siteNonce: sitePayload.nonce,
                usernameEncrypted: namePayload.ciphertext, usernameNonce: namePayload.nonce,
                passwordEncrypted: ssnPayload.ciphertext, passwordNonce: ssnPayload.nonce,
                urlEncrypted: metaPayload.ciphertext, urlNonce: metaPayload.nonce,
                notesEncrypted: notesPayload ? notesPayload.ciphertext : null, notesNonce: notesPayload ? notesPayload.nonce : null,
                itemType: 'identity',
                favorite,
                folder: encryptedFolder,
            }, encryptor);
        } else if (itemType === 'note') {
            const noteMetaRaw = buildNoteMeta({ folder: folderValue, reprompt: Boolean(item.noteReprompt) });
            const [sitePayload, usernamePayload, passwordPayload, metaPayload] = await Promise.all([
                encryptField('siteEncrypted', item.title || ''),
                encryptField('usernameEncrypted', ''),
                encryptField('passwordEncrypted', ''),
                encryptField('urlEncrypted', noteMetaRaw),
            ]);
            const notesPayload = item.notes && item.notes.trim().length > 0
                ? await encryptField('notesEncrypted', item.notes.trim())
                : null;
            payload = withEnvelopePayload({
                siteEncrypted: sitePayload.ciphertext, siteNonce: sitePayload.nonce,
                usernameEncrypted: usernamePayload.ciphertext, usernameNonce: usernamePayload.nonce,
                passwordEncrypted: passwordPayload.ciphertext, passwordNonce: passwordPayload.nonce,
                urlEncrypted: metaPayload.ciphertext, urlNonce: metaPayload.nonce,
                notesEncrypted: notesPayload ? notesPayload.ciphertext : null, notesNonce: notesPayload ? notesPayload.nonce : null,
                itemType: 'note',
                favorite,
                folder: encryptedFolder,
            }, encryptor);
        } else if (itemType === 'sshkey') {
            const sshMetaRaw = buildSshMeta({
                folder: folderValue,
                fingerprint: item.sshFingerprint || '',
                favorite,
            });
            const [sitePayload, publicPayload, privatePayload, metaPayload] = await Promise.all([
                encryptField('siteEncrypted', item.title || ''),
                encryptField('usernameEncrypted', item.sshPublicKey || item.username || ''),
                encryptField('passwordEncrypted', item.sshPrivateKey || item.password || ''),
                encryptField('urlEncrypted', sshMetaRaw),
            ]);
            const notesPayload = item.notes && item.notes.trim().length > 0
                ? await encryptField('notesEncrypted', item.notes.trim())
                : null;
            payload = withEnvelopePayload({
                siteEncrypted: sitePayload.ciphertext, siteNonce: sitePayload.nonce,
                usernameEncrypted: publicPayload.ciphertext, usernameNonce: publicPayload.nonce,
                passwordEncrypted: privatePayload.ciphertext, passwordNonce: privatePayload.nonce,
                urlEncrypted: metaPayload.ciphertext, urlNonce: metaPayload.nonce,
                notesEncrypted: notesPayload ? notesPayload.ciphertext : null, notesNonce: notesPayload ? notesPayload.nonce : null,
                itemType: 'sshkey',
                fingerprint: null,
                favorite,
                folder: encryptedFolder,
            }, encryptor);
        } else {
            const [sitePayload, usernamePayload, passwordPayload] = await Promise.all([
                encryptField('siteEncrypted', item.title || ''),
                encryptField('usernameEncrypted', item.username || ''),
                encryptField('passwordEncrypted', item.password || ''),
            ]);
            const normalizedCloneAuthenticatorSecret = normalizeAuthenticatorSecret(item.authenticatorKey || '');
            const totpPayload = normalizedCloneAuthenticatorSecret
                ? await encryptField('totpSecretEncrypted', normalizedCloneAuthenticatorSecret)
                : null;
            const urlPayload = item.url && item.url.trim().length > 0
                ? await encryptField('urlEncrypted', item.url.trim())
                : null;
            const notesPayload = item.notes && item.notes.trim().length > 0
                ? await encryptField('notesEncrypted', item.notes.trim())
                : null;
            payload = withEnvelopePayload({
                siteEncrypted: sitePayload.ciphertext, siteNonce: sitePayload.nonce,
                usernameEncrypted: usernamePayload.ciphertext, usernameNonce: usernamePayload.nonce,
                passwordEncrypted: passwordPayload.ciphertext, passwordNonce: passwordPayload.nonce,
                totpSecretEncrypted: totpPayload ? totpPayload.ciphertext : null, totpSecretNonce: totpPayload ? totpPayload.nonce : null,
                urlEncrypted: urlPayload ? urlPayload.ciphertext : null, urlNonce: urlPayload ? urlPayload.nonce : null,
                notesEncrypted: notesPayload ? notesPayload.ciphertext : null, notesNonce: notesPayload ? notesPayload.nonce : null,
                itemType: 'login',
                favorite,
                folder: encryptedFolder,
            }, encryptor);
        }

        return { payload, itemType };
    };

    const cloneItem = async (item) => {
        if (!item) return;
        if (!isUnlocked) {
            toast.error('Vault is locked. Please unlock your vault first.');
            return;
        }
        if (item.decryptError) {
            toast.error('Unable to clone this item because it could not be decrypted.');
            return;
        }

        try {
            const targetItemId = generateVaultItemId();
            const { payload, itemType } = await buildEncryptedPayloadForVaultItem(item, targetItemId);
            if (!payload) {
                toast.error('Unable to clone this item.');
                return;
            }
            payload.clientItemId = targetItemId;

            const response = await axios.post(apiUrl('/api/vault'), payload, getAuthConfig());
            appendVaultActivity({
                action: 'vault_item_created',
                status: 'success',
                itemType,
                itemId: response?.data?.id || null,
                title: item.title ? `${item.title} (clone)` : `${itemType} item clone`,
                metadata: {
                    clonedFromId: item.id,
                },
            });
            await fetchItems();
            toast.success('Item cloned');
        } catch (_err) {
            toast.error('Failed to clone item');
        }
    };

    const rotateItemKey = async (item) => {
        if (!item) return;
        if (!isUnlocked) {
            toast.error('Vault is locked. Please unlock your vault first.');
            return;
        }
        if (item.decryptError) {
            toast.error('Unable to rotate key because this item could not be decrypted.');
            return;
        }

        try {
            const targetItemId = String(item.id || '').trim();
            if (!targetItemId) {
                toast.error('Invalid vault item id for key rotation.');
                return;
            }
            const { payload, itemType } = await buildEncryptedPayloadForVaultItem(item, targetItemId);
            if (!payload) {
                toast.error('Unable to rotate key for this item.');
                return;
            }

            const response = await axios.put(apiUrl(`/api/vault/${targetItemId}`), payload, getAuthConfig());
            appendVaultActivity({
                action: 'vault_item_key_rotated',
                status: 'success',
                itemType,
                itemId: response?.data?.id || targetItemId,
                title: item.title || `${itemType} item`,
                metadata: {
                    itemEncVersion: payload.itemEncVersion || null,
                },
            });
            await fetchItems();
            toast.success('Item key rotated');
        } catch (_err) {
            toast.error('Failed to rotate item key');
        }
    };

    const handleClone = (item) => {
        openConfirmDialog({
            title: 'Clone item?',
            description: 'This will create a duplicate of the item in your vault.',
            confirmLabel: 'Clone',
            variant: 'primary',
            onConfirm: () => cloneItem(item),
        });
    };

    const handleRotateItemKey = (item) => {
        openConfirmDialog({
            title: 'Rotate item key?',
            description: 'This will generate a fresh item key and re-encrypt this entry for cryptographic hardening.',
            confirmLabel: 'Rotate key',
            variant: 'primary',
            onConfirm: () => rotateItemKey(item),
        });
    };

    const toggleHeaderMenu = (e) => {
        e.stopPropagation();
        if (!headerMenuOpen && headerMenuBtnRef.current) {
            const rect = headerMenuBtnRef.current.getBoundingClientRect();
            setHeaderMenuPos({ top: rect.bottom + 4, left: rect.right - 200 });
        }
        setHeaderMenuOpen(!headerMenuOpen);
    };

    const newMenuItems = [
        { label: 'Login', icon: Globe, color: '#60a5fa' },
        { label: 'Card', icon: CreditCard, color: '#f472b6' },
        { label: 'Identity', icon: User, color: '#c084fc' },
        { label: 'Note', icon: FileText, color: '#fbbf24' },
        { label: 'SSH key', icon: Key, color: '#34d399' },
        { label: 'Folder', icon: Folder, color: '#94a3b8', separator: true },
    ];

    const openNewItemForFilter = (filterId) => {
        const folderFromFilter = filterId.startsWith('folder:') ? filterId.slice(7) : '';
        const applyFolder = sanitizeFolderValue(folderFromFilter);

        setFormData({ ...emptyLoginForm, folder: applyFolder });
        setCardFormData({ ...emptyCardForm, folder: applyFolder });
        setIdentityFormData({ ...emptyIdentityForm, folder: applyFolder });
        setNoteFormData({ ...emptyNoteForm, folder: applyFolder });
        setSshFormData({ ...emptySshForm, folder: applyFolder });
        setShowSshPrivate(false);
        setEditingMeta(null);
        setEditingId(null);

        if (filterId === 'card') {
            setFormMode('card');
        } else if (filterId === 'identity') {
            setFormMode('identity');
        } else if (filterId === 'note') {
            setFormMode('note');
        } else if (filterId === 'sshkey') {
            setFormMode('sshkey');
        } else {
            setFormMode('login');
        }

        setShowForm(true);
    };

    const folderSectionItems = [
        { id: 'nofolder', label: 'No folder', icon: Folder, color: '#22d3ee' },
        ...sortedFolders.map((folderName) => ({
            id: `folder:${folderName}`,
            label: folderName,
            icon: Folder,
            color: '#67e8f9',
        })),
    ];

    const sidebarSections = [
        {
            id: 'vaults',
            title: 'All vaults',
            items: [
                { id: 'all', label: 'My vault', icon: User, color: '#94a3b8' },
            ]
        },
        {
            id: 'items',
            title: 'All items',
            items: [
                { id: 'favorites', label: 'Favorites', icon: Star, color: '#fbbf24' },
                { id: 'login', label: 'Login', icon: Globe, color: '#60a5fa' },
                { id: 'card', label: 'Card', icon: CreditCard, color: '#f472b6' },
                { id: 'identity', label: 'Identity', icon: User, color: '#c084fc' },
                { id: 'note', label: 'Note', icon: FileText, color: '#fbbf24' },
                { id: 'sshkey', label: 'SSH key', icon: Key, color: '#34d399' },
            ]
        },
        {
            id: 'folders',
            title: 'Folders',
            items: folderSectionItems,
        },
    ];

    const formUrlDomain = extractDomain(formData.url);

    return (
        <div className="max-w-full mx-auto pt-2 pb-6">
            {/* Header */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4 px-2">
                <div>
                    <h1 className="text-[28px] font-bold text-white flex items-center tracking-tight">
                        <span className="bg-gradient-to-r from-white via-white to-white group-hover:from-indigo-400 group-hover:to-blue-400 transition-all duration-500 bg-clip-text">
                            My Vault
                        </span>
                    </h1>
                    <p className="text-slate-400 mt-2 text-[12px] font-semibold tracking-wide uppercase opacity-90">
                        Securely manage your passwords and credentials
                    </p>
                </div>
                <div className="w-full md:w-auto flex flex-wrap items-center justify-start md:justify-end gap-2">
                    <div className="relative" ref={newMenuRef}>
                        <button
                            onClick={() => setShowNewMenu(!showNewMenu)}
                            className="bg-indigo-600 hover:bg-indigo-500 text-white pl-6 pr-5 py-3 rounded-2xl font-bold flex items-center gap-3 transition-all shadow-[0_10px_30px_rgba(79,70,229,0.3)] hover:shadow-[0_15px_40px_rgba(79,70,229,0.4)] hover:-translate-y-0.5 text-[13px]"
                        >
                            <Plus className="w-4 h-4" /> New
                            <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-300 ${showNewMenu ? 'rotate-180' : ''}`} />
                        </button>
                        {showNewMenu && (
                            <div className="absolute right-0 mt-2 w-52 bg-[#161b22] border border-gray-700/60 rounded-xl shadow-2xl shadow-black/50 z-50 py-2">
                                {newMenuItems.map((menuItem) => (
                                    <React.Fragment key={menuItem.label}>
                                        {menuItem.separator && <div className="h-px bg-gray-700/50 my-1.5 mx-3" />}
                                        <button
                                            onClick={() => {
                                                setShowNewMenu(false);
                                                setFormError(null);
                                                if (menuItem.label === 'Login') {
                                                    setFormMode('login');
                                                    setFormData(emptyLoginForm);
                                                    setCardFormData(emptyCardForm);
                                                    setIdentityFormData(emptyIdentityForm);
                                                    setNoteFormData(emptyNoteForm);
                                                    setEditingId(null);
                                                    setShowForm(true);
                                                } else if (menuItem.label === 'Card') {
                                                    setFormMode('card');
                                                    setCardFormData(emptyCardForm);
                                                    setFormData(emptyLoginForm);
                                                    setIdentityFormData(emptyIdentityForm);
                                                    setNoteFormData(emptyNoteForm);
                                                    setEditingId(null);
                                                    setShowForm(true);
                                                } else if (menuItem.label === 'Identity') {
                                                    setFormMode('identity');
                                                    setIdentityFormData(emptyIdentityForm);
                                                    setFormData(emptyLoginForm);
                                                    setCardFormData(emptyCardForm);
                                                    setNoteFormData(emptyNoteForm);
                                                    setEditingId(null);
                                                    setShowForm(true);
                                                } else if (menuItem.label === 'Note') {
                                                    setFormMode('note');
                                                    setNoteFormData(emptyNoteForm);
                                                    setFormData(emptyLoginForm);
                                                    setCardFormData(emptyCardForm);
                                                    setIdentityFormData(emptyIdentityForm);
                                                    setSshFormData(emptySshForm);
                                                    setShowSshPrivate(false);
                                                    setEditingId(null);
                                                    setShowForm(true);
                                                } else if (menuItem.label === 'SSH key') {
                                                    setFormMode('sshkey');
                                                    setSshFormData(emptySshForm);
                                                    setFormData(emptyLoginForm);
                                                    setCardFormData(emptyCardForm);
                                                    setIdentityFormData(emptyIdentityForm);
                                                    setNoteFormData(emptyNoteForm);
                                                    setShowSshPrivate(false);
                                                    setEditingMeta(null);
                                                    setEditingId(null);
                                                    setShowForm(true);
                                                } else if (menuItem.label === 'Folder') {
                                                    setNewFolderName('');
                                                    setFolderError('');
                                                    setShowFolderModal(true);
                                                }
                                            }}
                                            className="w-full flex items-center gap-3.5 px-4 py-2.5 text-[13px] text-gray-300 hover:bg-gray-800/80 hover:text-white transition-colors"
                                        >
                                            <menuItem.icon className="w-[18px] h-[18px]" style={{ color: menuItem.color }} />
                                            {menuItem.label}
                                        </button>
                                    </React.Fragment>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {error && (
                <div className="bg-rose-500/10 border border-rose-500/50 text-rose-400 p-4 rounded-xl mb-6 flex items-center gap-3 mx-2">
                    <AlertCircle className="w-5 h-5" /> {error}
                </div>
            )}

            {/* Add/Edit Form Modal */}
            {showForm && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-4 transition-all duration-500 overflow-y-auto pt-10 pb-10">
                    <div className="bg-[#0d1117] border border-white/[0.06] rounded-2xl w-full max-w-xl shadow-[0_25px_70px_rgba(0,0,0,0.8)] overflow-hidden mt-auto mb-auto">
                        {/* Header */}
                        <div className="px-6 py-4 border-b border-white/[0.06] flex justify-between items-center">
                            <h3 className="text-lg font-bold text-white tracking-tight flex items-center gap-2.5">
                                {formMode === 'card' ? (
                                    <CreditCard className="w-5 h-5 text-pink-400" />
                                ) : formMode === 'identity' ? (
                                    <User className="w-5 h-5 text-violet-300" />
                                ) : formMode === 'note' ? (
                                    <FileText className="w-5 h-5 text-amber-300" />
                                ) : formMode === 'sshkey' ? (
                                    <Key className="w-5 h-5 text-emerald-300" />
                                ) : (
                                    <Globe className="w-5 h-5 text-indigo-400" />
                                )}
                                {editingId ? (
                                    formMode === 'card' ? 'Edit Card' : formMode === 'identity' ? 'Edit Identity' : formMode === 'note' ? 'Edit Note' : formMode === 'sshkey' ? 'Edit SSH Key' : 'Edit Login'
                                ) : (
                                    formMode === 'card' ? 'New Card' : formMode === 'identity' ? 'New Identity' : formMode === 'note' ? 'New Note' : formMode === 'sshkey' ? 'New SSH Key' : 'New Login'
                                )}
                            </h3>
                            <button onClick={() => { resetForm(); setFormError(null); }} className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white/5 text-gray-500 hover:text-white transition-all text-lg">&times;</button>
                        </div>

                        {/* Error banner inside modal */}
                        {formError && (
                            <div className="mx-6 mt-4 px-4 py-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-[13px] font-medium flex items-center gap-2">
                                <AlertCircle className="w-4 h-4 shrink-0" /> {formError}
                            </div>
                        )}

                        {formMode === 'login' ? (
                            <form id="vault-login-form" onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[70vh] overflow-y-auto scrollbar-hide">

                                {/* Item details */}
                                <div className="space-y-1">
                                    <h4 className="text-[13px] font-semibold text-gray-400 mb-3 flex items-center gap-2">
                                        Item details
                                        <Star className="w-3.5 h-3.5 ml-auto text-gray-600 hover:text-amber-400 cursor-pointer transition-colors" />
                                    </h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-indigo-400/80 uppercase tracking-wider z-10">Item name (required)</label>
                                            <input required type="text" name="title" value={formData.title} onChange={handleInputChange}
                                                autoComplete="off"
                                                className="w-full bg-transparent border border-white/[0.08] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-indigo-500/50 focus:outline-none transition-all placeholder:text-gray-600"
                                                placeholder="e.g. Netflix, Google"
                                            />
                                        </div>
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Folder</label>
                                            <select
                                                name="folder"
                                                value={formData.folder}
                                                onChange={handleInputChange}
                                                className="w-full bg-transparent border border-white/[0.08] rounded-lg px-4 py-3 text-gray-300 text-sm focus:border-indigo-500/50 focus:outline-none transition-all appearance-none cursor-pointer"
                                            >
                                                <option value="" className="bg-[#161b22] text-white">-- Select --</option>
                                                <option value="nofolder" className="bg-[#161b22] text-white">No folder</option>
                                                {sortedFolders.map((folderName) => (
                                                    <option key={folderName} value={folderName} className="bg-[#161b22] text-white">
                                                        {folderName}
                                                    </option>
                                                ))}
                                            </select>
                                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                        </div>
                                    </div>
                                </div>

                                <div className="h-px bg-white/[0.04]" />

                                {/* Login credentials */}
                                <div className="space-y-1">
                                    <h4 className="text-[13px] font-semibold text-gray-400 mb-3">Login credentials</h4>
                                    <div className="space-y-4">
                                        {/* Username field */}
                                        <div>
                                            <div className="relative">
                                                <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-indigo-400/80 uppercase tracking-wider z-10">Username</label>
                                                <input type="text" name="username" value={formData.username} onChange={handleInputChange}
                                                    autoComplete="off"
                                                    className="w-full bg-transparent border border-white/[0.08] rounded-lg px-4 py-3 pr-12 text-gray-100 text-sm focus:border-indigo-500/50 focus:outline-none transition-all" />
                                                <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
                                                    <button type="button" onClick={() => { void copyToClipboard(formData.username, 'form_username'); }} className="text-gray-600 hover:text-indigo-400 transition-colors">
                                                        <div className="relative w-4 h-4">
                                                            <CopyIcon className={`absolute inset-0 transition-all duration-300 transform ${copiedMap['form_username'] ? 'opacity-0 scale-50 rotate-90' : 'opacity-100 scale-100 rotate-0'}`} />
                                                            <CopyCheck className={`absolute inset-0 text-emerald-500 transition-all duration-300 transform ${copiedMap['form_username'] ? 'opacity-100 scale-100 rotate-0' : 'opacity-0 scale-150 -rotate-90'}`} />
                                                        </div>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Password field + generator toggle */}
                                        <div>
                                            <div className="relative">
                                                <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-indigo-400/80 uppercase tracking-wider z-10">Password</label>
                                                <input required type={showPasswordMap['preview'] ? 'text' : 'password'} name="password" value={formData.password} onChange={handleInputChange}
                                                    autoComplete="new-password"
                                                    className="w-full bg-transparent border border-white/[0.08] rounded-lg px-4 py-3 pr-20 text-gray-100 text-sm focus:border-indigo-500/50 focus:outline-none font-mono transition-all tracking-wider" />
                                                <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2.5">
                                                    <button type="button" onClick={() => { void togglePasswordVisibility('preview'); }} className="text-gray-600 hover:text-indigo-400 transition-colors">
                                                        {showPasswordMap['preview'] ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                                    </button>
                                                    <button type="button" onClick={() => { generateStrongPassword(); setShowGeneratorPanel(true); }} className={`transition-colors ${showGeneratorPanel ? 'text-indigo-400' : 'text-gray-600 hover:text-indigo-400'}`} title="Password generator">
                                                        <KeyRound className="w-4 h-4" />
                                                    </button>
                                                </div>
                                            </div>
                                            {formData.password.trim() && formData.password !== 'Unable to decrypt' && passwordPwnedCheck.status !== 'idle' && (
                                                <div className={`mt-2 px-3 py-2 rounded-lg border text-[12px] font-medium ${passwordPwnedCheck.status === 'pwned'
                                                    ? 'bg-rose-500/10 border-rose-400/30 text-rose-300'
                                                    : passwordPwnedCheck.status === 'safe'
                                                        ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-300'
                                                        : passwordPwnedCheck.status === 'unavailable'
                                                            ? 'bg-amber-500/10 border-amber-400/30 text-amber-300'
                                                            : 'bg-slate-500/10 border-slate-400/20 text-slate-300'
                                                    }`}>
                                                    {passwordPwnedCheck.status === 'checking' && 'Checking against breached-password dataset...'}
                                                    {passwordPwnedCheck.status === 'safe' && 'No breach match found for this password.'}
                                                    {passwordPwnedCheck.status === 'pwned' && `Compromised: found ${passwordPwnedCheck.count.toLocaleString()} time(s) in breach data.`}
                                                    {passwordPwnedCheck.status === 'unavailable' && 'Breach check unavailable right now. Save with caution.'}
                                                </div>
                                            )}

                                            {/* Inline Password Generator Options */}
                                            {showGeneratorPanel && (
                                                <div className="mt-2 p-4 rounded-lg border border-white/[0.06] bg-[#0a0e13] space-y-4">
                                                    <div className="flex items-center gap-2 mb-1">
                                                        <span className="text-[11px] font-bold text-indigo-400/70 uppercase tracking-widest">Password Options</span>
                                                        <div className="flex-1 h-px bg-white/5" />
                                                        <button type="button" onClick={generateStrongPassword} className="text-[11px] text-indigo-400 hover:text-indigo-300 font-semibold flex items-center gap-1">
                                                            <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M23 4v6h-6M1 20v-6h6" /><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" /></svg>
                                                            Regenerate
                                                        </button>
                                                    </div>

                                                    {/* Length slider */}
                                                    <div className="space-y-1.5">
                                                        <div className="flex justify-between text-[11px] text-gray-500">
                                                            <span>Length</span>
                                                            <span className="text-white font-bold">{genLength}</span>
                                                        </div>
                                                        <input type="range" min={8} max={64} value={genLength} onChange={e => setGenLength(Number(e.target.value))}
                                                            className="w-full h-1 rounded-full appearance-none cursor-pointer bg-white/10 accent-indigo-500" />
                                                    </div>

                                                    {/* Include checkboxes */}
                                                    <div>
                                                        <p className="text-[11px] text-gray-500 font-semibold mb-2 uppercase tracking-wider">Include</p>
                                                        <div className="flex items-center gap-4 flex-wrap">
                                                            {[['upper', 'A-Z'], ['lower', 'a-z'], ['numbers', '0-9'], ['special', '!@#$%^&*']].map(([key, label]) => (
                                                                <label key={key} className="flex items-center gap-1.5 cursor-pointer group">
                                                                    <input type="checkbox" checked={genInclude[key]} onChange={e => setGenInclude(prev => ({ ...prev, [key]: e.target.checked }))}
                                                                        className="appearance-none w-3.5 h-3.5 rounded border border-white/25 bg-transparent checked:bg-indigo-500 checked:border-indigo-500 transition-all cursor-pointer flex-shrink-0" />
                                                                    <span className="text-[12px] text-gray-400 group-hover:text-white transition-colors font-mono">{label}</span>
                                                                </label>
                                                            ))}
                                                        </div>
                                                    </div>

                                                    {/* Avoid ambiguous */}
                                                    <label className="flex items-center gap-2.5 cursor-pointer group">
                                                        <input type="checkbox" checked={genAvoidAmbiguous} onChange={e => setGenAvoidAmbiguous(e.target.checked)}
                                                            className="appearance-none w-4 h-4 rounded border border-white/20 bg-transparent checked:bg-indigo-500 checked:border-indigo-500 transition-all cursor-pointer" />
                                                        <span className="text-[13px] text-gray-400 group-hover:text-gray-300">Avoid ambiguous characters</span>
                                                    </label>
                                                </div>
                                            )}
                                            <div className="mt-7">
                                                <div className="relative">
                                                    <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-indigo-400/80 uppercase tracking-wider z-10">Authenticator key</label>
                                                    <input
                                                        type={showPasswordMap.authenticator ? 'text' : 'password'}
                                                        name="authenticatorKey"
                                                        value={formData.authenticatorKey}
                                                        onChange={handleInputChange}
                                                        onBlur={(e) => {
                                                            const normalized = normalizeAuthenticatorSecret(e.target.value);
                                                            if (normalized === formData.authenticatorKey) return;
                                                            setFormData((prev) => ({ ...prev, authenticatorKey: normalized }));
                                                        }}
                                                        autoComplete="off"
                                                        placeholder="Base32 secret or otpauth:// URI"
                                                        className="w-full bg-transparent border border-white/[0.08] rounded-lg px-4 py-3 pr-20 text-gray-100 text-sm focus:border-indigo-500/50 focus:outline-none transition-all placeholder:text-gray-600"
                                                    />
                                                    <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2.5">
                                                        <button type="button" onClick={() => { void togglePasswordVisibility('authenticator'); }} className="text-gray-600 hover:text-indigo-400 transition-colors">
                                                            {showPasswordMap.authenticator ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                                        </button>
                                                        <button type="button" onClick={() => { void copyToClipboard(formData.authenticatorKey, 'form_authenticator_key'); }} className="text-gray-600 hover:text-indigo-400 transition-colors">
                                                            <div className="relative w-4 h-4">
                                                                <CopyIcon className={`absolute inset-0 transition-all duration-300 transform ${copiedMap['form_authenticator_key'] ? 'opacity-0 scale-50 rotate-90' : 'opacity-100 scale-100 rotate-0'}`} />
                                                                <CopyCheck className={`absolute inset-0 text-emerald-500 transition-all duration-300 transform ${copiedMap['form_authenticator_key'] ? 'opacity-100 scale-100 rotate-0' : 'opacity-0 scale-150 -rotate-90'}`} />
                                                            </div>
                                                        </button>
                                                    </div>
                                                </div>
                                                <p className="mt-2 text-[11px] text-slate-500">
                                                    Save your authenticator app secret. Base32 key and otpauth URI are supported.
                                                </p>
                                                {formData.authenticatorKey.trim() && (
                                                    <div className={`mt-2 rounded-lg border px-3 py-2 text-[12px] font-medium ${authenticatorPreview.status === 'ready'
                                                        ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                                                        : 'bg-amber-500/10 border-amber-400/30 text-amber-200'
                                                        }`}>
                                                        {authenticatorPreview.status === 'ready' ? (
                                                            <div className="flex items-center justify-between gap-3">
                                                                <div>
                                                                    <p className="text-[11px] uppercase tracking-wider text-emerald-300/90">Current OTP</p>
                                                                    <p className="font-mono text-[18px] tracking-[0.2em] text-emerald-200">
                                                                        {`${authenticatorPreview.code.slice(0, 3)} ${authenticatorPreview.code.slice(3)}`}
                                                                    </p>
                                                                </div>
                                                                <div className="flex items-center gap-2 shrink-0">
                                                                    <span className="text-[11px] text-emerald-300/80 tabular-nums">{authenticatorPreview.secondsRemaining}s</span>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => { void copyToClipboard(authenticatorPreview.code, 'form_authenticator_otp'); }}
                                                                        className="inline-flex items-center gap-1 rounded-md border border-emerald-400/30 px-2 py-1 text-[11px] text-emerald-200 hover:bg-emerald-500/10 transition-colors"
                                                                    >
                                                                        <div className="relative w-3 h-3">
                                                                            <CopyIcon className={`absolute inset-0 transition-all duration-300 transform ${copiedMap['form_authenticator_otp'] ? 'opacity-0 scale-50 rotate-90' : 'opacity-100 scale-100 rotate-0'}`} />
                                                                            <CopyCheck className={`absolute inset-0 text-emerald-300 transition-all duration-300 transform ${copiedMap['form_authenticator_otp'] ? 'opacity-100 scale-100 rotate-0' : 'opacity-0 scale-150 -rotate-90'}`} />
                                                                        </div>
                                                                        Copy code
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <p>Invalid authenticator key. Enter a valid Base32 secret or otpauth URI.</p>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="h-px bg-white/[0.04]" />

                                {/* Autofill options */}
                                <div className="space-y-1">
                                    <h4 className="text-[13px] font-semibold text-gray-400 mb-3">Autofill options</h4>
                                    <div className="space-y-3">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Website (URI)</label>
                                            <div className="relative flex items-center">
                                                {formUrlDomain && (
                                                    <div className="absolute left-3 w-5 h-5 rounded flex items-center justify-center overflow-hidden flex-shrink-0">
                                                        <img
                                                            src={`https://www.google.com/s2/favicons?domain=${formUrlDomain}&sz=64`}
                                                            alt=""
                                                            className="w-4 h-4 object-contain"
                                                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                                        />
                                                    </div>
                                                )}
                                                <input type="url" name="url" value={formData.url} onChange={handleInputChange}
                                                    onBlur={() => {
                                                        if (!formData.url.trim()) return;
                                                        setFormData((prev) => ({ ...prev, url: normalizeUrl(prev.url) }));
                                                    }}
                                                    autoComplete="off"
                                                    className={`w-full bg-transparent border border-white/[0.08] rounded-lg ${formUrlDomain ? 'pl-10' : 'pl-4'} pr-4 py-3 text-gray-100 text-sm focus:border-indigo-500/50 focus:outline-none transition-all placeholder:text-gray-600`}
                                                    placeholder="https://awesome-app.com" />
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setFormData((prev) => ({ ...prev, url: normalizeUrl(prev.url) }))}
                                                className="text-indigo-400/80 text-[12px] font-semibold mt-2 flex items-center gap-1 hover:text-indigo-300 transition-colors pl-1"
                                            >
                                                <Plus className="w-3.5 h-3.5" /> Add website
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div className="h-px bg-white/[0.04]" />

                                {/* Additional options */}
                                <div className="space-y-1">
                                    <h4 className="text-[13px] font-semibold text-gray-400 mb-3">Additional options</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Notes</label>
                                            <textarea name="notes" value={formData.notes} onChange={handleInputChange} rows={3}
                                                className="w-full bg-transparent border border-white/[0.08] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-indigo-500/50 focus:outline-none transition-all resize-y" />
                                        </div>
                                        <label className="flex items-center gap-2.5 cursor-pointer group">
                                            <input type="checkbox" className="appearance-none w-4 h-4 rounded border border-white/20 bg-transparent checked:bg-indigo-500 checked:border-indigo-500 transition-all cursor-pointer" />
                                            <span className="text-[13px] text-gray-400 group-hover:text-gray-300 transition-colors">Master password re-prompt</span>
                                        </label>
                                    </div>
                                </div>
                            </form>
                        ) : formMode === 'note' ? (
                            <form id="vault-note-form" onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[70vh] overflow-y-auto scrollbar-hide">
                                <div className="rounded-2xl border border-amber-400/20 bg-gradient-to-r from-amber-500/14 via-orange-500/8 to-yellow-500/12 p-4">
                                    <div className="flex items-center justify-between gap-3">
                                        <div>
                                            <p className="text-[14px] font-semibold text-white">Secure notes vault</p>
                                            <p className="text-[12px] text-slate-300 mt-1">Capture private thoughts, recovery info, and critical text safely.</p>
                                        </div>
                                        <div className="px-3 py-1 rounded-full border border-amber-400/30 bg-amber-500/10 text-[10px] font-semibold tracking-wider uppercase text-amber-200">
                                            Note Vault
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-2xl border border-white/[0.05] bg-[#0d1117] p-4 md:p-5">
                                    <h4 className="text-[13px] font-semibold text-gray-300 mb-4 flex items-center gap-2">
                                        Item details
                                        <Star className="w-3.5 h-3.5 ml-auto text-gray-600 hover:text-amber-400 cursor-pointer transition-colors" />
                                    </h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-amber-300/90 uppercase tracking-wider z-10">Item name (required)</label>
                                            <input
                                                required
                                                type="text"
                                                name="title"
                                                value={noteFormData.title}
                                                onChange={handleNoteInputChange}
                                                autoComplete="off"
                                                placeholder="e.g. Recovery notes, Secure memo"
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-amber-400/60 focus:outline-none transition-all placeholder:text-gray-600"
                                            />
                                        </div>
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Folder</label>
                                            <select
                                                name="folder"
                                                value={noteFormData.folder}
                                                onChange={handleNoteInputChange}
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-300 text-sm focus:border-amber-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                            >
                                                <option value="" className="bg-[#161b22] text-white">-- Select --</option>
                                                <option value="nofolder" className="bg-[#161b22] text-white">No folder</option>
                                                {sortedFolders.map((folderName) => (
                                                    <option key={folderName} value={folderName} className="bg-[#161b22] text-white">
                                                        {folderName}
                                                    </option>
                                                ))}
                                            </select>
                                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-2xl border border-white/[0.05] bg-[#0d1117] p-4 md:p-5">
                                    <h4 className="text-[13px] font-semibold text-gray-300 mb-4">Additional options</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Notes</label>
                                            <textarea
                                                name="notes"
                                                value={noteFormData.notes}
                                                onChange={handleNoteInputChange}
                                                rows={8}
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-amber-400/60 focus:outline-none transition-all resize-y"
                                            />
                                        </div>
                                        <label className="flex items-center gap-2.5 cursor-pointer group">
                                            <input
                                                type="checkbox"
                                                name="reprompt"
                                                checked={noteFormData.reprompt}
                                                onChange={handleNoteInputChange}
                                                className="appearance-none w-4 h-4 rounded border border-white/25 bg-transparent checked:bg-amber-500 checked:border-amber-500 transition-all cursor-pointer"
                                            />
                                            <span className="text-[13px] text-gray-400 group-hover:text-gray-300 transition-colors">Master password re-prompt</span>
                                        </label>
                                        <button type="button" className="text-amber-300/90 text-[12px] font-semibold flex items-center gap-1 hover:text-amber-200 transition-colors">
                                            <Plus className="w-3.5 h-3.5" /> Add field
                                        </button>
                                    </div>
                                </div>
                            </form>
                        ) : formMode === 'sshkey' ? (
                            <form id="vault-ssh-form" onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[70vh] overflow-y-auto scrollbar-hide">
                                <div className="rounded-2xl border border-emerald-400/20 bg-gradient-to-r from-emerald-500/12 via-teal-500/8 to-cyan-500/12 p-4">
                                    <div className="flex items-center justify-between gap-3">
                                        <div>
                                            <p className="text-[14px] font-semibold text-white">Secure SSH key vault</p>
                                            <p className="text-[12px] text-slate-300 mt-1">Keys are generated automatically when you open this item.</p>
                                        </div>
                                        <div className="px-3 py-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 text-[10px] font-semibold tracking-wider uppercase text-emerald-200">
                                            Auto-generated
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-2xl border border-white/[0.05] bg-[#0d1117] p-4 md:p-5">
                                    <h4 className="text-[13px] font-semibold text-gray-300 mb-4 flex items-center gap-2">
                                        Item details
                                        <Star className="w-3.5 h-3.5 ml-auto text-gray-600 hover:text-emerald-300 cursor-pointer transition-colors" />
                                    </h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-emerald-300/90 uppercase tracking-wider z-10">Item name (required)</label>
                                            <input
                                                required
                                                type="text"
                                                name="title"
                                                value={sshFormData.title}
                                                onChange={handleSshInputChange}
                                                autoComplete="off"
                                                placeholder="e.g. GitHub deploy key"
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-emerald-400/60 focus:outline-none transition-all placeholder:text-gray-600"
                                            />
                                        </div>
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Folder</label>
                                            <select
                                                name="folder"
                                                value={sshFormData.folder}
                                                onChange={handleSshInputChange}
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-300 text-sm focus:border-emerald-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                            >
                                                <option value="" className="bg-[#161b22] text-white">-- Select --</option>
                                                <option value="nofolder" className="bg-[#161b22] text-white">No folder</option>
                                                {sortedFolders.map((folderName) => (
                                                    <option key={folderName} value={folderName} className="bg-[#161b22] text-white">
                                                        {folderName}
                                                    </option>
                                                ))}
                                            </select>
                                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                        </div>
                                        <label className="flex items-center gap-2.5 cursor-pointer group">
                                            <input
                                                type="checkbox"
                                                name="favorite"
                                                checked={sshFormData.favorite}
                                                onChange={handleSshInputChange}
                                                className="appearance-none w-4 h-4 rounded border border-white/25 bg-transparent checked:bg-emerald-500 checked:border-emerald-500 transition-all cursor-pointer"
                                            />
                                            <span className="text-[13px] text-gray-400 group-hover:text-gray-300 transition-colors">Mark as favorite</span>
                                        </label>
                                    </div>
                                </div>

                                <div className="rounded-2xl border border-white/[0.05] bg-[#0d1117] p-4 md:p-5">
                                    <h4 className="text-[13px] font-semibold text-gray-300 mb-4">Key material</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-emerald-300/90 uppercase tracking-wider z-10">Private key</label>
                                            <textarea
                                                name="privateKey"
                                                value={showSshPrivate ? sshFormData.privateKey : (sshFormData.privateKey ? HIDDEN_SSH_KEY : '')}
                                                readOnly
                                                rows={5}
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 pr-16 text-gray-100 text-sm focus:border-emerald-400/60 focus:outline-none transition-all resize-y cursor-not-allowed"
                                            />
                                            <div className="absolute right-3 top-3 flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setShowSshPrivate((prev) => !prev)}
                                                    className="text-gray-500 hover:text-emerald-300 transition-colors"
                                                >
                                                    {showSshPrivate ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => copyToClipboard(sshFormData.privateKey, 'ssh_private')}
                                                    className="text-gray-500 hover:text-emerald-300 transition-colors"
                                                >
                                                    {copiedMap.ssh_private ? <CopyCheck className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                                </button>
                                            </div>
                                        </div>

                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Public key</label>
                                            <textarea
                                                name="publicKey"
                                                value={sshFormData.publicKey}
                                                readOnly
                                                rows={3}
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 pr-12 text-gray-100 text-sm focus:border-emerald-400/60 focus:outline-none transition-all resize-y cursor-not-allowed"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => copyToClipboard(sshFormData.publicKey, 'ssh_public')}
                                                className="absolute right-3 top-3 text-gray-500 hover:text-emerald-300 transition-colors"
                                            >
                                                {copiedMap.ssh_public ? <CopyCheck className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                            </button>
                                        </div>

                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Fingerprint (SHA256)</label>
                                            <input
                                                type="text"
                                                name="fingerprint"
                                                value={sshFormData.fingerprint}
                                                readOnly
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 pr-12 text-gray-100 text-sm focus:border-emerald-400/60 focus:outline-none transition-all cursor-not-allowed"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => copyToClipboard(sshFormData.fingerprint, 'ssh_fingerprint')}
                                                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-emerald-300 transition-colors"
                                            >
                                                {copiedMap.ssh_fingerprint ? <CopyCheck className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-white/[0.05] bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6 pb-20">
                                    <h4 className="text-[13px] font-semibold text-gray-300 mb-4">Additional options</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Notes</label>
                                            <textarea
                                                name="notes"
                                                value={sshFormData.notes}
                                                onChange={handleSshInputChange}
                                                rows={3}
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-emerald-400/60 focus:outline-none transition-all resize-y"
                                            />
                                        </div>
                                        {editingMeta?.createdAt && (
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] text-gray-500">
                                                <div className="rounded-lg border border-white/[0.08] px-3 py-2">
                                                    <span className="uppercase tracking-wider text-gray-400">Created</span>
                                                    <p className="text-gray-200 mt-1">{new Date(editingMeta.createdAt).toLocaleString()}</p>
                                                </div>
                                                <div className="rounded-lg border border-white/[0.08] px-3 py-2">
                                                    <span className="uppercase tracking-wider text-gray-400">Updated</span>
                                                    <p className="text-gray-200 mt-1">{new Date(editingMeta.updatedAt).toLocaleString()}</p>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </form>
                        ) : formMode === 'card' ? (
                            <form id="vault-card-form" onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[70vh] overflow-y-auto scrollbar-hide">
                                <div className="rounded-2xl border border-pink-400/20 bg-gradient-to-r from-pink-500/12 via-indigo-500/8 to-sky-500/12 p-4">
                                    <div className="flex items-center justify-between gap-3">
                                        <div>
                                            <p className="text-[14px] font-semibold text-white">Fast checkout profile</p>
                                            <p className="text-[12px] text-slate-300 mt-1">Store encrypted card details for secure autofill.</p>
                                        </div>
                                        <div className="px-3 py-1 rounded-full border border-pink-400/30 bg-pink-500/10 text-[10px] font-semibold tracking-wider uppercase text-pink-200">
                                            Card Vault
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-white/[0.05] bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6">
                                    <h4 className="text-[13px] font-semibold text-gray-300 mb-4 flex items-center gap-2">
                                        Item details
                                        <Star className="w-3.5 h-3.5 ml-auto text-gray-600 hover:text-amber-400 cursor-pointer transition-colors" />
                                    </h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-pink-300/90 uppercase tracking-wider z-10">Item name (required)</label>
                                            <input
                                                required
                                                type="text"
                                                name="title"
                                                value={cardFormData.title}
                                                onChange={handleCardInputChange}
                                                autoComplete="off"
                                                placeholder="e.g. Personal Visa, Office Card"
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-pink-400/60 focus:outline-none transition-all placeholder:text-gray-600"
                                            />
                                        </div>
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Folder</label>
                                            <select
                                                name="folder"
                                                value={cardFormData.folder}
                                                onChange={handleCardInputChange}
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-300 text-sm focus:border-pink-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                            >
                                                <option value="" className="bg-background text-white">-- Select --</option>
                                                <option value="nofolder" className="bg-background text-white">No folder</option>
                                                {sortedFolders.map((folderName) => (
                                                    <option key={folderName} value={folderName} className="bg-background text-white">
                                                        {folderName}
                                                    </option>
                                                ))}
                                            </select>
                                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-white/[0.05] bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6">
                                    <h4 className="text-[13px] font-semibold text-gray-300 mb-4">Card details</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-pink-300/90 uppercase tracking-wider z-10">Cardholder name</label>
                                            <input
                                                type="text"
                                                name="cardholderName"
                                                value={cardFormData.cardholderName}
                                                onChange={handleCardInputChange}
                                                autoComplete="off"
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-pink-400/60 focus:outline-none transition-all"
                                            />
                                        </div>

                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-pink-300/90 uppercase tracking-wider z-10">Card number (required)</label>
                                            <input
                                                required
                                                type={showCardSecretMap.number ? 'text' : 'password'}
                                                name="number"
                                                value={cardFormData.number}
                                                onChange={handleCardInputChange}
                                                inputMode="numeric"
                                                autoComplete="off"
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 pr-12 text-gray-100 text-sm focus:border-pink-400/60 focus:outline-none transition-all tracking-[0.18em]"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => { void toggleCardSecretVisibility('number'); }}
                                                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-pink-300 transition-colors"
                                            >
                                                {showCardSecretMap.number ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                        </div>

                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Brand</label>
                                            <select
                                                name="brand"
                                                value={cardFormData.brand}
                                                onChange={handleCardInputChange}
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-300 text-sm focus:border-pink-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                            >
                                                <option value="" className="bg-background text-white">-- Select --</option>
                                                {cardBrandOptions.map((brand) => (
                                                    <option key={brand} value={brand} className="bg-background text-white">{brand}</option>
                                                ))}
                                            </select>
                                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                        </div>

                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="relative">
                                                <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Expiration month</label>
                                                <select
                                                    name="expMonth"
                                                    value={cardFormData.expMonth}
                                                    onChange={handleCardInputChange}
                                                    className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-300 text-sm focus:border-pink-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                                >
                                                    <option value="" className="bg-background text-white">-- Select --</option>
                                                    {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((month) => (
                                                        <option key={month} value={month} className="bg-background text-white">{month}</option>
                                                    ))}
                                                </select>
                                                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                            </div>

                                            <div className="relative">
                                                <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Expiration year</label>
                                                <select
                                                    name="expYear"
                                                    value={cardFormData.expYear}
                                                    onChange={handleCardInputChange}
                                                    className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-300 text-sm focus:border-pink-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                                >
                                                    <option value="" className="bg-background text-white">-- Select --</option>
                                                    {Array.from({ length: 15 }, (_, i) => String(new Date().getFullYear() + i)).map((year) => (
                                                        <option key={year} value={year} className="bg-background text-white">{year}</option>
                                                    ))}
                                                </select>
                                                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                            </div>
                                        </div>

                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-pink-300/90 uppercase tracking-wider z-10">Security code (CVV)</label>
                                            <input
                                                type={showCardSecretMap.cvv ? 'text' : 'password'}
                                                name="cvv"
                                                value={cardFormData.cvv}
                                                onChange={handleCardInputChange}
                                                inputMode="numeric"
                                                autoComplete="off"
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 pr-12 text-gray-100 text-sm focus:border-pink-400/60 focus:outline-none transition-all tracking-[0.18em]"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => { void toggleCardSecretVisibility('cvv'); }}
                                                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-pink-300 transition-colors"
                                            >
                                                {showCardSecretMap.cvv ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-white/[0.05] bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6 pb-20">
                                    <h4 className="text-[13px] font-semibold text-gray-300 mb-4">Additional options</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Notes</label>
                                            <textarea
                                                name="notes"
                                                value={cardFormData.notes}
                                                onChange={handleCardInputChange}
                                                rows={4}
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-pink-400/60 focus:outline-none transition-all resize-y"
                                            />
                                        </div>
                                        <label className="flex items-center gap-2.5 cursor-pointer group">
                                            <input
                                                type="checkbox"
                                                name="reprompt"
                                                checked={cardFormData.reprompt}
                                                onChange={handleCardInputChange}
                                                className="appearance-none w-4 h-4 rounded border border-white/25 bg-transparent checked:bg-pink-500 checked:border-pink-500 transition-all cursor-pointer"
                                            />
                                            <span className="text-[13px] text-gray-400 group-hover:text-gray-300 transition-colors">Master password re-prompt</span>
                                        </label>
                                        <button type="button" className="text-pink-300/90 text-[12px] font-semibold flex items-center gap-1 hover:text-pink-200 transition-colors">
                                            <Plus className="w-3.5 h-3.5" /> Add field
                                        </button>
                                    </div>
                                </div>
                            </form>
                        ) : (
                            <form id="vault-identity-form" onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[70vh] overflow-y-auto scrollbar-hide">
                                <div className="rounded-2xl border border-violet-400/20 bg-gradient-to-r from-violet-500/14 via-purple-500/8 to-indigo-500/12 p-4">
                                    <div className="flex items-center justify-between gap-3">
                                        <div>
                                            <p className="text-[14px] font-semibold text-white">Profile autofill identity</p>
                                            <p className="text-[12px] text-slate-300 mt-1">Keep registration and contact details encrypted and ready.</p>
                                        </div>
                                        <div className="px-3 py-1 rounded-full border border-violet-400/30 bg-violet-500/10 text-[10px] font-semibold tracking-wider uppercase text-violet-200">
                                            Identity Vault
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-white/[0.05] bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6">
                                    <h4 className="text-[13px] font-semibold text-gray-300 mb-4 flex items-center gap-2">
                                        Item details
                                        <Star className="w-3.5 h-3.5 ml-auto text-gray-600 hover:text-amber-400 cursor-pointer transition-colors" />
                                    </h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-violet-300/90 uppercase tracking-wider z-10">Item name (required)</label>
                                            <input
                                                required
                                                type="text"
                                                name="titleItem"
                                                value={identityFormData.titleItem}
                                                onChange={handleIdentityInputChange}
                                                autoComplete="off"
                                                placeholder="e.g. Personal Identity, Work Profile"
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all placeholder:text-gray-600"
                                            />
                                        </div>
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Folder</label>
                                            <select
                                                name="folder"
                                                value={identityFormData.folder}
                                                onChange={handleIdentityInputChange}
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-300 text-sm focus:border-violet-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                            >
                                                <option value="" className="bg-background text-white">-- Select --</option>
                                                <option value="nofolder" className="bg-background text-white">No folder</option>
                                                {sortedFolders.map((folderName) => (
                                                    <option key={folderName} value={folderName} className="bg-background text-white">
                                                        {folderName}
                                                    </option>
                                                ))}
                                            </select>
                                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-white/[0.05] bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6">
                                    <h4 className="text-[13px] font-semibold text-gray-300 mb-4">Personal details</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Title</label>
                                            <select
                                                name="title"
                                                value={identityFormData.title}
                                                onChange={handleIdentityInputChange}
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-300 text-sm focus:border-violet-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                            >
                                                <option value="" className="bg-background text-white">-- Select --</option>
                                                {identityTitleOptions.map((opt) => (
                                                    <option key={opt} value={opt} className="bg-background text-white">{opt}</option>
                                                ))}
                                            </select>
                                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="relative">
                                                <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-violet-300/90 uppercase tracking-wider z-10">First name</label>
                                                <input type="text" name="firstName" value={identityFormData.firstName} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                            <div className="relative">
                                                <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Middle name</label>
                                                <input type="text" name="middleName" value={identityFormData.middleName} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="relative">
                                                <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-violet-300/90 uppercase tracking-wider z-10">Last name</label>
                                                <input type="text" name="lastName" value={identityFormData.lastName} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                            <div className="relative">
                                                <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Username</label>
                                                <input type="text" name="username" value={identityFormData.username} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                        </div>
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Company</label>
                                            <input type="text" name="company" value={identityFormData.company} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-white/[0.05] bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6">
                                    <h4 className="text-[13px] font-semibold text-gray-300 mb-4">Identification</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-violet-300/90 uppercase tracking-wider z-10">Social security number</label>
                                            <input
                                                type={showIdentitySecretMap.ssn ? 'text' : 'password'}
                                                name="ssn"
                                                value={identityFormData.ssn}
                                                onChange={handleIdentityInputChange}
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 pr-12 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all"
                                            />
                                            <button type="button" onClick={() => { void toggleIdentitySecretVisibility('ssn'); }} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-violet-300 transition-colors">
                                                {showIdentitySecretMap.ssn ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                        </div>
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Passport number</label>
                                            <input
                                                type={showIdentitySecretMap.passportNumber ? 'text' : 'password'}
                                                name="passportNumber"
                                                value={identityFormData.passportNumber}
                                                onChange={handleIdentityInputChange}
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 pr-12 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all"
                                            />
                                            <button type="button" onClick={() => { void toggleIdentitySecretVisibility('passportNumber'); }} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-violet-300 transition-colors">
                                                {showIdentitySecretMap.passportNumber ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                        </div>
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">License number</label>
                                            <input type="text" name="licenseNumber" value={identityFormData.licenseNumber} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-white/[0.05] bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6">
                                    <h4 className="text-[13px] font-semibold text-gray-300 mb-4">Contact info</h4>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-violet-300/90 uppercase tracking-wider z-10">Email</label>
                                            <input type="email" name="email" value={identityFormData.email} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                        </div>
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Phone</label>
                                            <input type="text" name="phone" value={identityFormData.phone} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-white/[0.05] bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6">
                                    <h4 className="text-[13px] font-semibold text-gray-300 mb-4">Address</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-violet-300/90 uppercase tracking-wider z-10">Address 1</label>
                                            <input type="text" name="address1" value={identityFormData.address1} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                        </div>
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Address 2</label>
                                            <input type="text" name="address2" value={identityFormData.address2} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                        </div>
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Address 3</label>
                                            <input type="text" name="address3" value={identityFormData.address3} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="relative">
                                                <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">City / Town</label>
                                                <input type="text" name="city" value={identityFormData.city} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                            <div className="relative">
                                                <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">State / Province</label>
                                                <input type="text" name="state" value={identityFormData.state} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="relative">
                                                <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">ZIP / Postal code</label>
                                                <input type="text" name="postalCode" value={identityFormData.postalCode} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                            <div className="relative">
                                                <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Country</label>
                                                <input type="text" name="country" value={identityFormData.country} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-white/[0.05] bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6 pb-20">
                                    <h4 className="text-[13px] font-semibold text-gray-300 mb-4">Additional options</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label className="absolute -top-2 left-3 bg-[#0d1117] px-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wider z-10">Notes</label>
                                            <textarea
                                                name="notes"
                                                value={identityFormData.notes}
                                                onChange={handleIdentityInputChange}
                                                rows={4}
                                                className="w-full bg-transparent border border-white/[0.10] rounded-lg px-4 py-3 text-gray-100 text-sm focus:border-violet-400/60 focus:outline-none transition-all resize-y"
                                            />
                                        </div>
                                        <label className="flex items-center gap-2.5 cursor-pointer group">
                                            <input
                                                type="checkbox"
                                                name="reprompt"
                                                checked={identityFormData.reprompt}
                                                onChange={handleIdentityInputChange}
                                                className="appearance-none w-4 h-4 rounded border border-white/25 bg-transparent checked:bg-violet-500 checked:border-violet-500 transition-all cursor-pointer"
                                            />
                                            <span className="text-[13px] text-gray-400 group-hover:text-gray-300 transition-colors">Master password re-prompt</span>
                                        </label>
                                        <button type="button" className="text-violet-300/90 text-[12px] font-semibold flex items-center gap-1 hover:text-violet-200 transition-colors">
                                            <Plus className="w-3.5 h-3.5" /> Add field
                                        </button>
                                    </div>
                                </div>
                            </form>
                        )}

                        {/* Footer actions - outside the scrollable form */}
                        <div className="px-6 py-4 border-t border-white/[0.06] flex gap-3 bg-[#0a0e13]">
                            <button
                                type="submit"
                                form={formMode === 'card' ? 'vault-card-form' : formMode === 'identity' ? 'vault-identity-form' : formMode === 'note' ? 'vault-note-form' : formMode === 'sshkey' ? 'vault-ssh-form' : 'vault-login-form'}
                                disabled={saving}
                                className={`px-5 py-2.5 disabled:opacity-50 text-white rounded-lg font-semibold transition-all text-[13px] ${formMode === 'card' ? 'bg-pink-600 hover:bg-pink-500' : formMode === 'identity' ? 'bg-violet-600 hover:bg-violet-500' : formMode === 'note' ? 'bg-amber-600 hover:bg-amber-500' : formMode === 'sshkey' ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-indigo-600 hover:bg-indigo-500'}`}
                            >
                                {saving ? 'Saving...' : 'Save'}
                            </button>
                            <button type="button" onClick={() => { resetForm(); setFormError(null); }} className="px-5 py-2.5 rounded-lg font-semibold text-gray-400 hover:text-white hover:bg-white/5 transition-all text-[13px]">
                                Cancel
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showFolderModal && (
                <React.Suspense fallback={null}>
                    <VaultFolderModal
                        onClose={closeFolderModal}
                        onSubmit={handleCreateFolder}
                        folderInputRef={folderInputRef}
                        newFolderName={newFolderName}
                        onNewFolderNameChange={setNewFolderName}
                        folderError={folderError}
                        canSave={Boolean(sanitizeFolderValue(newFolderName))}
                    />
                </React.Suspense>
            )}

            {showAddFolderModal && (
                <React.Suspense fallback={null}>
                    <VaultAddFolderModal
                        onClose={closeAddFolderModal}
                        onSubmit={handleAddToFolderSubmit}
                        selectedCount={selectedIds.length}
                        addFolderValue={addFolderValue}
                        onAddFolderValueChange={setAddFolderValue}
                        sortedFolders={sortedFolders}
                        addFolderError={addFolderError}
                        addFolderSaving={addFolderSaving}
                    />
                </React.Suspense>
            )}

            {confirmDialog.open && (
                <React.Suspense fallback={null}>
                    <VaultConfirmDialog
                        dialog={confirmDialog}
                        onClose={closeConfirmDialog}
                    />
                </React.Suspense>
            )}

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
                onVerifyCode={() => { void handleVerifyStepUpCode(); }}
                onVerifyPasskey={() => { void handleVerifyStepUpPasskey(); }}
                formatDateTime={formatStepUpDateTime}
            />

            {/* Main Layout: Sidebar + Content */}
            <div className="flex gap-0 overflow-hidden" style={{ height: 'calc(100vh - 160px)' }}>
                {/* â”€â”€â”€ Left Filter Sidebar â”€â”€â”€ */}
                <div className="hidden w-64 shrink-0 lg:block border-r border-white/10 h-full overflow-y-auto custom-scrollbar">
                    <div className="bg-background/40 backdrop-blur-3xl px-5 py-6 h-full">
                        {/* Sidebar Search */}
                        <div className="relative mb-7">
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500 w-4 h-4" />
                            <input
                                type="text"
                                placeholder="Search vault..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="w-full bg-white/[0.03] border border-white/5 text-gray-300 rounded-xl pl-10 pr-4 py-2.5 text-[13px] focus:outline-none focus:border-indigo-500/50 transition-all placeholder:text-gray-600"
                            />
                        </div>

                        {/* Sidebar Sections */}
                        {sidebarSections.map((section) => {
                            const isOpen = sectionOpen[section.id];
                            const isFolderSection = section.id === 'folders';
                            return (
                                <div key={section.title} className="mb-7">
                                    <button
                                        type="button"
                                        onClick={() => toggleSection(section.id)}
                                        className="w-full flex items-center gap-2 mb-3 px-1 text-left"
                                    >
                                        <ChevronDown className={`w-3.5 h-3.5 text-gray-600 transition-transform ${isOpen ? '' : '-rotate-90'}`} />
                                        <span className={`text-[11px] font-bold uppercase tracking-widest ${isFolderSection ? 'text-cyan-300/80' : 'text-indigo-400/80'}`}>
                                            {section.title}
                                        </span>
                                    </button>
                                    {isOpen && (
                                        <div className="space-y-1">
                                            {section.items.map((sItem) => {
                                                const isActive = activeFilter === sItem.id;
                                                const isFavoriteFilter = sItem.id === 'favorites';
                                                const iconClassName = `w-[18px] h-[18px] shrink-0 transition-transform duration-300 group-hover/item:scale-110 ${isFavoriteFilter && isActive ? 'fill-current' : ''}`;
                                                return (
                                                    <button
                                                        key={sItem.id}
                                                        onClick={() => setActiveFilter(sItem.id)}
                                                        className={`w-full flex items-center gap-4 px-4 py-3 rounded-xl text-[14px] transition-all duration-200 group/item ${isActive
                                                            ? (isFolderSection
                                                                ? 'bg-cyan-500/10 text-cyan-100 font-bold border border-cyan-400/25 shadow-[0_0_15px_rgba(34,211,238,0.15)]'
                                                                : 'bg-indigo-500/10 text-white font-bold border border-indigo-500/20 shadow-[0_0_15px_rgba(99,102,241,0.1)]')
                                                            : (isFolderSection
                                                                ? 'text-slate-300 hover:bg-cyan-500/[0.06] hover:text-cyan-100 border border-transparent'
                                                                : 'text-gray-400 hover:bg-white/[0.03] hover:text-gray-200 border border-transparent')
                                                            }`}
                                                    >
                                                        <sItem.icon className={iconClassName} style={{ color: sItem.color }} />
                                                        {sItem.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            );
                        })}

                        {/* Trash */}
                        <div className="mt-2 pt-3 border-t border-white/5">
                            <button
                                onClick={() => setActiveFilter('trash')}
                                className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] transition-all ${activeFilter === 'trash'
                                    ? 'bg-rose-500/15 text-rose-200 border border-rose-500/30 shadow-[0_0_14px_rgba(244,63,94,0.15)]'
                                    : 'text-rose-300/80 hover:bg-rose-500/10 hover:text-rose-200 border border-transparent'
                                    }`}
                            >
                                <Trash2 className="w-[16px] h-[16px]" />
                                Trash
                            </button>
                        </div>
                    </div>
                </div>

                {/* â”€â”€â”€ Main Content Area â”€â”€â”€ */}
                <div className="flex-1 min-w-0 h-full overflow-y-auto custom-scrollbar">
                    {/* Mobile Search */}
                    <div className="lg:hidden mb-4">
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 w-5 h-5" />
                            <input
                                type="text"
                                placeholder="Search vault..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="w-full bg-[#0d1117] border border-gray-700/40 text-gray-200 rounded-xl pl-10 pr-4 py-3 focus:outline-none focus:ring-1 focus:ring-indigo-500 transition-colors"
                            />
                        </div>
                    </div>
                    {activeFilter === 'trash' && (
                        <div className="bg-amber-500/10 border border-amber-500/40 text-amber-200 p-4 rounded-xl mb-6 mx-2 text-[13px] flex items-center gap-3">
                            <AlertCircle className="w-5 h-5" />
                            Items that have been in Trash for more than 30 days will be permanently deleted.
                        </div>
                    )}

                    {!loading && filteredItems.length === 0 && activeFilter === 'favorites' ? (
                        <div className="flex flex-col items-center justify-center bg-background/40 backdrop-blur-3xl border border-white/10 shadow-glass rounded-[2rem] m-2 lg:m-0" style={{ minHeight: 'calc(100vh - 160px)' }}>
                            <div className="w-20 h-20 rounded-full bg-amber-500/10 border border-amber-400/30 flex items-center justify-center mb-5">
                                <Star className="w-9 h-9 text-amber-300" />
                            </div>
                            <h3 className="text-xl font-semibold text-gray-200">You haven&apos;t favorited any items</h3>
                            <p className="text-gray-500 mt-2 max-w-sm text-center text-sm">
                                Add frequently used items to Favorites for quick access.
                            </p>
                        </div>
                    ) : !loading && filteredItems.length === 0 && activeFilter === 'trash' ? (
                        <div className="flex flex-col items-center justify-center bg-background/40 backdrop-blur-3xl border border-white/10 shadow-glass rounded-[2rem] m-2 lg:m-0" style={{ minHeight: 'calc(100vh - 160px)' }}>
                            <div className="w-20 h-20 rounded-full bg-rose-500/10 border border-rose-400/30 flex items-center justify-center mb-5">
                                <Trash2 className="w-9 h-9 text-rose-300" />
                            </div>
                            <h3 className="text-xl font-semibold text-gray-200">Trash is empty</h3>
                            <p className="text-gray-500 mt-2 max-w-sm text-center text-sm">
                                Deleted items will appear here for 30 days before being permanently removed.
                            </p>
                        </div>
                    ) : !loading && filteredItems.length === 0 && activeFilter === 'weak' ? (
                        <div className="flex flex-col items-center justify-center bg-background/40 backdrop-blur-3xl border border-white/10 shadow-glass rounded-[2rem] m-2 lg:m-0" style={{ minHeight: 'calc(100vh - 160px)' }}>
                            <div className="w-20 h-20 rounded-full bg-emerald-500/10 border border-emerald-400/30 flex items-center justify-center mb-5">
                                <AlertCircle className="w-9 h-9 text-emerald-300" />
                            </div>
                            <h3 className="text-xl font-semibold text-gray-200">No weak passwords</h3>
                            <p className="text-gray-500 mt-2 max-w-sm text-center text-sm">
                                Great. No weak login passwords were detected in your vault.
                            </p>
                        </div>
                    ) : !loading && filteredItems.length === 0 && activeFilter === 'reused' ? (
                        <div className="flex flex-col items-center justify-center bg-background/40 backdrop-blur-3xl border border-white/10 shadow-glass rounded-[2rem] m-2 lg:m-0" style={{ minHeight: 'calc(100vh - 160px)' }}>
                            <div className="w-20 h-20 rounded-full bg-emerald-500/10 border border-emerald-400/30 flex items-center justify-center mb-5">
                                <Copy className="w-9 h-9 text-emerald-300" />
                            </div>
                            <h3 className="text-xl font-semibold text-gray-200">No reused passwords</h3>
                            <p className="text-gray-500 mt-2 max-w-sm text-center text-sm">
                                Great. No reused login passwords were detected in your vault.
                            </p>
                        </div>
                    ) : !loading && filteredItems.length === 0 && activeFilter === 'pwned' ? (
                        <div className="flex flex-col items-center justify-center bg-background/40 backdrop-blur-3xl border border-white/10 shadow-glass rounded-[2rem] m-2 lg:m-0" style={{ minHeight: 'calc(100vh - 160px)' }}>
                            <div className="w-20 h-20 rounded-full bg-emerald-500/10 border border-emerald-400/30 flex items-center justify-center mb-5">
                                <ShieldCheck className="w-9 h-9 text-emerald-300" />
                            </div>
                            <h3 className="text-xl font-semibold text-gray-200">No compromised passwords</h3>
                            <p className="text-gray-500 mt-2 max-w-sm text-center text-sm">
                                Great. No login passwords matched known breach datasets.
                            </p>
                        </div>
                    ) : !loading && filteredItems.length === 0 ? (
                        <div className="flex flex-col items-center justify-center bg-background/40 backdrop-blur-3xl border border-white/10 shadow-glass rounded-[2rem] m-2 lg:m-0" style={{ minHeight: 'calc(100vh - 160px)' }}>
                            <KeyRound className="w-16 h-16 text-gray-700 mb-5" />
                            <h3 className="text-xl font-semibold text-gray-300">Your vault is empty</h3>
                            <p className="text-gray-500 mt-2 mb-7 max-w-sm text-center text-sm">Store your first secure password or generate a new one to get started.</p>
                            <button
                                onClick={() => openNewItemForFilter(
                                    ['trash', 'weak', 'reused', 'pwned'].includes(activeFilter)
                                        ? 'login'
                                        : activeFilter
                                )}
                                className="bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-2.5 rounded-lg font-medium transition-colors text-sm"
                            >
                                Add First Item
                            </button>
                        </div>
                    ) : (
                        <div className="bg-background/40 backdrop-blur-3xl border border-white/10 rounded-[2rem] flex flex-col shadow-glass mx-2 lg:mx-0" style={{ minHeight: 'calc(100vh - 160px)' }}>
                            <div className="flex items-center px-6 py-5 border-b border-white/10 text-[11px] text-slate-400 font-semibold uppercase tracking-[0.15em]">
                                <div className="w-12 shrink-0 flex items-center justify-center">
                                    <input
                                        type="checkbox"
                                        className="appearance-none w-4 h-4 rounded-md cursor-pointer border border-white/30 bg-transparent checked:bg-cyan-500/20 checked:border-cyan-400 transition-all flex items-center justify-center after:content-['âœ“'] after:text-white after:text-[10px] after:hidden checked:after:block"
                                        checked={filteredItems.length > 0 && selectedIds.length === filteredItems.length}
                                        onChange={toggleSelectAll}
                                    />
                                </div>
                                <div className="flex-1 pl-4">Name</div>
                                <div className="flex-1 text-center hidden md:block">Security</div>
                                <div className="flex-1 text-center hidden md:block">Owner</div>
                                <div className="w-14 shrink-0 flex items-center justify-end">
                                    <button
                                        ref={headerMenuBtnRef}
                                        onClick={toggleHeaderMenu}
                                        className="p-2 rounded-lg text-slate-500 hover:text-slate-300 hover:bg-white/5 transition-all"
                                    >
                                        <MoreVertical className="w-5 h-5" />
                                    </button>
                                </div>
                            </div>

                            {/* Header Menu Portal */}
                            {headerMenuOpen && createPortal(
                                <div
                                    ref={headerMenuRef}
                                    className="fixed w-[200px] bg-background/90 backdrop-blur-3xl border border-white/10 rounded-2xl shadow-glass py-2"
                                    style={{ top: headerMenuPos.top, left: headerMenuPos.left, zIndex: 9999 }}
                                >
                                    {activeFilter !== 'trash' && (
                                        <button
                                            className="w-full flex items-center gap-3 px-4 py-2.5 text-[13px] text-gray-300 hover:bg-gray-700/40 hover:text-white transition-colors"
                                            onClick={() => {
                                                setHeaderMenuOpen(false);
                                                openAddFolderModal();
                                            }}
                                        >
                                            <Folder className="w-4 h-4" /> Add to folder
                                        </button>
                                    )}
                                    <div className="h-px bg-gray-700/40 my-2 mx-3" />
                                    {activeFilter === 'trash' ? (
                                        <button
                                            disabled={selectedIds.length === 0}
                                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-[13px] transition-colors ${selectedIds.length === 0
                                                ? 'text-gray-500 cursor-not-allowed'
                                                : 'text-emerald-300 hover:bg-gray-700/40 hover:text-emerald-200'
                                                }`}
                                            onClick={() => {
                                                if (selectedIds.length === 0) return;
                                                setHeaderMenuOpen(false);
                                                openConfirmDialog({
                                                    title: `Restore ${selectedIds.length} item${selectedIds.length === 1 ? '' : 's'}?`,
                                                    description: 'These items will be moved back to your vault.',
                                                    confirmLabel: 'Restore',
                                                    variant: 'primary',
                                                    onConfirm: handleBulkRestore,
                                                });
                                            }}
                                        >
                                            <RotateCcw className="w-4 h-4" />
                                            Restore selected{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}
                                        </button>
                                    ) : null}
                                    {activeFilter === 'trash' ? (
                                        <button
                                            disabled={selectedIds.length === 0}
                                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-[13px] transition-colors ${selectedIds.length === 0
                                                ? 'text-gray-500 cursor-not-allowed'
                                                : 'text-rose-400 hover:bg-gray-700/40 hover:text-rose-300'
                                                }`}
                                            onClick={() => {
                                                if (selectedIds.length === 0) return;
                                                setHeaderMenuOpen(false);
                                                openConfirmDialog({
                                                    title: `Permanently delete ${selectedIds.length} item${selectedIds.length === 1 ? '' : 's'}?`,
                                                    description: 'This will permanently delete the selected items. This action cannot be undone.',
                                                    confirmLabel: `Delete ${selectedIds.length}`,
                                                    variant: 'danger',
                                                    onConfirm: handleBulkPermanentDelete,
                                                });
                                            }}
                                        >
                                            <Trash2 className="w-4 h-4" />
                                            Permanently delete selected{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}
                                        </button>
                                    ) : (
                                        <button
                                            disabled={selectedIds.length === 0}
                                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-[13px] transition-colors ${selectedIds.length === 0
                                                ? 'text-gray-500 cursor-not-allowed'
                                                : 'text-rose-400 hover:bg-gray-700/40 hover:text-rose-300'
                                                }`}
                                            onClick={() => {
                                                if (selectedIds.length === 0) return;
                                                setHeaderMenuOpen(false);
                                                openConfirmDialog({
                                                    title: `Move ${selectedIds.length} item${selectedIds.length === 1 ? '' : 's'} to Trash?`,
                                                    description: 'Items will be moved to Trash and automatically deleted after 30 days.',
                                                    confirmLabel: 'Move to Trash',
                                                    variant: 'danger',
                                                    onConfirm: handleBulkDelete,
                                                });
                                            }}
                                        >
                                            <Trash2 className="w-4 h-4" /> Delete
                                        </button>
                                    )}
                                </div>,
                                document.body
                            )}

                            {/* List Rows */}
                            <React.Suspense fallback={<div className="flex-1 px-6 py-6 text-sm text-slate-400">Loading items...</div>}>
                                <div className="flex-1">
                                    {filteredItems.map((item, index) => (
                                        <VaultRow
                                            key={item.id}
                                            item={item}
                                            securityStatus={securityStatusById[item.id] || 'na'}
                                            isSelected={selectedIds.includes(item.id)}
                                            onToggleSelection={() => toggleSelectItem(item.id)}
                                            isLast={index === filteredItems.length - 1}
                                            showPassword={showPasswordMap[item.id]}
                                            onTogglePassword={() => { void togglePasswordVisibility(item.id); }}
                                            onCopyUsername={() => copyToClipboard(item.username, `user_${item.id}`)}
                                            onCopyPassword={() => copyToClipboard(item.password, `pass_${item.id}`)}
                                            onCopyValue={(value, id) => copyToClipboard(value, id)}
                                            copiedUser={copiedMap[`user_${item.id}`]}
                                            copiedPass={copiedMap[`pass_${item.id}`]}
                                            onEdit={() => editItem(item)}
                                            onDelete={() => handleDelete(item.id)}
                                            onToggleFavorite={() => handleToggleFavorite(item)}
                                            onShowAttachments={() => handleShowAttachments(item)}
                                            onClone={() => handleClone(item)}
                                            onRotateItemKey={() => handleRotateItemKey(item)}
                                            isTrashView={activeFilter === 'trash'}
                                            onRestore={() => openConfirmDialog({
                                                title: 'Restore item?',
                                                description: 'This will move the item back to your vault.',
                                                confirmLabel: 'Restore',
                                                variant: 'primary',
                                                onConfirm: () => handleRestore(item.id),
                                            })}
                                            onPermanentDelete={() => openConfirmDialog({
                                                title: 'Permanently delete item?',
                                                description: 'This will permanently delete the item. This action cannot be undone.',
                                                confirmLabel: 'Delete permanently',
                                                variant: 'danger',
                                                onConfirm: () => handlePermanentDelete(item.id),
                                            })}
                                        />
                                    ))}
                                </div>
                            </React.Suspense>

                            {/* Item count footer */}
                            <div className="px-6 py-3 border-t border-white/10 text-[12px] text-slate-400 font-medium mt-auto">
                                {filteredItems.length} item{filteredItems.length !== 1 ? 's' : ''}
                            </div>
                        </div>
                    )
                    }
                </div>
            </div>
        </div>
    );
};

export default Vault;

