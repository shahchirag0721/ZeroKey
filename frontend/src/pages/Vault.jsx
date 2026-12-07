import WorkspaceContextBadge from '@/components/workspace/WorkspaceContextBadge';
import VaultEmptyState from '@/components/vault/VaultEmptyState';
﻿import React, { useEffect, useLayoutEffect, useState, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import LoadingState, { WorkspaceLoadError } from '@/components/LoadingState';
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
    Layers3,
    Star,
    Copy as CopyIcon,
    RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import '@/styles/vault-workspace.css';
import VaultCollectionOverview from '@/components/vault/VaultCollectionOverview';
import VaultEditorShell from '@/components/vault/VaultEditorShell';
import VaultItemDetails from '@/components/vault/VaultItemDetails';
import VaultTrashSummary from '@/components/vault/VaultTrashSummary';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { clearAuthToken } from '@/lib/authToken';
import { apiUrl } from '@/lib/apiBase';
import { buildVaultFieldAad, PERSONAL_VAULT_BINDING_ID } from '@/lib/vaultCrypto';
import { checkPasswordWithPwned, checkPasswordsBatch } from '@/lib/pwnedPasswords';
import { appendLocalPasswordHistoryEvent } from '@/lib/passwordHistoryLocal';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { copyTextToClipboardSecure } from '@/lib/clipboardSecurity';
import { onSecurityPreferencesUpdated, readSecurityPreferences, writeSecurityPreferences } from '@/lib/securityPreferences';
import { decodeVaultWebsites, encodeVaultWebsites, getVaultWebsiteUrl, MAX_VAULT_WEBSITES } from '@/lib/vaultWebsites';
import { getVaultAuthenticatorCode, parseVaultAuthenticator } from '@/lib/vaultAuthenticator';
import VaultWebsiteIcon from '@/components/vault/VaultWebsiteIcon';
import { securePick, secureShuffle } from '@/lib/cryptoRandom';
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
    additionalUrls: [],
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
    const [remoteWebsiteIcons, setRemoteWebsiteIcons] = useState(() => readSecurityPreferences().remoteWebsiteIcons);
    useEffect(() => onSecurityPreferencesUpdated(prefs => setRemoteWebsiteIcons(prefs.remoteWebsiteIcons)), []);
    const [search, setSearch] = useState(() => new URLSearchParams(location.search).get('search') || '');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [loadFailure, setLoadFailure] = useState(null);
    const [showForm, setShowForm] = useState(false);
    const [detailItemId, setDetailItemId] = useState(null);
    const [formMode, setFormMode] = useState('login');
    const [editingId, setEditingId] = useState(null);
    const [draftFavorite, setDraftFavorite] = useState(false);
    const [pendingFavorites, setPendingFavorites] = useState(() => new Set());
    const favoriteWrites = useRef(new Set());
    const [editingOriginalLoginPassword, setEditingOriginalLoginPassword] = useState('');
    const [showNewMenu, setShowNewMenu] = useState(false);
    const [activeFilter, setActiveFilter] = useState('all');
    const newMenuRef = useRef(null);
    const creationRequestRef = useRef(null);

    const [formData, setFormData] = useState(emptyLoginForm);
    const addedWebsiteRef = useRef(null);
    const shouldFocusAddedWebsite = useRef(false);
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
    const [authenticatorPreview, setAuthenticatorPreview] = useState(null);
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
        setSearch(params.get('search') || '');
        const type = (params.get('type') || '').toLowerCase();
        const security = (params.get('security') || '').toLowerCase();
        if (type === 'all' || type === 'login' || type === 'card' || type === 'identity' || type === 'note' || type === 'sshkey') {
            setActiveFilter(type);
            if (type !== 'all' && params.get('create') === '1' && creationRequestRef.current !== location.key) {
                creationRequestRef.current = location.key;
                setFormMode(type);
                setFormData(emptyLoginForm);
                setCardFormData(emptyCardForm);
                setIdentityFormData(emptyIdentityForm);
                setNoteFormData(emptyNoteForm);
                setSshFormData(emptySshForm);
                setEditingId(null);
                setShowForm(true);
            }
            return;
        }
        if (security === 'weak' || security === 'reused' || security === 'pwned') {
            setActiveFilter(security);
        }
    }, [location.search, location.key]);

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
        rootGeneration: encryptor.rootGeneration,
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
                        const websites = decodeVaultWebsites(url);
                        return {
                            ...item,
                            title,
                            username,
                            password,
                            authenticatorKey: authenticatorKey || '',
                            url: websites[0] || '',
                            websites,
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
            setLoadFailure(null);
        } catch (err) {
            setLoadFailure(err);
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
            setDetailItemId(null);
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
            setAuthenticatorPreview(null);
            setDraftFavorite(false);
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
        const input = formData.authenticatorKey;
        const authenticator = isUnlocked && showForm && formMode === 'login' && parseVaultAuthenticator(input);
        setAuthenticatorPreview(null);
        if (!authenticator) return;
        let active = true;
        let running = false;
        const update = async () => {
            if (running) return;
            running = true;
            try {
                const result = await getVaultAuthenticatorCode(authenticator);
                if (active) setAuthenticatorPreview({ ...result, input });
            } catch {
                if (active) setAuthenticatorPreview({ input, error: true });
            } finally {
                running = false;
            }
        };
        void update();
        const timer = window.setInterval(update, 1000);
        return () => {
            active = false;
            window.clearInterval(timer);
        };
    }, [formData.authenticatorKey, formMode, showForm, isUnlocked]);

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

    const handleInputChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    useLayoutEffect(() => {
        if (!shouldFocusAddedWebsite.current) return;
        shouldFocusAddedWebsite.current = false;
        addedWebsiteRef.current?.focus();
    }, [formData.additionalUrls.length]);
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

    const handleVerifyStepUpCode = useCallback(async (credentials) => {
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
    const [invalidWebsiteId, setInvalidWebsiteId] = useState(null);
    const [saving, setSaving] = useState(false);

    const clearWebsiteError = () => {
        if (!invalidWebsiteId) return;
        setInvalidWebsiteId(null);
        setFormError(null);
    };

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
        const normalizedPassword = formData.password.trim();
        const passwordChanged = !editingId || formData.password !== editingOriginalLoginPassword;
        if (!normalizedPassword && (loginPasswordRequired || passwordChanged)) {
            setFormError('Password is required.');
            return;
        }
        setInvalidWebsiteId(null);
        const authenticator = parseVaultAuthenticator(formData.authenticatorKey);
        if (formData.authenticatorKey.trim() && !authenticator) {
            setFormError('Enter a valid Base32 key or a supported TOTP setup URI.');
            document.getElementById('vault-login-form-authenticatorKey')?.focus();
            return;
        }
        const savedWebsites = editorItem?.websites ?? [];
        const websites = [];
        for (const [index, value] of [formData.url, ...formData.additionalUrls].entries()) {
            if (!value.trim()) continue;
            const website = getVaultWebsiteUrl(value);
            if (!website && !savedWebsites.includes(value)) {
                const inputId = index === 0 ? 'vault-login-website' : 'vault-login-website-' + (index + 1);
                setInvalidWebsiteId(inputId);
                setFormError(`Website ${index + 1} must be a valid HTTP or HTTPS address.`);
                document.getElementById(inputId)?.focus();
                return;
            }
            websites.push(website || value);
        }
        const serializedWebsites = encodeVaultWebsites([...new Set(websites)]);
        setSaving(true);
        try {
            let securityRisk = null;
            let securityRiskCount = 0;
            if (passwordChanged) {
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
            }

            const folderValue = sanitizeFolderValue(formData.folder);
            const existingEnvelope = resolveEncryptorSeed(editingId);
            const encryptor = await getItemEncryptor(existingEnvelope);
            const targetItemId = editingId || generateVaultItemId();
            const encryptField = createFieldEncryptor(encryptor, targetItemId, 'login');
            const [sitePayload, usernamePayload, passwordPayload] = await Promise.all([
                encryptField('siteEncrypted', formData.title),
                encryptField('usernameEncrypted', formData.username || ''),
                passwordChanged || !existingEnvelope ? encryptField('passwordEncrypted', formData.password) : null,
            ]);
            const totpPayload = authenticator
                ? await encryptField('totpSecretEncrypted', authenticator.storedValue)
                : null;
            const urlPayload = serializedWebsites
                ? await encryptField('urlEncrypted', serializedWebsites)
                : null;
            const notesPayload = formData.notes && formData.notes.trim().length > 0
                ? await encryptField('notesEncrypted', formData.notes.trim())
                : null;
            const encryptedFolder = await encryptFolderValueForPayload(folderValue, encryptField);
            const payload = withEnvelopePayload({
                siteEncrypted: sitePayload.ciphertext, siteNonce: sitePayload.nonce,
                usernameEncrypted: usernamePayload.ciphertext, usernameNonce: usernamePayload.nonce,
                ...(passwordPayload ? { passwordEncrypted: passwordPayload.ciphertext, passwordNonce: passwordPayload.nonce } : {}),
                totpSecretEncrypted: totpPayload ? totpPayload.ciphertext : null, totpSecretNonce: totpPayload ? totpPayload.nonce : null,
                urlEncrypted: urlPayload ? urlPayload.ciphertext : null, urlNonce: urlPayload ? urlPayload.nonce : null,
                notesEncrypted: notesPayload ? notesPayload.ciphertext : null, notesNonce: notesPayload ? notesPayload.nonce : null,
                itemType: 'login',
                folder: encryptedFolder,
                ...(!editingId ? { favorite: draftFavorite } : {}),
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

            const shouldPersistAuthenticator = Boolean(authenticator);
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
                action: editingId ? (passwordChanged ? 'vault_password_changed' : 'vault_item_updated') : 'vault_item_created',
                status: securityRisk ? 'warning' : 'success',
                itemType: 'login',
                itemId: savedItem?.id || editingId || null,
                title: formData.title || 'login item',
                metadata: {
                    securityRisk,
                    securityRiskCount,
                },
            });
            if (editingId && passwordChanged) {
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
                });
            } else if (!editingId) {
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
                });
            }
            resetForm();
            void fetchItems();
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
                ...(!editingId ? { favorite: draftFavorite } : {}),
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
                ...(!editingId ? { favorite: draftFavorite } : {}),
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
                ...(!editingId ? { favorite: draftFavorite } : {}),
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
            const sshMetaRaw = buildSshMeta({ ...sshFormData, folder: folderValue, favorite: editorFavorite });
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
                ...(!editingId ? { favorite: draftFavorite } : {}),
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
        setFormError(null);
        setShowGeneratorPanel(false);
        setShowPasswordMap(prev => ({ ...prev, preview: false, authenticator: false }));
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
            });
            setShowSshPrivate(false);
            setEditingMeta({ createdAt: item.createdAt, updatedAt: item.updatedAt });
            setEditingId(item.id);
            setShowForm(true);
            return;
        }
        setFormMode('login');
        setInvalidWebsiteId(null);
        setEditingOriginalLoginPassword(item.decryptError ? '' : (item.password || ''));
        setFormData({
            title: item.title,
            username: item.username || '',
            password: item.decryptError ? '' : item.password || '',
            authenticatorKey: item.decryptError ? '' : (item.authenticatorKey || ''),
            url: item.url || '',
            additionalUrls: item.websites?.slice(1) || [],
            folder: item.folder || '',
            notes: item.notes || '',
        });
        setEditingId(item.id); setShowForm(true);
    };

    const resetForm = () => {
        setInvalidWebsiteId(null);
        setDraftFavorite(false);
        setShowGeneratorPanel(false);
        setShowPasswordMap(prev => ({ ...prev, preview: false, authenticator: false }));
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

        const passwordChars = [];
        // Keep at least one number/special when corresponding include toggle is enabled.
        if (genInclude.numbers) passwordChars.push(securePick(numbers));
        if (genInclude.special) passwordChars.push(securePick(symbols));
        // Fill the rest
        while (passwordChars.length < genLength) passwordChars.push(securePick(pool));
        // Shuffle
        const password = secureShuffle(passwordChars).join('').substring(0, genLength);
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
            authenticator: false,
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
        toast.success(isPasswordCopy ? 'Password copied to clipboard.' : 'Copied to clipboard.');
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
            payload.rootGeneration = encryptor.rootGeneration;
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
        if (favoriteWrites.current.has(item.id)) return;
        favoriteWrites.current.add(item.id);
        setPendingFavorites(new Set(favoriteWrites.current));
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
        } finally {
            favoriteWrites.current.delete(item.id);
            setPendingFavorites(new Set(favoriteWrites.current));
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
            const totpPayload = item.authenticatorKey
                ? await encryptField('totpSecretEncrypted', item.authenticatorKey)
                : null;
            const serializedWebsites = encodeVaultWebsites(item.websites || (item.url ? [item.url] : []));
            const urlPayload = serializedWebsites
                ? await encryptField('urlEncrypted', serializedWebsites)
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
        { id: 'nofolder', label: 'No folder', icon: Folder, tone: 'folder' },
        ...sortedFolders.map((folderName) => ({
            id: `folder:${folderName}`,
            label: folderName,
            icon: Folder,
            tone: 'folder',
        })),
    ];

    const sidebarSections = [
        {
            id: 'items',
            title: 'Item types',
            items: [
                { id: 'favorites', label: 'Favorites', icon: Star, tone: 'amber' },
                { id: 'login', label: 'Login', icon: Globe, tone: 'blue' },
                { id: 'card', label: 'Card', icon: CreditCard, tone: 'rose' },
                { id: 'identity', label: 'Identity', icon: User, tone: 'violet' },
                { id: 'note', label: 'Note', icon: FileText, tone: 'amber' },
                { id: 'sshkey', label: 'SSH key', icon: Key, tone: 'green' },
            ],
        },
        {
            id: 'folders',
            title: 'Folders',
            items: folderSectionItems,
        },
    ];
    const renderVaultFilter = ({ id, label, icon: Icon, tone }) => (
        <button key={id} type="button" className="zk-vault-filter-item"
            aria-pressed={activeFilter === id} onClick={() => setActiveFilter(id)}>
            <span className="zk-vault-filter-icon" data-tone={tone}><Icon size={20} aria-hidden="true" /></span>
            <span className="zk-vault-filter-label">{label}</span>
            <ChevronRight className="zk-vault-filter-current" size={14} aria-hidden="true" />
        </button>
    );

    const hasAuthenticatorInput = Boolean(formData.authenticatorKey.trim());
    const authenticatorInputInvalid = hasAuthenticatorInput && !parseVaultAuthenticator(formData.authenticatorKey);
    const currentAuthenticator = authenticatorPreview?.input === formData.authenticatorKey ? authenticatorPreview : null;
    const editorItem = editingId ? items.find(item => item.id === editingId) : null;
    const loginPasswordRequired = !editorItem || editorItem.decryptError || Boolean(editingOriginalLoginPassword.trim());
    const editorFavorite = editorItem
        ? Boolean(editorItem.favorite) || (editorItem.itemType === 'sshkey' && Boolean(editorItem.sshFavorite))
        : draftFavorite;
    const favoriteLabel = editorFavorite ? 'Remove from Favorites' : 'Add to Favorites';
    const editorFavoriteButton = (
        <button type="button" className="zk-editor-favorite" aria-label={favoriteLabel} title={favoriteLabel}
            aria-pressed={editorFavorite} disabled={saving || Boolean(editingId && (!editorItem || pendingFavorites.has(editingId)))}
            onClick={() => editorItem ? void handleToggleFavorite(editorItem) : setDraftFavorite(value => !value)}>
            <Star size={16} aria-hidden="true" />
            <span>Favorite</span>
        </button>
    );
    const detailItem = isUnlocked && visibleItems.find(item => item.id === detailItemId);

    return (
        <div className="zk-vault max-w-full mx-auto pb-6">
            {detailItem && <VaultItemDetails
                item={detailItem}
                onClose={() => setDetailItemId(null)}
                onEdit={activeFilter !== 'trash' ? () => { setDetailItemId(null); editItem(detailItem); } : undefined}
                onCopyPassword={detailItem.itemType === 'login' && detailItem.password && !detailItem.decryptError
                    ? () => copyToClipboard(detailItem.password, `pass_${detailItem.id}`)
                    : undefined}
            />}
            {/* Header */}
            <div className="zk-vault-heading">
                <div>
                    <p className="zk-vault-eyebrow">PERSONAL WORKSPACE</p>
                    <h1>Your vault</h1>
                    <p className="zk-vault-description">Find and organize your saved items.</p>
                </div>
                <div className="w-full md:w-auto flex flex-wrap items-center justify-start md:justify-end gap-2">
                    <WorkspaceContextBadge kind="vault" label={isUnlocked ? 'Vault unlocked' : 'Vault locked'} ready={isUnlocked}/>
                    <div className="relative" ref={newMenuRef}>
                        <button
                            onClick={() => setShowNewMenu(!showNewMenu)}
                            className="zk-vault-primary zk-heading-action" data-primary="true"
                            aria-expanded={showNewMenu}
                            aria-controls="vault-new-item-menu"
                        >
                            <Plus className="w-4 h-4" /> New item
                            <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-300 ${showNewMenu ? 'rotate-180' : ''}`} />
                        </button>
                        {showNewMenu && (
                            <div id="vault-new-item-menu" className="zk-vault-menu absolute right-0 mt-2 w-52 z-50 py-2">
                                {newMenuItems.map((menuItem) => (
                                    <React.Fragment key={menuItem.label}>
                                        {menuItem.separator && <div className="h-px bg-muted my-1.5 mx-3" />}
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
                                            className="w-full flex items-center gap-3.5 px-4 py-2.5 text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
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

            {activeFilter !== 'trash' && <VaultCollectionOverview items={visibleItems} folders={sortedFolders.length} available={isUnlocked && !loading && !error} onFilterChange={setActiveFilter} />}

            {error && items.length > 0 && (
                <div className="bg-rose-500/10 border border-rose-500/50 text-rose-700 p-4 rounded-xl mb-6 flex items-center gap-3 mx-2">
                    <AlertCircle className="w-5 h-5" /> {error}
                </div>
            )}

            {/* Add/Edit Form Modal */}
            {showForm && (
                <VaultEditorShell mode={formMode} editing={Boolean(editingId)} saving={saving} onClose={() => { resetForm(); setFormError(null); }}>
                        {/* Error banner inside modal */}
                        {formError && (
                            <div className="mx-6 mt-4 px-4 py-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-700 text-[13px] font-medium flex items-center gap-2">
                                <AlertCircle className="w-4 h-4 shrink-0" /> {formError}
                            </div>
                        )}

                        {formMode === 'login' ? (
                            <form id="vault-login-form" onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[70vh] overflow-y-auto scrollbar-hide">

                                {/* Item details */}
                                <div className="space-y-1">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-3 flex items-center gap-2">
                                        Item details
                                        {editorFavoriteButton}
                                    </h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label htmlFor="vault-login-form-title" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-indigo-700 uppercase tracking-wider z-10">Item name (required)</label>
                                            <input id="vault-login-form-title" required type="text" name="title" value={formData.title} onChange={handleInputChange}
                                                autoComplete="off"
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-indigo-500/50 focus:outline-none transition-all placeholder:text-gray-600"
                                                placeholder="e.g. Netflix, Google"
                                            />
                                        </div>
                                        <div className="relative">
                                            <label htmlFor="vault-login-form-folder" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Folder</label>
                                            <select id="vault-login-form-folder"
                                                name="folder"
                                                value={formData.folder}
                                                onChange={handleInputChange}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-muted-foreground text-sm focus:border-indigo-500/50 focus:outline-none transition-all appearance-none cursor-pointer"
                                            >
                                                <option value="" className="bg-card text-foreground">-- Select --</option>
                                                <option value="nofolder" className="bg-card text-foreground">No folder</option>
                                                {sortedFolders.map((folderName) => (
                                                    <option key={folderName} value={folderName} className="bg-card text-foreground">
                                                        {folderName}
                                                    </option>
                                                ))}
                                            </select>
                                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                        </div>
                                    </div>
                                </div>

                                <div className="h-px bg-muted" />

                                {/* Login credentials */}
                                <div className="space-y-1">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-3">Login credentials</h4>
                                    <div className="space-y-4">
                                        {/* Username field */}
                                        <div>
                                            <div className="relative">
                                                <label htmlFor="vault-login-form-username" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-indigo-700 uppercase tracking-wider z-10">Username</label>
                                                <input id="vault-login-form-username" type="text" name="username" value={formData.username} onChange={handleInputChange}
                                                    autoComplete="off"
                                                    className="w-full bg-transparent border border-border rounded-lg px-4 py-3 pr-12 text-foreground text-sm focus:border-indigo-500/50 focus:outline-none transition-all" />
                                                <div className="absolute zk-editor-secret-actions">
                                                    <button type="button" aria-label="Copy username" title="Copy username"
                                                        disabled={!formData.username.trim()}
                                                        onClick={() => { void copyToClipboard(formData.username, 'form_username'); }}>
                                                        {copiedMap.form_username ? <CopyCheck /> : <CopyIcon />}
                                                    </button>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Password field + generator toggle */}
                                        <div>
                                            <div className="relative">
                                                <label htmlFor="vault-login-form-password" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-indigo-700 uppercase tracking-wider z-10">Password</label>
                                                <input id="vault-login-form-password" required={loginPasswordRequired} type={showPasswordMap['preview'] ? 'text' : 'password'} name="password" value={formData.password} onChange={handleInputChange}
                                                    autoComplete="new-password"
                                                    className="w-full bg-transparent border border-border rounded-lg px-4 py-3 pr-20 text-foreground text-sm focus:border-indigo-500/50 focus:outline-none font-mono transition-all tracking-wider" />
                                                <div className="absolute zk-editor-secret-actions">
                                                    <button type="button" aria-label={showPasswordMap.preview ? 'Hide password' : 'Show password'}
                                                        onClick={() => { void togglePasswordVisibility('preview'); }}>
                                                        {showPasswordMap.preview ? <EyeOff /> : <Eye />}
                                                    </button>
                                                    <button type="button" aria-label="Password options" title="Password options" aria-expanded={showGeneratorPanel}
                                                        aria-controls="vault-password-options" onClick={() => setShowGeneratorPanel(open => !open)}>
                                                        <KeyRound />
                                                    </button>
                                                </div>
                                            </div>
                                            {formData.password.trim() && formData.password !== 'Unable to decrypt' && passwordPwnedCheck.status !== 'idle' && (
                                                <div className={`mt-2 px-3 py-2 rounded-lg border text-[12px] font-medium ${passwordPwnedCheck.status === 'pwned'
                                                    ? 'bg-rose-500/10 border-rose-400/30 text-rose-700'
                                                    : passwordPwnedCheck.status === 'safe'
                                                        ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-700'
                                                        : passwordPwnedCheck.status === 'unavailable'
                                                            ? 'bg-amber-500/10 border-amber-400/30 text-amber-700'
                                                            : 'bg-slate-500/10 border-slate-400/20 text-muted-foreground'
                                                    }`}>
                                                    {passwordPwnedCheck.status === 'checking' && 'Checking against breached-password dataset...'}
                                                    {passwordPwnedCheck.status === 'safe' && 'No breach match found for this password.'}
                                                    {passwordPwnedCheck.status === 'pwned' && `Compromised: found ${passwordPwnedCheck.count.toLocaleString()} time(s) in breach data.`}
                                                    {passwordPwnedCheck.status === 'unavailable' && 'Breach check unavailable right now. Save with caution.'}
                                                </div>
                                            )}

                                            {showGeneratorPanel && (
                                                <fieldset id="vault-password-options" className="zk-editor-password-options">
                                                    <legend>Password options</legend>
                                                    <div className="zk-editor-length-row">
                                                        <label htmlFor="vault-password-length">Length</label>
                                                        <input id="vault-password-length" type="range" min={8} max={64} value={genLength}
                                                            style={{ '--zk-length-progress': `${((genLength - 8) / 56) * 100}%` }}
                                                            onChange={event => setGenLength(Number(event.target.value))} />
                                                        <output htmlFor="vault-password-length">{genLength}</output>
                                                        <button type="button" className="zk-editor-generate" onClick={generateStrongPassword}
                                                            disabled={!Object.values(genInclude).some(Boolean)}>
                                                            <RotateCcw size={14} /> Generate
                                                        </button>
                                                    </div>
                                                    <div className="zk-editor-character-options">
                                                        {[
                                                            ['upper', 'A–Z', 'Uppercase'],
                                                            ['lower', 'a–z', 'Lowercase'],
                                                            ['numbers', '0–9', 'Numbers'],
                                                            ['special', 'Symbols', 'Symbols'],
                                                        ].map(([key, label, name]) => (
                                                            <label key={key}>
                                                                <input type="checkbox" aria-label={name} checked={genInclude[key]}
                                                                    onChange={event => {
                                                                        const { checked } = event.target;
                                                                        setGenInclude(prev => ({ ...prev, [key]: checked }));
                                                                    }} />
                                                                {label}
                                                            </label>
                                                        ))}
                                                        <label>
                                                            <input type="checkbox" checked={genAvoidAmbiguous}
                                                                onChange={event => setGenAvoidAmbiguous(event.target.checked)} />
                                                            Avoid ambiguous characters
                                                        </label>
                                                    </div>
                                                </fieldset>
                                            )}
                                            <div className="zk-editor-otp-field">
                                                <div className="relative">
                                                    <label htmlFor="vault-login-form-authenticatorKey" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-indigo-700 uppercase tracking-wider z-10">Authenticator key</label>
                                                    <input id="vault-login-form-authenticatorKey"
                                                        type={showPasswordMap.authenticator ? 'text' : 'password'}
                                                        name="authenticatorKey"
                                                        value={formData.authenticatorKey}
                                                        onChange={handleInputChange}
                                                        aria-invalid={authenticatorInputInvalid || undefined}
                                                        aria-describedby="vault-authenticator-help"
                                                        autoCapitalize="off"
                                                        spellCheck={false}
                                                        autoComplete="off"
                                                        placeholder="Base32 secret or otpauth:// URI"
                                                        className="w-full bg-transparent border border-border rounded-lg px-4 py-3 pr-20 text-foreground text-sm focus:border-indigo-500/50 focus:outline-none transition-all placeholder:text-gray-600"
                                                    />
                                                    <div className="absolute right-3 top-1/2 -translate-y-1/2 zk-editor-secret-actions">
                                                        <button type="button" aria-label={showPasswordMap.authenticator ? 'Hide authenticator key' : 'Show authenticator key'} onClick={() => { void togglePasswordVisibility('authenticator'); }}>
                                                            {showPasswordMap.authenticator ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                                        </button>
                                                        <button type="button" aria-label="Copy authenticator key" disabled={!formData.authenticatorKey.trim()} onClick={() => { void copyToClipboard(formData.authenticatorKey, 'form_authenticator_key'); }}>
                                                            {copiedMap.form_authenticator_key ? <CopyCheck /> : <CopyIcon />}
                                                        </button>
                                                    </div>
                                                </div>
                                                <p id="vault-authenticator-help" className="zk-editor-field-help">
                                                    {authenticatorInputInvalid ? 'Enter a valid Base32 key or TOTP setup URI.' : 'Supports Base32 keys and otpauth://totp links.'}
                                                </p>
                                                {currentAuthenticator?.code && (
                                                    <div className="zk-editor-otp">
                                                        <span>One-time code</span>
                                                        <strong className="zk-editor-otp-code">{currentAuthenticator.code.slice(0, currentAuthenticator.code.length / 2) + ' ' + currentAuthenticator.code.slice(currentAuthenticator.code.length / 2)}</strong>
                                                        <span className="zk-editor-otp-time">{currentAuthenticator.secondsRemaining}s</span>
                                                        <button type="button" className="zk-editor-icon-action" aria-label="Copy one-time code"
                                                            onClick={() => { void copyToClipboard(currentAuthenticator.code, 'form_authenticator_otp'); }}>
                                                            {copiedMap.form_authenticator_otp ? <CopyCheck /> : <CopyIcon />}
                                                        </button>
                                                    </div>
                                                )}
                                                {currentAuthenticator?.error && <p role="status" className="zk-editor-field-help">One-time code unavailable on this device.</p>}
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="h-px bg-muted" />

                                <section className="zk-editor-websites" aria-labelledby="vault-websites-title">
                                    <h4 id="vault-websites-title">Autofill websites</h4>
                                    {[formData.url, ...formData.additionalUrls].map((website, index) => {
                                        const primary = index === 0;
                                        const inputId = primary ? 'vault-login-website' : `vault-login-website-${index + 1}`;
                                        return <div className="zk-editor-extra-website" key={inputId}>
                                            <label htmlFor={inputId}>{primary ? 'Primary website' : `Website ${index + 1}`}</label>
                                            <div className="zk-editor-website-row">
                                                <div className="zk-editor-website-field">
                                                    <VaultWebsiteIcon website={website} allowRemote={false} />
                                                    <input id={inputId} type="text" inputMode="url" autoComplete="off" spellCheck={false} value={website}
                                                        ref={!primary && index === formData.additionalUrls.length ? addedWebsiteRef : undefined}
                                                        placeholder="https://example.com"
                                                        aria-invalid={invalidWebsiteId === inputId || undefined}
                                                        onChange={event => {
                                                            const value = event.target.value;
                                                            if (invalidWebsiteId === inputId) clearWebsiteError();
                                                            setFormData(prev => primary ? { ...prev, url: value } : {
                                                                ...prev, additionalUrls: prev.additionalUrls.map((entry, i) => i === index - 1 ? value : entry),
                                                            });
                                                        }} />
                                                </div>
                                                {!primary && <>
                                                    <button type="button" className="zk-editor-website-primary" disabled={!getVaultWebsiteUrl(website)}
                                                        aria-label={`Make website ${index + 1} primary`}
                                                        onClick={() => {
                                                            clearWebsiteError();
                                                            setFormData(prev => ({
                                                                ...prev, url: prev.additionalUrls[index - 1],
                                                                additionalUrls: [prev.url, ...prev.additionalUrls.filter((_, i) => i !== index - 1)].filter(Boolean),
                                                            }));
                                                        }}>Make primary</button>
                                                    <button type="button" className="zk-editor-remove-website" aria-label={`Remove website ${index + 1}`}
                                                        onClick={() => {
                                                            clearWebsiteError();
                                                            setFormData(prev => ({ ...prev, additionalUrls: prev.additionalUrls.filter((_, i) => i !== index - 1) }));
                                                        }}>
                                                        <Trash2 size={16} />
                                                    </button>
                                                </>}
                                            </div>
                                        </div>;
                                    })}
                                    <button type="button" className="zk-editor-add-website" disabled={formData.additionalUrls.length + 1 >= MAX_VAULT_WEBSITES}
                                        onClick={() => {
                                            shouldFocusAddedWebsite.current = true;
                                            setFormData(prev => ({ ...prev, additionalUrls: [...prev.additionalUrls, ''] }));
                                        }}>
                                        <Plus size={15} /> Add website
                                    </button>
                                    <p className="zk-editor-field-help">Websites are kept when you save the item. The first valid website sets the icon when available.</p>
                                </section>

                                <div className="h-px bg-muted" />

                                {/* Additional options */}
                                <div className="space-y-1">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-3">Additional options</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label htmlFor="vault-login-form-notes" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Notes</label>
                                            <textarea id="vault-login-form-notes" name="notes" value={formData.notes} onChange={handleInputChange} rows={3}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-indigo-500/50 focus:outline-none transition-all resize-y" />
                                        </div>
                                        <label className="flex items-center gap-2.5 cursor-pointer group">
                                            <input type="checkbox" className="appearance-none w-4 h-4 rounded border border-border bg-transparent checked:bg-indigo-500 checked:border-indigo-500 transition-all cursor-pointer" />
                                            <span className="text-[13px] text-muted-foreground group-hover:text-muted-foreground transition-colors">Master password re-prompt</span>
                                        </label>
                                    </div>
                                </div>
                            </form>
                        ) : formMode === 'note' ? (
                            <form id="vault-note-form" onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[70vh] overflow-y-auto scrollbar-hide">


                                <div className="rounded-2xl border border-border bg-card p-4 md:p-5">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-4 flex items-center gap-2">
                                        Item details
                                        {editorFavoriteButton}
                                    </h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label htmlFor="vault-note-form-title" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-amber-700 uppercase tracking-wider z-10">Item name (required)</label>
                                            <input id="vault-note-form-title"
                                                required
                                                type="text"
                                                name="title"
                                                value={noteFormData.title}
                                                onChange={handleNoteInputChange}
                                                autoComplete="off"
                                                placeholder="e.g. Recovery notes, Secure memo"
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-amber-400/60 focus:outline-none transition-all placeholder:text-gray-600"
                                            />
                                        </div>
                                        <div className="relative">
                                            <label htmlFor="vault-note-form-folder" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Folder</label>
                                            <select id="vault-note-form-folder"
                                                name="folder"
                                                value={noteFormData.folder}
                                                onChange={handleNoteInputChange}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-muted-foreground text-sm focus:border-amber-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                            >
                                                <option value="" className="bg-card text-foreground">-- Select --</option>
                                                <option value="nofolder" className="bg-card text-foreground">No folder</option>
                                                {sortedFolders.map((folderName) => (
                                                    <option key={folderName} value={folderName} className="bg-card text-foreground">
                                                        {folderName}
                                                    </option>
                                                ))}
                                            </select>
                                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-2xl border border-border bg-card p-4 md:p-5">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-4">Additional options</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label htmlFor="vault-note-form-notes" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Notes</label>
                                            <textarea id="vault-note-form-notes"
                                                name="notes"
                                                value={noteFormData.notes}
                                                onChange={handleNoteInputChange}
                                                rows={8}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-amber-400/60 focus:outline-none transition-all resize-y"
                                            />
                                        </div>
                                        <label className="flex items-center gap-2.5 cursor-pointer group">
                                            <input
                                                type="checkbox"
                                                name="reprompt"
                                                checked={noteFormData.reprompt}
                                                onChange={handleNoteInputChange}
                                                className="appearance-none w-4 h-4 rounded border border-border bg-transparent checked:bg-amber-500 checked:border-amber-500 transition-all cursor-pointer"
                                            />
                                            <span className="text-[13px] text-muted-foreground group-hover:text-muted-foreground transition-colors">Master password re-prompt</span>
                                        </label>

                                    </div>
                                </div>
                            </form>
                        ) : formMode === 'sshkey' ? (
                            <form id="vault-ssh-form" onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[70vh] overflow-y-auto scrollbar-hide">
                                <div className="rounded-2xl border border-emerald-400/20 bg-gradient-to-r from-emerald-500/12 via-teal-500/8 to-cyan-500/12 p-4">
                                    <div className="flex items-center justify-between gap-3">
                                        <div>
                                            <p className="text-[14px] font-semibold text-foreground">Secure SSH key vault</p>
                                            <p className="text-[12px] text-muted-foreground mt-1">Keys are generated automatically when you open this item.</p>
                                        </div>
                                        <div className="px-3 py-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 text-[10px] font-semibold tracking-wider uppercase text-emerald-700">
                                            Auto-generated
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-2xl border border-border bg-card p-4 md:p-5">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-4 flex items-center gap-2">
                                        Item details
                                        {editorFavoriteButton}
                                    </h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label htmlFor="vault-ssh-form-title" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-emerald-700 uppercase tracking-wider z-10">Item name (required)</label>
                                            <input id="vault-ssh-form-title"
                                                required
                                                type="text"
                                                name="title"
                                                value={sshFormData.title}
                                                onChange={handleSshInputChange}
                                                autoComplete="off"
                                                placeholder="e.g. GitHub deploy key"
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-emerald-400/60 focus:outline-none transition-all placeholder:text-gray-600"
                                            />
                                        </div>
                                        <div className="relative">
                                            <label htmlFor="vault-ssh-form-folder" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Folder</label>
                                            <select id="vault-ssh-form-folder"
                                                name="folder"
                                                value={sshFormData.folder}
                                                onChange={handleSshInputChange}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-muted-foreground text-sm focus:border-emerald-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                            >
                                                <option value="" className="bg-card text-foreground">-- Select --</option>
                                                <option value="nofolder" className="bg-card text-foreground">No folder</option>
                                                {sortedFolders.map((folderName) => (
                                                    <option key={folderName} value={folderName} className="bg-card text-foreground">
                                                        {folderName}
                                                    </option>
                                                ))}
                                            </select>
                                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                        </div>

                                    </div>
                                </div>

                                <div className="rounded-2xl border border-border bg-card p-4 md:p-5">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-4">Key material</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label htmlFor="vault-ssh-form-privateKey" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-emerald-700 uppercase tracking-wider z-10">Private key</label>
                                            <textarea id="vault-ssh-form-privateKey"
                                                name="privateKey"
                                                value={showSshPrivate ? sshFormData.privateKey : (sshFormData.privateKey ? HIDDEN_SSH_KEY : '')}
                                                readOnly
                                                rows={5}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 pr-16 text-foreground text-sm focus:border-emerald-400/60 focus:outline-none transition-all resize-y cursor-not-allowed"
                                            />
                                            <div className="absolute right-3 top-3 flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setShowSshPrivate((prev) => !prev)}
                                                    className="text-muted-foreground hover:text-emerald-700 transition-colors"
                                                >
                                                    {showSshPrivate ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => copyToClipboard(sshFormData.privateKey, 'ssh_private')}
                                                    className="text-muted-foreground hover:text-emerald-700 transition-colors"
                                                >
                                                    {copiedMap.ssh_private ? <CopyCheck className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                                </button>
                                            </div>
                                        </div>

                                        <div className="relative">
                                            <label htmlFor="vault-ssh-form-publicKey" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Public key</label>
                                            <textarea id="vault-ssh-form-publicKey"
                                                name="publicKey"
                                                value={sshFormData.publicKey}
                                                readOnly
                                                rows={3}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 pr-12 text-foreground text-sm focus:border-emerald-400/60 focus:outline-none transition-all resize-y cursor-not-allowed"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => copyToClipboard(sshFormData.publicKey, 'ssh_public')}
                                                className="absolute right-3 top-3 text-muted-foreground hover:text-emerald-700 transition-colors"
                                            >
                                                {copiedMap.ssh_public ? <CopyCheck className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                            </button>
                                        </div>

                                        <div className="relative">
                                            <label htmlFor="vault-ssh-form-fingerprint" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Fingerprint (SHA256)</label>
                                            <input id="vault-ssh-form-fingerprint"
                                                type="text"
                                                name="fingerprint"
                                                value={sshFormData.fingerprint}
                                                readOnly
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 pr-12 text-foreground text-sm focus:border-emerald-400/60 focus:outline-none transition-all cursor-not-allowed"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => copyToClipboard(sshFormData.fingerprint, 'ssh_fingerprint')}
                                                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-emerald-700 transition-colors"
                                            >
                                                {copiedMap.ssh_fingerprint ? <CopyCheck className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-border bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6 pb-20">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-4">Additional options</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label htmlFor="vault-ssh-form-notes" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Notes</label>
                                            <textarea id="vault-ssh-form-notes"
                                                name="notes"
                                                value={sshFormData.notes}
                                                onChange={handleSshInputChange}
                                                rows={3}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-emerald-400/60 focus:outline-none transition-all resize-y"
                                            />
                                        </div>
                                        {editingMeta?.createdAt && (
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] text-muted-foreground">
                                                <div className="rounded-lg border border-border px-3 py-2">
                                                    <span className="uppercase tracking-wider text-muted-foreground">Created</span>
                                                    <p className="text-foreground mt-1">{new Date(editingMeta.createdAt).toLocaleString()}</p>
                                                </div>
                                                <div className="rounded-lg border border-border px-3 py-2">
                                                    <span className="uppercase tracking-wider text-muted-foreground">Updated</span>
                                                    <p className="text-foreground mt-1">{new Date(editingMeta.updatedAt).toLocaleString()}</p>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </form>
                        ) : formMode === 'card' ? (
                            <form id="vault-card-form" onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[70vh] overflow-y-auto scrollbar-hide">


                                <div className="rounded-3xl border border-border bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-4 flex items-center gap-2">
                                        Item details
                                        {editorFavoriteButton}
                                    </h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label htmlFor="vault-card-form-title" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-pink-700 uppercase tracking-wider z-10">Item name (required)</label>
                                            <input id="vault-card-form-title"
                                                required
                                                type="text"
                                                name="title"
                                                value={cardFormData.title}
                                                onChange={handleCardInputChange}
                                                autoComplete="off"
                                                placeholder="e.g. Personal Visa, Office Card"
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-pink-400/60 focus:outline-none transition-all placeholder:text-gray-600"
                                            />
                                        </div>
                                        <div className="relative">
                                            <label htmlFor="vault-card-form-folder" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Folder</label>
                                            <select id="vault-card-form-folder"
                                                name="folder"
                                                value={cardFormData.folder}
                                                onChange={handleCardInputChange}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-muted-foreground text-sm focus:border-pink-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                            >
                                                <option value="" className="bg-background text-foreground">-- Select --</option>
                                                <option value="nofolder" className="bg-background text-foreground">No folder</option>
                                                {sortedFolders.map((folderName) => (
                                                    <option key={folderName} value={folderName} className="bg-background text-foreground">
                                                        {folderName}
                                                    </option>
                                                ))}
                                            </select>
                                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-border bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-4">Card details</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label htmlFor="vault-card-form-cardholderName" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-pink-700 uppercase tracking-wider z-10">Cardholder name</label>
                                            <input id="vault-card-form-cardholderName"
                                                type="text"
                                                name="cardholderName"
                                                value={cardFormData.cardholderName}
                                                onChange={handleCardInputChange}
                                                autoComplete="off"
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-pink-400/60 focus:outline-none transition-all"
                                            />
                                        </div>

                                        <div className="relative">
                                            <label htmlFor="vault-card-form-number" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-pink-700 uppercase tracking-wider z-10">Card number (required)</label>
                                            <input id="vault-card-form-number"
                                                required
                                                type={showCardSecretMap.number ? 'text' : 'password'}
                                                name="number"
                                                value={cardFormData.number}
                                                onChange={handleCardInputChange}
                                                inputMode="numeric"
                                                autoComplete="off"
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 pr-12 text-foreground text-sm focus:border-pink-400/60 focus:outline-none transition-all tracking-[0.18em]"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => { void toggleCardSecretVisibility('number'); }}
                                                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-pink-700 transition-colors"
                                            >
                                                {showCardSecretMap.number ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                        </div>

                                        <div className="relative">
                                            <label htmlFor="vault-card-form-brand" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Brand</label>
                                            <select id="vault-card-form-brand"
                                                name="brand"
                                                value={cardFormData.brand}
                                                onChange={handleCardInputChange}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-muted-foreground text-sm focus:border-pink-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                            >
                                                <option value="" className="bg-background text-foreground">-- Select --</option>
                                                {cardBrandOptions.map((brand) => (
                                                    <option key={brand} value={brand} className="bg-background text-foreground">{brand}</option>
                                                ))}
                                            </select>
                                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                        </div>

                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="relative">
                                                <label htmlFor="vault-card-form-expMonth" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Expiration month</label>
                                                <select id="vault-card-form-expMonth"
                                                    name="expMonth"
                                                    value={cardFormData.expMonth}
                                                    onChange={handleCardInputChange}
                                                    className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-muted-foreground text-sm focus:border-pink-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                                >
                                                    <option value="" className="bg-background text-foreground">-- Select --</option>
                                                    {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((month) => (
                                                        <option key={month} value={month} className="bg-background text-foreground">{month}</option>
                                                    ))}
                                                </select>
                                                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                            </div>

                                            <div className="relative">
                                                <label htmlFor="vault-card-form-expYear" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Expiration year</label>
                                                <select id="vault-card-form-expYear"
                                                    name="expYear"
                                                    value={cardFormData.expYear}
                                                    onChange={handleCardInputChange}
                                                    className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-muted-foreground text-sm focus:border-pink-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                                >
                                                    <option value="" className="bg-background text-foreground">-- Select --</option>
                                                    {Array.from({ length: 15 }, (_, i) => String(new Date().getFullYear() + i)).map((year) => (
                                                        <option key={year} value={year} className="bg-background text-foreground">{year}</option>
                                                    ))}
                                                </select>
                                                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                            </div>
                                        </div>

                                        <div className="relative">
                                            <label htmlFor="vault-card-form-cvv" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-pink-700 uppercase tracking-wider z-10">Security code (CVV)</label>
                                            <input id="vault-card-form-cvv"
                                                type={showCardSecretMap.cvv ? 'text' : 'password'}
                                                name="cvv"
                                                value={cardFormData.cvv}
                                                onChange={handleCardInputChange}
                                                inputMode="numeric"
                                                autoComplete="off"
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 pr-12 text-foreground text-sm focus:border-pink-400/60 focus:outline-none transition-all tracking-[0.18em]"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => { void toggleCardSecretVisibility('cvv'); }}
                                                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-pink-700 transition-colors"
                                            >
                                                {showCardSecretMap.cvv ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-border bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6 pb-20">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-4">Additional options</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label htmlFor="vault-card-form-notes" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Notes</label>
                                            <textarea id="vault-card-form-notes"
                                                name="notes"
                                                value={cardFormData.notes}
                                                onChange={handleCardInputChange}
                                                rows={4}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-pink-400/60 focus:outline-none transition-all resize-y"
                                            />
                                        </div>
                                        <label className="flex items-center gap-2.5 cursor-pointer group">
                                            <input
                                                type="checkbox"
                                                name="reprompt"
                                                checked={cardFormData.reprompt}
                                                onChange={handleCardInputChange}
                                                className="appearance-none w-4 h-4 rounded border border-border bg-transparent checked:bg-pink-500 checked:border-pink-500 transition-all cursor-pointer"
                                            />
                                            <span className="text-[13px] text-muted-foreground group-hover:text-muted-foreground transition-colors">Master password re-prompt</span>
                                        </label>

                                    </div>
                                </div>
                            </form>
                        ) : (
                            <form id="vault-identity-form" onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[70vh] overflow-y-auto scrollbar-hide">


                                <div className="rounded-3xl border border-border bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-4 flex items-center gap-2">
                                        Item details
                                        {editorFavoriteButton}
                                    </h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label htmlFor="vault-identity-form-titleItem" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-violet-700 uppercase tracking-wider z-10">Item name (required)</label>
                                            <input id="vault-identity-form-titleItem"
                                                required
                                                type="text"
                                                name="titleItem"
                                                value={identityFormData.titleItem}
                                                onChange={handleIdentityInputChange}
                                                autoComplete="off"
                                                placeholder="e.g. Personal Identity, Work Profile"
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all placeholder:text-gray-600"
                                            />
                                        </div>
                                        <div className="relative">
                                            <label htmlFor="vault-identity-form-folder" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Folder</label>
                                            <select id="vault-identity-form-folder"
                                                name="folder"
                                                value={identityFormData.folder}
                                                onChange={handleIdentityInputChange}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-muted-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                            >
                                                <option value="" className="bg-background text-foreground">-- Select --</option>
                                                <option value="nofolder" className="bg-background text-foreground">No folder</option>
                                                {sortedFolders.map((folderName) => (
                                                    <option key={folderName} value={folderName} className="bg-background text-foreground">
                                                        {folderName}
                                                    </option>
                                                ))}
                                            </select>
                                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-border bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-4">Personal details</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label htmlFor="vault-identity-form-title" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Title</label>
                                            <select id="vault-identity-form-title"
                                                name="title"
                                                value={identityFormData.title}
                                                onChange={handleIdentityInputChange}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-muted-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all appearance-none cursor-pointer"
                                            >
                                                <option value="" className="bg-background text-foreground">-- Select --</option>
                                                {identityTitleOptions.map((opt) => (
                                                    <option key={opt} value={opt} className="bg-background text-foreground">{opt}</option>
                                                ))}
                                            </select>
                                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600 pointer-events-none" />
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="relative">
                                                <label htmlFor="vault-identity-form-firstName" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-violet-700 uppercase tracking-wider z-10">First name</label>
                                                <input id="vault-identity-form-firstName" type="text" name="firstName" value={identityFormData.firstName} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                            <div className="relative">
                                                <label htmlFor="vault-identity-form-middleName" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Middle name</label>
                                                <input id="vault-identity-form-middleName" type="text" name="middleName" value={identityFormData.middleName} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="relative">
                                                <label htmlFor="vault-identity-form-lastName" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-violet-700 uppercase tracking-wider z-10">Last name</label>
                                                <input id="vault-identity-form-lastName" type="text" name="lastName" value={identityFormData.lastName} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                            <div className="relative">
                                                <label htmlFor="vault-identity-form-username" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Username</label>
                                                <input id="vault-identity-form-username" type="text" name="username" value={identityFormData.username} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                        </div>
                                        <div className="relative">
                                            <label htmlFor="vault-identity-form-company" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Company</label>
                                            <input id="vault-identity-form-company" type="text" name="company" value={identityFormData.company} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-border bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-4">Identification</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label htmlFor="vault-identity-form-ssn" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-violet-700 uppercase tracking-wider z-10">Social security number</label>
                                            <input id="vault-identity-form-ssn"
                                                type={showIdentitySecretMap.ssn ? 'text' : 'password'}
                                                name="ssn"
                                                value={identityFormData.ssn}
                                                onChange={handleIdentityInputChange}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 pr-12 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all"
                                            />
                                            <button type="button" onClick={() => { void toggleIdentitySecretVisibility('ssn'); }} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-violet-700 transition-colors">
                                                {showIdentitySecretMap.ssn ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                        </div>
                                        <div className="relative">
                                            <label htmlFor="vault-identity-form-passportNumber" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Passport number</label>
                                            <input id="vault-identity-form-passportNumber"
                                                type={showIdentitySecretMap.passportNumber ? 'text' : 'password'}
                                                name="passportNumber"
                                                value={identityFormData.passportNumber}
                                                onChange={handleIdentityInputChange}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 pr-12 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all"
                                            />
                                            <button type="button" onClick={() => { void toggleIdentitySecretVisibility('passportNumber'); }} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-violet-700 transition-colors">
                                                {showIdentitySecretMap.passportNumber ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                        </div>
                                        <div className="relative">
                                            <label htmlFor="vault-identity-form-licenseNumber" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">License number</label>
                                            <input id="vault-identity-form-licenseNumber" type="text" name="licenseNumber" value={identityFormData.licenseNumber} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-border bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-4">Contact info</h4>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div className="relative">
                                            <label htmlFor="vault-identity-form-email" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-violet-700 uppercase tracking-wider z-10">Email</label>
                                            <input id="vault-identity-form-email" type="email" name="email" value={identityFormData.email} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                        </div>
                                        <div className="relative">
                                            <label htmlFor="vault-identity-form-phone" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Phone</label>
                                            <input id="vault-identity-form-phone" type="text" name="phone" value={identityFormData.phone} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-border bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-4">Address</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label htmlFor="vault-identity-form-address1" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-violet-700 uppercase tracking-wider z-10">Address 1</label>
                                            <input id="vault-identity-form-address1" type="text" name="address1" value={identityFormData.address1} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                        </div>
                                        <div className="relative">
                                            <label htmlFor="vault-identity-form-address2" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Address 2</label>
                                            <input id="vault-identity-form-address2" type="text" name="address2" value={identityFormData.address2} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                        </div>
                                        <div className="relative">
                                            <label htmlFor="vault-identity-form-address3" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Address 3</label>
                                            <input id="vault-identity-form-address3" type="text" name="address3" value={identityFormData.address3} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="relative">
                                                <label htmlFor="vault-identity-form-city" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">City / Town</label>
                                                <input id="vault-identity-form-city" type="text" name="city" value={identityFormData.city} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                            <div className="relative">
                                                <label htmlFor="vault-identity-form-state" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">State / Province</label>
                                                <input id="vault-identity-form-state" type="text" name="state" value={identityFormData.state} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="relative">
                                                <label htmlFor="vault-identity-form-postalCode" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">ZIP / Postal code</label>
                                                <input id="vault-identity-form-postalCode" type="text" name="postalCode" value={identityFormData.postalCode} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                            <div className="relative">
                                                <label htmlFor="vault-identity-form-country" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Country</label>
                                                <input id="vault-identity-form-country" type="text" name="country" value={identityFormData.country} onChange={handleIdentityInputChange} className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all" />
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="rounded-3xl border border-border bg-background/40 backdrop-blur-3xl shadow-glass p-5 md:p-6 pb-20">
                                    <h4 className="text-[13px] font-semibold text-muted-foreground mb-4">Additional options</h4>
                                    <div className="space-y-4">
                                        <div className="relative">
                                            <label htmlFor="vault-identity-form-notes" className="absolute -top-2 left-3 bg-card px-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider z-10">Notes</label>
                                            <textarea id="vault-identity-form-notes"
                                                name="notes"
                                                value={identityFormData.notes}
                                                onChange={handleIdentityInputChange}
                                                rows={4}
                                                className="w-full bg-transparent border border-border rounded-lg px-4 py-3 text-foreground text-sm focus:border-violet-400/60 focus:outline-none transition-all resize-y"
                                            />
                                        </div>
                                        <label className="flex items-center gap-2.5 cursor-pointer group">
                                            <input
                                                type="checkbox"
                                                name="reprompt"
                                                checked={identityFormData.reprompt}
                                                onChange={handleIdentityInputChange}
                                                className="appearance-none w-4 h-4 rounded border border-border bg-transparent checked:bg-violet-500 checked:border-violet-500 transition-all cursor-pointer"
                                            />
                                            <span className="text-[13px] text-muted-foreground group-hover:text-muted-foreground transition-colors">Master password re-prompt</span>
                                        </label>

                                    </div>
                                </div>
                            </form>
                        )}

                        {/* Footer actions - outside the scrollable form */}
                        <div className="zk-editor-footer">
                            <button
                                type="submit"
                                form={formMode === 'card' ? 'vault-card-form' : formMode === 'identity' ? 'vault-identity-form' : formMode === 'note' ? 'vault-note-form' : formMode === 'sshkey' ? 'vault-ssh-form' : 'vault-login-form'}
                                disabled={saving}
                                className={`px-5 py-2.5 disabled:opacity-50 text-foreground rounded-lg font-semibold transition-all text-[13px] ${formMode === 'card' ? 'bg-pink-600 hover:bg-pink-500' : formMode === 'identity' ? 'bg-violet-600 hover:bg-violet-500' : formMode === 'note' ? 'bg-amber-600 hover:bg-amber-500' : formMode === 'sshkey' ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-indigo-600 hover:bg-indigo-500'}`}
                            >
                                {saving ? 'Encrypting & saving…' : editingId ? 'Save changes' : 'Save item'}
                            </button>
                            <button type="button" onClick={() => { resetForm(); setFormError(null); }} className="px-5 py-2.5 rounded-lg font-semibold text-muted-foreground hover:text-foreground hover:bg-muted transition-all text-[13px]">
                                Cancel
                            </button>
                        </div>
                </VaultEditorShell>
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
                onVerifyCode={credentials => { void handleVerifyStepUpCode(credentials); }}
                onVerifyPasskey={() => { void handleVerifyStepUpPasskey(); }}
                formatDateTime={formatStepUpDateTime}
            />

            {/* Main Layout: Sidebar + Content */}
            <div className="zk-personal-vault-browser">
                {/* â”€â”€â”€ Left Filter Sidebar â”€â”€â”€ */}
                <aside className="zk-personal-vault-filters" aria-labelledby="vault-filters-title">
                    <h2 id="vault-filters-title" className="zk-vault-filter-heading">Browse vault</h2>
                    <div className="zk-vault-filter-home">
                        {renderVaultFilter({ id: 'all', label: 'My vault', icon: Layers3, tone: 'blue' })}
                    </div>
                    {sidebarSections.map(section => {
                        const expanded = sectionOpen[section.id];
                        const groupId = 'vault-filters-' + section.id;
                        return (
                            <div key={section.id} className="zk-vault-filter-group">
                                <button type="button" className="zk-vault-filter-toggle" onClick={() => toggleSection(section.id)}
                                    aria-expanded={expanded} aria-controls={groupId}>
                                    <span>{section.title}</span>
                                    <ChevronDown size={14} aria-hidden="true" />
                                </button>
                                <div id={groupId} className="zk-vault-filter-options" hidden={!expanded}>
                                    {section.items.map(renderVaultFilter)}
                                </div>
                            </div>
                        );
                    })}
                    <div className="zk-vault-filter-trash">
                        {renderVaultFilter({ id: 'trash', label: 'Trash', icon: Trash2, tone: 'neutral' })}
                    </div>
                </aside>

                <div className="zk-vault-results">
                    {/* Mobile Search */}
                    <div className="zk-vault-toolbar">
                        <label className="zk-personal-vault-search">
                            <Search size={18} aria-hidden="true" />
                            <input
                                type="text"
                                placeholder="Search vault..."
                                aria-label="Search vault items"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="zk-personal-vault-search-input"
                            />
                        </label>
                        <label className="zk-vault-mobile-filter">
                            <span>Browse</span>
                            <select aria-label="Filter vault items" value={activeFilter} onChange={event => setActiveFilter(event.target.value)}>
                                <option value="all">My vault</option>
                                {sidebarSections.map(section => (
                                    <optgroup key={section.id} label={section.title}>
                                        {section.items.map(filter => <option key={filter.id} value={filter.id}>{filter.label}</option>)}
                                    </optgroup>
                                ))}
                                <optgroup label="Password health">
                                    <option value="weak">Weak passwords</option>
                                    <option value="reused">Reused passwords</option>
                                    <option value="pwned">Breach matches</option>
                                </optgroup>
                                <option value="trash">Trash</option>
                            </select>
                        </label>
                        <div className="zk-vault-result-count" aria-live="polite">{loading ? 'Loading…' : error && items.length === 0 ? 'Items unavailable' : `${filteredItems.length} items`}{selectedIds.length > 0 && <button type="button" onClick={() => setSelectedIds([])}>{selectedIds.length} selected · Clear</button>}</div>
                    </div>
                    {isUnlocked && (
                        <label className="zk-vault-icon-preference">
                            <input type="checkbox" checked={remoteWebsiteIcons} aria-describedby="vault-icon-privacy"
                                onChange={event => writeSecurityPreferences({ remoteWebsiteIcons: event.target.checked })} />
                            <span>Load external website icons</span>
                            <small id="vault-icon-privacy">Shares saved website domains with Bitwarden.</small>
                        </label>
                    )}
                    {activeFilter === 'trash' && <VaultTrashSummary count={items.length} available={isUnlocked && !loading && !error} />}
                    {selectedIds.length > 0 && isUnlocked && !loading && !error && <div className="zk-vault-selected-bar" role="group" aria-label="Selected item actions">
                        <strong>{selectedIds.length} selected</strong>
                        <button type="button" onClick={() => setSelectedIds([])}>Clear selection</button>
                        {activeFilter !== 'trash' && <button type="button" onClick={openAddFolderModal}><Folder size={15}/>Add to folder</button>}
                        {activeFilter === 'trash' && <button type="button" onClick={() => openConfirmDialog({title:`Restore ${selectedIds.length} selected items?`,description:'These items will be moved back to your vault.',confirmLabel:'Restore',variant:'primary',onConfirm:handleBulkRestore})}><RotateCcw size={15}/>Restore</button>}
                        <button type="button" data-danger onClick={() => openConfirmDialog(activeFilter === 'trash'
                            ? {title:`Permanently delete ${selectedIds.length} selected items?`,description:'This will permanently delete the selected items. This action cannot be undone.',confirmLabel:'Delete permanently',variant:'danger',onConfirm:handleBulkPermanentDelete}
                            : {title:`Move ${selectedIds.length} selected items to Trash?`,description:'Items will be moved to Trash and automatically deleted after 30 days.',confirmLabel:'Move to Trash',variant:'danger',onConfirm:handleBulkDelete})}><Trash2 size={15}/>{activeFilter === 'trash'?'Delete permanently':'Move to Trash'}</button>
                    </div>}

                    {error && items.length === 0 ? (
                        <WorkspaceLoadError title="Couldn’t load your vault" error={loadFailure} retrying={loading}
                            onRetry={() => fetchItems({ trash: activeFilter === 'trash' })} />
                    ) : loading && items.length === 0 ? (
                        <LoadingState title="Loading your vault" description="Getting your saved items ready on this device." />
                    ) : !loading && filteredItems.length === 0 ? (
                        <VaultEmptyState filter={activeFilter} query={search} unlocked={isUnlocked} error={Boolean(error)}
                            onAdd={openNewItemForFilter} onClearSearch={() => setSearch('')}
                            onBrowse={() => { setSearch(''); setActiveFilter('all'); }} />
                    ) : (
                        <div className="zk-vault-list" role="table" aria-label="Vault items">
                            <div className="zk-vault-list-head" role="row">
                                <div className="zk-vault-select-cell" role="columnheader">
                                    <input
                                        type="checkbox"
                                        className="zk-vault-select"
                                        aria-label="Select all visible items"
                                        checked={filteredItems.length > 0 && selectedIds.length === filteredItems.length}
                                        onChange={toggleSelectAll}
                                    />
                                </div>
                                <div className="zk-vault-item-cell" role="columnheader">Item</div>
                                <div className="zk-vault-type-cell" role="columnheader">Type</div>
                                <div className="zk-vault-security-cell" role="columnheader">Password health</div>
                                <div className="zk-vault-action-cell" role="columnheader">
                                    <button
                                        ref={headerMenuBtnRef}
                                        aria-label="Selected item actions"
                                        aria-expanded={headerMenuOpen}
                                        onClick={toggleHeaderMenu}
                                        className="p-2 rounded-lg text-muted-foreground hover:text-muted-foreground hover:bg-muted transition-all"
                                    >
                                        <MoreVertical className="w-5 h-5" />
                                    </button>
                                </div>
                            </div>

                            {/* Header Menu Portal */}
                            {headerMenuOpen && createPortal(
                                <div
                                    ref={headerMenuRef}
                                    className="zk-vault-row-menu fixed w-[200px] py-2"
                                    style={{ top: headerMenuPos.top, left: headerMenuPos.left, zIndex: 9999 }}
                                >
                                    {activeFilter !== 'trash' && (
                                        <button
                                            className="w-full flex items-center gap-3 px-4 py-2.5 text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                                            onClick={() => {
                                                setHeaderMenuOpen(false);
                                                openAddFolderModal();
                                            }}
                                        >
                                            <Folder className="w-4 h-4" /> Add to folder
                                        </button>
                                    )}
                                    <div className="h-px bg-muted my-2 mx-3" />
                                    {activeFilter === 'trash' ? (
                                        <button
                                            disabled={selectedIds.length === 0}
                                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-[13px] transition-colors ${selectedIds.length === 0
                                                ? 'text-muted-foreground cursor-not-allowed'
                                                : 'text-emerald-700 hover:bg-muted hover:text-emerald-700'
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
                                                ? 'text-muted-foreground cursor-not-allowed'
                                                : 'text-rose-700 hover:bg-muted hover:text-rose-700'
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
                                                ? 'text-muted-foreground cursor-not-allowed'
                                                : 'text-rose-700 hover:bg-muted hover:text-rose-700'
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
                            <React.Suspense fallback={<div className="flex-1 px-6 py-6 text-sm text-muted-foreground">Loading items...</div>}>
                                <div role="rowgroup">
                                    {filteredItems.map(item => (
                                        <VaultRow
                                            key={item.id}
                                            item={item}
                                            allowRemoteIcons={remoteWebsiteIcons}
                                            securityStatus={securityStatusById[item.id] || 'na'}
                                            isSelected={selectedIds.includes(item.id)}
                                            onToggleSelection={() => toggleSelectItem(item.id)}
                                            onCopyUsername={() => copyToClipboard(item.username, `user_${item.id}`)}
                                            onCopyPassword={() => copyToClipboard(item.password, `pass_${item.id}`)}
                                            onCopyValue={(value, id) => copyToClipboard(value, id)}
                                            onEdit={() => editItem(item)}
                                            onView={() => setDetailItemId(item.id)}
                                            onDelete={() => handleDelete(item.id)}
                                            onToggleFavorite={() => handleToggleFavorite(item)}
                                            favoritePending={pendingFavorites.has(item.id)}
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

                        </div>
                    )
                    }
                </div>
            </div>
        </div>
    );
};

export default Vault;

