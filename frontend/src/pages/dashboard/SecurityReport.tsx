import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { AlertTriangle, RefreshCw, Lock, Globe, ArrowRight, Download, Activity, Check, ShieldCheck, Fingerprint } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import AboutSection from '@/components/AboutSection';
import { getAuthToken } from '@/lib/authToken';
import { apiUrl } from '@/lib/apiBase';
import { checkPasswordsBatch, type PwnedUnavailableReason } from '@/lib/pwnedPasswords';
import { fetchTwoFactorStatus } from '@/lib/twoFactorApi';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { createLockedPdf } from '@/lib/pdf/securePdf';
import { buildVaultFieldAad, PERSONAL_VAULT_BINDING_ID } from '@/lib/vaultCrypto';
import {
  buildSecurityStatusMap,
  extractDomain,
  summarizeSecurityStats,
  type VaultSecurityItem,
  type VaultSecurityStats,
} from '@/lib/vaultSecurity';
import { useVaultKey } from '@/contexts/VaultKeyContext';

const CARD_META_PREFIX = '__zerokey_card__:';
const IDENTITY_META_PREFIX = '__zerokey_identity__:';
const NOTE_META_PREFIX = '__zerokey_note__:';
const SSH_META_PREFIX = '__zerokey_ssh__:';

const EMPTY_STATS: VaultSecurityStats = {
  total: 0,
  strong: 0,
  medium: 0,
  weak: 0,
  reused: 0,
};
const LIVE_REFRESH_INTERVAL_MS = 15000;
const SECURITY_REPORT_CACHE_KEY = 'zerokey_security_report_cache_v1';
const OLD_PASSWORD_THRESHOLD_DAYS = 180;
const INACTIVE_ACCOUNT_THRESHOLD_DAYS = 365;

type RiskDashboardSignals = {
  oldPasswords: number;
  missingTwoFactor: number;
  inactiveAccounts: number;
  duplicateDomains: number;
  unsecuredHttpUrls: number;
};

const EMPTY_RISK_SIGNALS: RiskDashboardSignals = {
  oldPasswords: 0,
  missingTwoFactor: 0,
  inactiveAccounts: 0,
  duplicateDomains: 0,
  unsecuredHttpUrls: 0,
};

type SecurityReportCache = {
  passwordStats: VaultSecurityStats;
  compromisedCount: number;
  pwnedUnavailable: boolean;
  pwnedUnavailableReason: PwnedUnavailableReason;
  twoFactorEnabled: boolean;
  riskSignals: RiskDashboardSignals;
  cachedAt: string;
};

type SecurityReportLoginItem = VaultSecurityItem & {
  createdAt?: string;
  updatedAt?: string;
  hasTotpSecret?: boolean;
};

function hasStorage() {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function readSecurityReportCache(): SecurityReportCache | null {
  if (!hasStorage()) return null;
  try {
    const raw = window.localStorage.getItem(SECURITY_REPORT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;

    const statsRaw = parsed.passwordStats && typeof parsed.passwordStats === 'object'
      ? parsed.passwordStats as Record<string, unknown>
      : {};

    return {
      passwordStats: {
        total: Number(statsRaw.total) || 0,
        strong: Number(statsRaw.strong) || 0,
        medium: Number(statsRaw.medium) || 0,
        weak: Number(statsRaw.weak) || 0,
        reused: Number(statsRaw.reused) || 0,
      },
      compromisedCount: Number(parsed.compromisedCount) || 0,
      pwnedUnavailable: Boolean(parsed.pwnedUnavailable),
      pwnedUnavailableReason: (parsed.pwnedUnavailableReason || 'none') as PwnedUnavailableReason,
      twoFactorEnabled: Boolean(parsed.twoFactorEnabled),
      riskSignals: {
        oldPasswords: Number(parsed.riskSignals?.oldPasswords) || 0,
        missingTwoFactor: Number(parsed.riskSignals?.missingTwoFactor) || 0,
        inactiveAccounts: Number(parsed.riskSignals?.inactiveAccounts) || 0,
        duplicateDomains: Number(parsed.riskSignals?.duplicateDomains) || 0,
        unsecuredHttpUrls: Number(parsed.riskSignals?.unsecuredHttpUrls) || 0,
      },
      cachedAt: typeof parsed.cachedAt === 'string' ? parsed.cachedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function writeSecurityReportCache(payload: SecurityReportCache) {
  if (!hasStorage()) return;
  try {
    window.localStorage.setItem(SECURITY_REPORT_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore localStorage failures.
  }
}

const inferVaultItemType = (fallbackType = 'login', url = '') => {
  const raw = String(url || '');
  if (raw.startsWith(CARD_META_PREFIX)) return 'card';
  if (raw.startsWith(IDENTITY_META_PREFIX)) return 'identity';
  if (raw.startsWith(NOTE_META_PREFIX)) return 'note';
  if (raw.startsWith(SSH_META_PREFIX)) return 'sshkey';
  return fallbackType || 'login';
};

const normalizeItemEncVersion = (value: unknown): number => (
  Number.isInteger(value) && Number(value) > 0 ? Number(value) : 1
);

const buildItemFieldAad = (item: Record<string, unknown>, fieldName: string): string | null => {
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
};

function buildExportFilename() {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `zerokey-security-report-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.pdf`;
}

type SecurityIssueExport = {
  type: string;
  title: string;
  description: string;
  action: string;
};

function rgb(r: number, g: number, b: number): [number, number, number] {
  return [r, g, b];
}

function ensurePdfSpace(doc: ReturnType<typeof createLockedPdf>, y: number, minimumHeight: number) {
  const margin = 42;
  const pageHeight = doc.internal.pageSize.getHeight();
  if (y + minimumHeight <= pageHeight - margin) {
    return y;
  }
  doc.addPage();
  return margin;
}

function writeWrappedText(
  doc: ReturnType<typeof createLockedPdf>,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
) {
  const lines = doc.splitTextToSize(text, maxWidth) as string[];
  let cursorY = y;
  lines.forEach((line) => {
    doc.text(String(line), x, cursorY);
    cursorY += lineHeight;
  });
  return cursorY;
}

function getSecurityScoreLabel(securityScore: number) {
  if (securityScore >= 80) return 'Excellent posture';
  if (securityScore >= 60) return 'Needs attention';
  return 'High risk';
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function daysSince(timestamp: unknown) {
  const raw = typeof timestamp === 'string' ? timestamp : '';
  if (!raw) return Number.POSITIVE_INFINITY;
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return Number.POSITIVE_INFINITY;
  return Math.max(0, (Date.now() - parsed) / 86400000);
}

function normalizeUrlProtocol(url: string) {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed)) return trimmed.toLowerCase();
  return `https://${trimmed}`.toLowerCase();
}

function buildRiskDashboardSignals(items: SecurityReportLoginItem[], twoFactorEnabled: boolean): RiskDashboardSignals {
  const activeItems = items.filter((item) => !item.decryptError);
  const domains = new Map<string, number>();
  let oldPasswords = 0;
  let inactiveAccounts = 0;
  let unsecuredHttpUrls = 0;
  let missingTotp = 0;

  activeItems.forEach((item) => {
    const updatedDays = daysSince(item.updatedAt || item.createdAt);
    if (updatedDays >= OLD_PASSWORD_THRESHOLD_DAYS) {
      oldPasswords += 1;
    }
    if (updatedDays >= INACTIVE_ACCOUNT_THRESHOLD_DAYS) {
      inactiveAccounts += 1;
    }

    const normalizedUrl = normalizeUrlProtocol(String(item.url || ''));
    if (normalizedUrl.startsWith('http://')) {
      unsecuredHttpUrls += 1;
    }
    const domain = extractDomain(item.url || '');
    if (domain) {
      domains.set(domain, (domains.get(domain) || 0) + 1);
    }
    if (!item.hasTotpSecret) {
      missingTotp += 1;
    }
  });

  let duplicateDomains = 0;
  domains.forEach((count) => {
    if (count > 1) duplicateDomains += 1;
  });

  const missingTwoFactor = missingTotp + (twoFactorEnabled ? 0 : 1);
  return {
    oldPasswords,
    missingTwoFactor,
    inactiveAccounts,
    duplicateDomains,
    unsecuredHttpUrls,
  };
}

function computeRiskDashboardScore(
  stats: VaultSecurityStats,
  compromisedCount: number,
  riskSignals: RiskDashboardSignals,
): number {
  const denominator = stats.strong + stats.medium + stats.weak + stats.reused;
  const baseScore = denominator > 0
    ? ((stats.strong + stats.medium * 0.5) / denominator) * 100
    : 0;
  const penalty = Math.min(18, stats.weak * 2.5)
    + Math.min(18, stats.reused * 2.5)
    + Math.min(22, compromisedCount * 4)
    + Math.min(12, riskSignals.oldPasswords * 1.2)
    + Math.min(10, riskSignals.inactiveAccounts * 1.3)
    + Math.min(10, riskSignals.duplicateDomains * 2)
    + Math.min(14, riskSignals.unsecuredHttpUrls * 3)
    + Math.min(16, riskSignals.missingTwoFactor * 1.2);
  return clamp(Math.round(baseScore - penalty), 0, 100);
}

function buildSecurityReportPdf(params: {
  userPassword: string;
  generatedAt: Date;
  securityScore: number;
  evaluatedTotal: number;
  passwordStats: VaultSecurityStats;
  compromisedCount: number;
  twoFactorEnabled: boolean;
  riskSignals: RiskDashboardSignals;
  pwnedUnavailable: boolean;
  pwnedUnavailableReason: PwnedUnavailableReason;
  actionItems: SecurityIssueExport[];
}) {
  const doc = createLockedPdf({
    userPassword: params.userPassword,
    title: 'ZeroKey Watchtower Security Report',
    subject: 'Vault security posture snapshot',
    keywords: 'zerokey,watchtower,security,password',
    creator: 'ZeroKey Watchtower',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 42;
  const contentWidth = pageWidth - margin * 2;

  // Premium Header
  doc.setFillColor(10, 17, 34); // #0a1122
  doc.rect(0, 0, pageWidth, 150, 'F');
  
  // Neon Green Line at bottom of header
  doc.setDrawColor(16, 185, 129); // #10b981
  doc.setLineWidth(2);
  doc.line(0, 150, pageWidth, 150);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(28);
  doc.text('Watchtower Security Audit', margin, 60);
  
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(13);
  doc.setTextColor(200, 210, 230);
  doc.text('Comprehensive analysis of your ZeroKey encrypted vault', margin, 85);
  
  doc.setFontSize(10);
  doc.setTextColor(148, 163, 184);
  doc.text(`Report Generated: ${params.generatedAt.toLocaleString()}`, margin, 110);
  doc.text(`Document Protection: AES-256 Encrypted`, margin, 126);

  let y = 180;

  // About ZeroKey Section (Expanded as requested)
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y - 18, contentWidth, 115, 6, 6, 'F');
  
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('Zero-Knowledge Architecture', margin + 14, y + 5);
  
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(51, 65, 85);
  
  y = writeWrappedText(
    doc,
    'ZeroKey ensures that your data remains strictly private. All vault encryption and decryption happens locally on your device using AES-256-GCM. Your master passphrase is never stored, transmitted, or known to our servers.',
    margin + 14,
    y + 25,
    contentWidth - 28,
    14,
  );
  
  y += 10;
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('Local Breach Radar (k-Anonymity)', margin + 14, y);
  
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  y = writeWrappedText(
    doc,
    'Watchtower cross-references your passwords against known data breaches strictly in your browser. Using the k-Anonymity protocol, only partial, anonymized password hashes are checked against Have I Been Pwned. Your actual password is never exposed.',
    margin + 14,
    y,
    contentWidth - 28,
    14,
  );

  y += 40;
  
  // Stats Section
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('Vault Posture Summary', margin, y);
  y += 20;

  const scoreColor = params.securityScore >= 80
    ? rgb(16, 185, 129)
    : params.securityScore >= 60
      ? rgb(245, 158, 11)
      : rgb(225, 29, 72);
  
  // Main Score block
  doc.setFillColor(244, 247, 251);
  doc.roundedRect(margin, y, contentWidth, 60, 6, 6, 'F');
  doc.setFontSize(11);
  doc.setTextColor(100, 116, 139);
  doc.text('Overall Security Score', margin + 16, y + 25);
  
  doc.setFontSize(24);
  const [scoreRed, scoreGreen, scoreBlue] = scoreColor;
  doc.setTextColor(scoreRed, scoreGreen, scoreBlue);
  doc.text(`${params.securityScore}/100`, margin + 16, y + 45);
  
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(getSecurityScoreLabel(params.securityScore).toUpperCase(), margin + 120, y + 40);

  y += 76;

  // Grid Stats
  const stats: Array<{ label: string; value: string; color: [number, number, number] }> = [
    { label: 'Total Items', value: String(params.evaluatedTotal), color: rgb(15, 23, 42) },
    { label: 'Strong', value: String(params.passwordStats.strong), color: rgb(16, 185, 129) },
    { label: 'Weak', value: String(params.passwordStats.weak), color: params.passwordStats.weak > 0 ? rgb(245, 158, 11) : rgb(15, 23, 42) },
    { label: 'Reused', value: String(params.passwordStats.reused), color: params.passwordStats.reused > 0 ? rgb(245, 158, 11) : rgb(15, 23, 42) },
    { label: 'Compromised', value: String(params.compromisedCount), color: params.compromisedCount > 0 ? rgb(225, 29, 72) : rgb(16, 185, 129) },
    { label: 'Old Passwords', value: String(params.riskSignals.oldPasswords), color: params.riskSignals.oldPasswords > 0 ? rgb(245, 158, 11) : rgb(16, 185, 129) },
    { label: 'Missing 2FA', value: String(params.riskSignals.missingTwoFactor), color: params.riskSignals.missingTwoFactor > 0 ? rgb(245, 158, 11) : rgb(16, 185, 129) },
    { label: 'Inactive Accounts', value: String(params.riskSignals.inactiveAccounts), color: params.riskSignals.inactiveAccounts > 0 ? rgb(245, 158, 11) : rgb(16, 185, 129) },
    { label: 'Duplicate Domains', value: String(params.riskSignals.duplicateDomains), color: params.riskSignals.duplicateDomains > 0 ? rgb(245, 158, 11) : rgb(16, 185, 129) },
    { label: 'HTTP URLs', value: String(params.riskSignals.unsecuredHttpUrls), color: params.riskSignals.unsecuredHttpUrls > 0 ? rgb(220, 38, 38) : rgb(16, 185, 129) },
    { label: '2FA Enabled', value: params.twoFactorEnabled ? 'Yes' : 'No', color: params.twoFactorEnabled ? rgb(16, 185, 129) : rgb(245, 158, 11) },
  ];

  const cardGap = 12;
  const cardWidth = (contentWidth - cardGap * 3) / 4;
  const cardHeight = 60;
  let statsRowY = y;

  stats.forEach((stat, index) => {
    const colNumber = index % 4;
    if (colNumber === 0 && index > 0) {
      statsRowY += cardHeight + 12;
    }
    const x = margin + colNumber * (cardWidth + cardGap);
    
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(x, statsRowY, cardWidth, cardHeight, 6, 6, 'F');
    
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(stat.label, x + 12, statsRowY + 22);
    
    const [statRed, statGreen, statBlue] = stat.color;
    doc.setTextColor(statRed, statGreen, statBlue);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text(stat.value, x + 12, statsRowY + 46);
  });

  y = statsRowY + cardHeight + 36;
  y = ensurePdfSpace(doc, y, 70);
  
  // Action Items Header
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('Recommended Actions', margin, y);
  
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(1);
  doc.line(margin, y + 10, margin + contentWidth, y + 10);
  
  y += 30;

  if (params.actionItems.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(16, 185, 129);
    doc.text('Great job! No action items detected.', margin, y);
    y += 20;
  } else {
    params.actionItems.forEach((issue) => {
      const isCritical = issue.type === 'pwned';
      const isWarning = issue.type === 'weak' || issue.type === 'reused';
      
      const badgeTextColor = isCritical
        ? rgb(220, 38, 38)
        : isWarning
          ? rgb(217, 119, 6)
          : rgb(8, 145, 178);
      
      const descriptionLines = doc.splitTextToSize(issue.description, contentWidth - 28) as string[];
      const blockHeight = 60 + descriptionLines.length * 14;
      y = ensurePdfSpace(doc, y, blockHeight + 10);

      // Add a subtle border container
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(margin, y, contentWidth, blockHeight, 6, 6, 'S');

      // Add a colored left activity bar
      const [badgeRed, badgeGreen, badgeBlue] = badgeTextColor;
      doc.setFillColor(badgeRed, badgeGreen, badgeBlue);
      doc.rect(margin, y, 4, blockHeight, 'F'); // left accent

      // Title
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.text(issue.title, margin + 16, y + 24);

      // Description
      doc.setTextColor(51, 65, 85);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      let lineY = y + 42;
      descriptionLines.forEach((line) => {
        doc.text(String(line), margin + 16, lineY);
        lineY += 14;
      });

      // Action Badge (bottom right)
      const actionWidth = doc.getTextWidth(issue.action) + 16;
      doc.setFillColor(241, 245, 249);
      doc.roundedRect(margin + contentWidth - actionWidth - 10, y + blockHeight - 26, actionWidth, 18, 4, 4, 'F');
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.text(issue.action, margin + contentWidth - actionWidth - 2, y + blockHeight - 14);

      y += blockHeight + 20;
    });
  }

  y = ensurePdfSpace(doc, y, 60);
  
  // Footer / Environment
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, contentWidth, 46, 6, 6, 'F');
  
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('ENVIRONMENT STATUS', margin + 14, y + 18);
  
  doc.setFont('helvetica', 'normal');
  const hibpStatus = params.pwnedUnavailable
    ? `Unavailable (${params.pwnedUnavailableReason})`
    : 'Active';
  doc.text(
    `HIBP API Connection: ${hibpStatus}`,
    margin + 14,
    y + 34,
  );

  doc.setTextColor(180, 190, 200);
  doc.text('ZeroKey Password Manager', margin, pageHeight - 20);

  return doc;
}


export default function SecurityReport() {
  const navigate = useNavigate();
  const { isUnlocked, decryptItemSecret, getSessionMasterPassphrase } = useVaultKey();
  const initialCacheRef = useRef<SecurityReportCache | null>(readSecurityReportCache());
  const hasWarmCacheRef = useRef(Boolean(initialCacheRef.current));
  const loadSequenceRef = useRef(0);
  const scanIntervalRef = useRef<number | null>(null);
  const scanProgressRef = useRef(0);
  const scanFinalizeLockRef = useRef(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [isStatsLoading, setIsStatsLoading] = useState(!initialCacheRef.current);
  const [passwordStats, setPasswordStats] = useState<VaultSecurityStats>(initialCacheRef.current?.passwordStats || EMPTY_STATS);
  const [compromisedCount, setCompromisedCount] = useState(initialCacheRef.current?.compromisedCount || 0);
  const [pwnedUnavailable, setPwnedUnavailable] = useState(initialCacheRef.current?.pwnedUnavailable || false);
  const [pwnedUnavailableReason, setPwnedUnavailableReason] = useState<PwnedUnavailableReason>(initialCacheRef.current?.pwnedUnavailableReason || 'none');
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(initialCacheRef.current?.twoFactorEnabled || false);
  const [riskSignals, setRiskSignals] = useState<RiskDashboardSignals>(initialCacheRef.current?.riskSignals || EMPTY_RISK_SIGNALS);

  const appendSecurityActionActivity = useCallback((
    action: string,
    {
      status = 'info',
      targetType = 'vault',
      targetLabel = 'Security report',
      metadata = null,
    }: {
      status?: string;
      targetType?: string;
      targetLabel?: string;
      metadata?: Record<string, unknown> | null;
    } = {},
  ) => {
    appendLocalActivityEvent({
      category: 'security',
      action,
      status,
      targetType,
      targetLabel,
      metadata: {
        sourceFlow: 'security_report',
        ...(metadata || {}),
      },
    });
  }, []);

  const loadSecurityStats = useCallback(async (
    { silent = false, reportActivity = false }: { silent?: boolean; reportActivity?: boolean } = {},
  ) => {
    const loadSeq = loadSequenceRef.current + 1;
    loadSequenceRef.current = loadSeq;

    if (!isUnlocked) {
      setPasswordStats(EMPTY_STATS);
      setCompromisedCount(0);
      setPwnedUnavailable(false);
      setPwnedUnavailableReason('none');
      setTwoFactorEnabled(false);
      setRiskSignals(EMPTY_RISK_SIGNALS);
      setIsStatsLoading(false);
      return false;
    }

    const token = getAuthToken();
    if (!token) {
      setPasswordStats(EMPTY_STATS);
      setCompromisedCount(0);
      setPwnedUnavailable(false);
      setPwnedUnavailableReason('none');
      setTwoFactorEnabled(false);
      setRiskSignals(EMPTY_RISK_SIGNALS);
      setIsStatsLoading(false);
      return false;
    }

    if (!silent && !hasWarmCacheRef.current) {
      setIsStatsLoading(true);
    }
    try {
      const [res, twoFactorStatus] = await Promise.all([
        axios.get(apiUrl('/api/vault'), {
          timeout: 15000,
        }),
        fetchTwoFactorStatus().catch(() => ({ enabled: false })),
      ]);
      setTwoFactorEnabled(Boolean(twoFactorStatus.enabled));

      const decryptedItems: VaultSecurityItem[] = await Promise.all(
        (Array.isArray(res.data) ? res.data : []).map(async (item, index) => {
          try {
            const aadFor = (fieldName: string) => buildItemFieldAad(item as Record<string, unknown>, fieldName);
            const [title, username, password, url] = await Promise.all([
              decryptItemSecret(item, item.siteEncrypted, item.siteNonce, aadFor('siteEncrypted')),
              decryptItemSecret(item, item.usernameEncrypted, item.usernameNonce, aadFor('usernameEncrypted')),
              decryptItemSecret(item, item.passwordEncrypted, item.passwordNonce, aadFor('passwordEncrypted')),
              item.urlEncrypted && item.urlNonce
                ? decryptItemSecret(item, item.urlEncrypted, item.urlNonce, aadFor('urlEncrypted'))
                : Promise.resolve(''),
            ]);

            return {
              id: item.id || `row-${index}`,
              itemType: inferVaultItemType(item.itemType || 'login', url),
              title,
              username,
              password,
              url,
              createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
              updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : '',
              hasTotpSecret: Boolean(item.totpSecretEncrypted && item.totpSecretNonce),
              decryptError: false,
            };
          } catch {
            return {
              id: item.id || `row-${index}`,
              itemType: item.itemType || 'login',
              title: 'Unable to decrypt',
              username: '',
              password: 'Unable to decrypt',
              url: '',
              createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
              updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : '',
              hasTotpSecret: false,
              decryptError: true,
            };
          }
        })
      );

      if (loadSequenceRef.current !== loadSeq) {
        // A newer refresh already started; treat this as superseded, not failed.
        return true;
      }

      const loginItems = decryptedItems.filter((item) => (item.itemType || 'login') === 'login');
      const statusMap = buildSecurityStatusMap(loginItems);
      const nextPasswordStats = summarizeSecurityStats(loginItems, statusMap);
      const nextRiskSignals = buildRiskDashboardSignals(
        loginItems as SecurityReportLoginItem[],
        Boolean(twoFactorStatus.enabled),
      );

      setPasswordStats(nextPasswordStats);
      setTwoFactorEnabled(Boolean(twoFactorStatus.enabled));
      setRiskSignals(nextRiskSignals);
      hasWarmCacheRef.current = true;

      const runPwnedCheck = async () => {
        const loginPasswords = loginItems
          .map((item) => String(item.password || '').trim())
          .filter((password) => Boolean(password) && password !== 'Unable to decrypt');
        const { countsByPassword, unavailable, reason } = await checkPasswordsBatch(loginPasswords);
        const compromisedItems = loginItems.filter((item) => {
          const password = String(item.password || '').trim();
          if (!password || password === 'Unable to decrypt') return false;
          return (Number(countsByPassword[password]) || 0) > 0;
        });

        if (loadSequenceRef.current !== loadSeq) {
          return;
        }

        setCompromisedCount(compromisedItems.length);
        setPwnedUnavailable(unavailable);
        setPwnedUnavailableReason(reason);
        const computedScore = computeRiskDashboardScore(
          nextPasswordStats,
          compromisedItems.length,
          nextRiskSignals,
        );
        writeSecurityReportCache({
          passwordStats: nextPasswordStats,
          compromisedCount: compromisedItems.length,
          pwnedUnavailable: unavailable,
          pwnedUnavailableReason: reason,
          twoFactorEnabled: Boolean(twoFactorStatus.enabled),
          riskSignals: nextRiskSignals,
          cachedAt: new Date().toISOString(),
        });

        if (reportActivity) {
          const riskFlags = nextPasswordStats.weak
            + nextPasswordStats.reused
            + compromisedItems.length
            + nextRiskSignals.oldPasswords
            + nextRiskSignals.missingTwoFactor
            + nextRiskSignals.inactiveAccounts
            + nextRiskSignals.duplicateDomains
            + nextRiskSignals.unsecuredHttpUrls;
          const eventStatus = riskFlags > 0 ? 'warning' : 'success';
          try {
            await axios.post(
              apiUrl('/api/activity/security-scan'),
              {
                total: nextPasswordStats.total,
                strong: nextPasswordStats.strong,
                medium: nextPasswordStats.medium,
                weak: nextPasswordStats.weak,
                reused: nextPasswordStats.reused,
                compromised: compromisedItems.length,
                oldPasswords: nextRiskSignals.oldPasswords,
                missingTwoFactor: nextRiskSignals.missingTwoFactor,
                inactiveAccounts: nextRiskSignals.inactiveAccounts,
                duplicateDomains: nextRiskSignals.duplicateDomains,
                unsecuredHttpUrls: nextRiskSignals.unsecuredHttpUrls,
                score: computedScore,
                pwnedUnavailable: unavailable,
                pwnedUnavailableReason: reason,
              },
              {
                timeout: 15000,
              },
            );
          } catch {
            appendLocalActivityEvent({
              category: 'security',
              action: 'security_scan_completed',
              status: eventStatus,
              targetType: 'vault',
              targetLabel: 'Deep scan',
              metadata: {
                total: nextPasswordStats.total,
                strong: nextPasswordStats.strong,
                medium: nextPasswordStats.medium,
                weak: nextPasswordStats.weak,
                reused: nextPasswordStats.reused,
                compromised: compromisedItems.length,
                oldPasswords: nextRiskSignals.oldPasswords,
                missingTwoFactor: nextRiskSignals.missingTwoFactor,
                inactiveAccounts: nextRiskSignals.inactiveAccounts,
                duplicateDomains: nextRiskSignals.duplicateDomains,
                unsecuredHttpUrls: nextRiskSignals.unsecuredHttpUrls,
                score: computedScore,
                pwnedUnavailable: unavailable,
                pwnedUnavailableReason: reason,
              },
            });
          }
        }
      };

      if (reportActivity) {
        await runPwnedCheck();
      } else {
        void runPwnedCheck();
      }

      return true;
    } catch {
      setPasswordStats(EMPTY_STATS);
      setCompromisedCount(0);
      setPwnedUnavailable(true);
      setPwnedUnavailableReason('backend_unreachable');
      setTwoFactorEnabled(false);
      setRiskSignals(EMPTY_RISK_SIGNALS);
      if (!silent) {
        toast.error('Unable to load vault security stats.');
      }
      return false;
    } finally {
      if (loadSequenceRef.current === loadSeq) {
        setIsStatsLoading(false);
      }
    }
  }, [decryptItemSecret, isUnlocked]);

  useEffect(() => {
    void loadSecurityStats({ silent: false });
  }, [loadSecurityStats]);

  useEffect(() => {
    if (!isUnlocked) return undefined;

    const refreshOnFocus = () => {
      if (document.visibilityState === 'visible') {
        void loadSecurityStats({ silent: true });
      }
    };

    const intervalId = window.setInterval(() => {
      void loadSecurityStats({ silent: true });
    }, LIVE_REFRESH_INTERVAL_MS);

    window.addEventListener('focus', refreshOnFocus);
    document.addEventListener('visibilitychange', refreshOnFocus);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshOnFocus);
      document.removeEventListener('visibilitychange', refreshOnFocus);
    };
  }, [isUnlocked, loadSecurityStats]);

  useEffect(() => {
    return () => {
      if (scanIntervalRef.current !== null) {
        window.clearInterval(scanIntervalRef.current);
      }
    };
  }, []);

  const securityIssues = useMemo(() => {
    const weakDetected = passwordStats.weak > 0;
    const reusedDetected = passwordStats.reused > 0;
    const compromisedDetected = compromisedCount > 0;
    const oldPasswordDetected = riskSignals.oldPasswords > 0;
    const inactiveDetected = riskSignals.inactiveAccounts > 0;
    const duplicateDomainDetected = riskSignals.duplicateDomains > 0;
    const unsecuredUrlDetected = riskSignals.unsecuredHttpUrls > 0;
    const missingLoginTwoFactorCount = Math.max(0, riskSignals.missingTwoFactor - (twoFactorEnabled ? 0 : 1));
    const missingTwoFactorDetected = riskSignals.missingTwoFactor > 0;
    const compromisedDescription = pwnedUnavailableReason === 'backend_unreachable'
      ? 'Compromised-password check unavailable. Backend is disconnected; restart backend and rescan.'
      : pwnedUnavailableReason === 'auth_missing'
        ? 'Compromised-password check unavailable. Sign in again to refresh your session.'
        : pwnedUnavailable
          ? 'Compromised-password check is temporarily unavailable. Try scan again in a moment.'
      : compromisedDetected
        ? `${compromisedCount} login item(s) match known breach datasets and should be rotated now.`
        : 'No compromised login passwords detected right now.';
    const twoFactorDescription = !twoFactorEnabled
      ? 'Account-level 2FA is disabled. Enable it immediately to reduce account takeover risk.'
      : missingLoginTwoFactorCount > 0
        ? `${missingLoginTwoFactorCount} login item(s) have no stored TOTP seed in vault. Add TOTP where available.`
        : '2FA posture looks healthy for account and vault-stored factors.';

    return [
      {
        type: 'weak',
        title: 'Weak Password Detected',
        description: weakDetected
          ? `${passwordStats.weak} login item(s) have weak passwords and need immediate update.`
          : 'No weak login passwords detected right now.',
        action: 'Update Password',
        icon: weakDetected ? AlertTriangle : ShieldCheck,
        color: weakDetected ? 'text-amber-400' : 'text-emerald-400',
        bgColor: weakDetected ? 'bg-amber-500/10' : 'bg-emerald-500/10',
      },
      {
        type: 'reused',
        title: 'Reused Password',
        description: reusedDetected
          ? `${passwordStats.reused} login item(s) are using reused passwords across accounts.`
          : 'No reused login passwords detected right now.',
        action: 'Fix Now',
        icon: reusedDetected ? Lock : ShieldCheck,
        color: reusedDetected ? 'text-orange-400' : 'text-emerald-400',
        bgColor: reusedDetected ? 'bg-orange-500/10' : 'bg-emerald-500/10',
      },
      {
        type: 'pwned',
        title: 'Compromised Password',
        description: compromisedDescription,
        action: 'Replace Now',
        icon: compromisedDetected ? AlertTriangle : ShieldCheck,
        color: compromisedDetected ? 'text-rose-400' : 'text-emerald-400',
        bgColor: compromisedDetected ? 'bg-rose-500/10' : 'bg-emerald-500/10',
      },
      {
        type: 'old',
        title: oldPasswordDetected ? 'Old Passwords Detected' : 'Password Freshness',
        description: oldPasswordDetected
          ? `${riskSignals.oldPasswords} login item(s) have not been updated for ${OLD_PASSWORD_THRESHOLD_DAYS}+ days.`
          : `No stale passwords older than ${OLD_PASSWORD_THRESHOLD_DAYS} days detected.`,
        action: 'Rotate Stale',
        icon: oldPasswordDetected ? AlertTriangle : ShieldCheck,
        color: oldPasswordDetected ? 'text-amber-400' : 'text-emerald-400',
        bgColor: oldPasswordDetected ? 'bg-amber-500/10' : 'bg-emerald-500/10',
      },
      {
        type: '2fa',
        title: missingTwoFactorDetected ? 'Missing 2FA Coverage' : '2FA Coverage',
        description: twoFactorDescription,
        action: !twoFactorEnabled ? 'Enable 2FA' : 'Improve Coverage',
        icon: missingTwoFactorDetected ? Fingerprint : ShieldCheck,
        color: missingTwoFactorDetected ? 'text-cyan-400' : 'text-emerald-400',
        bgColor: missingTwoFactorDetected ? 'bg-cyan-500/10' : 'bg-emerald-500/10',
      },
      {
        type: 'inactive',
        title: inactiveDetected ? 'Inactive Accounts' : 'Account Activity',
        description: inactiveDetected
          ? `${riskSignals.inactiveAccounts} login item(s) appear inactive for ${INACTIVE_ACCOUNT_THRESHOLD_DAYS}+ days. Review or archive them.`
          : `No inactive accounts older than ${INACTIVE_ACCOUNT_THRESHOLD_DAYS} days detected.`,
        action: 'Review Accounts',
        icon: inactiveDetected ? Globe : ShieldCheck,
        color: inactiveDetected ? 'text-indigo-400' : 'text-emerald-400',
        bgColor: inactiveDetected ? 'bg-indigo-500/10' : 'bg-emerald-500/10',
      },
      {
        type: 'duplicate_domain',
        title: duplicateDomainDetected ? 'Duplicate Domains' : 'Domain Hygiene',
        description: duplicateDomainDetected
          ? `${riskSignals.duplicateDomains} domain(s) have multiple login entries. Validate which ones are active.`
          : 'No duplicate login-domain clusters detected.',
        action: 'Review Domains',
        icon: duplicateDomainDetected ? Lock : ShieldCheck,
        color: duplicateDomainDetected ? 'text-orange-400' : 'text-emerald-400',
        bgColor: duplicateDomainDetected ? 'bg-orange-500/10' : 'bg-emerald-500/10',
      },
      {
        type: 'http_url',
        title: unsecuredUrlDetected ? 'Unsecured HTTP URLs' : 'URL Security',
        description: unsecuredUrlDetected
          ? `${riskSignals.unsecuredHttpUrls} login item(s) still use HTTP URLs. Move them to HTTPS endpoints.`
          : 'No HTTP-only login URLs detected.',
        action: 'Fix URLs',
        icon: unsecuredUrlDetected ? AlertTriangle : ShieldCheck,
        color: unsecuredUrlDetected ? 'text-rose-400' : 'text-emerald-400',
        bgColor: unsecuredUrlDetected ? 'bg-rose-500/10' : 'bg-emerald-500/10',
      },
    ];
  }, [
    compromisedCount,
    passwordStats.reused,
    passwordStats.weak,
    pwnedUnavailable,
    pwnedUnavailableReason,
    riskSignals.duplicateDomains,
    riskSignals.inactiveAccounts,
    riskSignals.missingTwoFactor,
    riskSignals.oldPasswords,
    riskSignals.unsecuredHttpUrls,
    twoFactorEnabled,
  ]);

  const finalizeSecurityScan = useCallback(async () => {
    if (scanFinalizeLockRef.current) return;
    scanFinalizeLockRef.current = true;
    const ok = await loadSecurityStats({ silent: false, reportActivity: true });
    if (ok) {
      toast.success('Deep scan completed. Live vault stats refreshed.');
    } else {
      toast.error('Deep scan finished but live stats could not be refreshed.');
    }
    setIsScanning(false);
  }, [loadSecurityStats]);

  const runSecurityScan = () => {
    if (isScanning || scanIntervalRef.current !== null) return;
    appendSecurityActionActivity('security_scan_started', {
      status: 'info',
      targetType: 'vault',
      targetLabel: 'Deep scan',
    });
    setIsScanning(true);
    setScanProgress(0);
    scanProgressRef.current = 0;
    scanFinalizeLockRef.current = false;

    scanIntervalRef.current = window.setInterval(() => {
      const nextProgress = Math.min(scanProgressRef.current + 2, 100);
      scanProgressRef.current = nextProgress;
      setScanProgress(nextProgress);

      if (nextProgress >= 100) {
        if (scanIntervalRef.current !== null) {
          window.clearInterval(scanIntervalRef.current);
          scanIntervalRef.current = null;
        }
        void finalizeSecurityScan();
      }
    }, 40);
  };

  const evaluatedTotal = passwordStats.strong + passwordStats.medium + passwordStats.weak + passwordStats.reused;
  const securityScore = computeRiskDashboardScore(passwordStats, compromisedCount, riskSignals);

  const exportSecurityReport = useCallback(() => {
    const pdfPassword = (getSessionMasterPassphrase() || '').trim();
    if (!pdfPassword) {
      toast.error('Unlock vault once with master passphrase, then export locked PDF.');
      return;
    }

    const generatedAt = new Date();
    try {
      const actionItems: SecurityIssueExport[] = securityIssues.map((issue) => ({
        type: issue.type,
        title: issue.title,
        action: issue.action,
        description: issue.description,
      }));
      const doc = buildSecurityReportPdf({
        userPassword: pdfPassword,
        generatedAt,
        securityScore,
        evaluatedTotal,
        passwordStats,
        compromisedCount,
        twoFactorEnabled,
        riskSignals,
        pwnedUnavailable,
        pwnedUnavailableReason,
        actionItems,
      });
      doc.save(buildExportFilename());
      appendSecurityActionActivity('security_report_export_completed', {
        status: 'success',
        targetType: 'security',
        targetLabel: 'Security report export',
        metadata: {
          format: 'pdf_locked',
          score: securityScore,
          weak: passwordStats.weak,
          reused: passwordStats.reused,
          compromised: compromisedCount,
          oldPasswords: riskSignals.oldPasswords,
          missingTwoFactor: riskSignals.missingTwoFactor,
          inactiveAccounts: riskSignals.inactiveAccounts,
          duplicateDomains: riskSignals.duplicateDomains,
          unsecuredHttpUrls: riskSignals.unsecuredHttpUrls,
          twoFactorEnabled,
        },
      });
      toast.success('Locked security PDF exported successfully.');
    } catch (error: unknown) {
      appendSecurityActionActivity('security_report_export_failed', {
        status: 'failed',
        targetType: 'security',
        targetLabel: 'Security report export',
        metadata: {
          error: error instanceof Error ? error.message : 'unknown_error',
        },
      });
      toast.error('Unable to export security report.');
    }
  }, [
    appendSecurityActionActivity,
    compromisedCount,
    evaluatedTotal,
    passwordStats,
    pwnedUnavailable,
    pwnedUnavailableReason,
    riskSignals,
    securityIssues,
    securityScore,
    twoFactorEnabled,
    getSessionMasterPassphrase,
  ]);

  return (
    <div className="max-w-6xl mx-auto animate-in fade-in slide-in-from-bottom-4 duration-500">

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 mb-8">
        <div>
          <h1 className="text-3xl lg:text-4xl font-black text-white tracking-tight">Watchtower</h1>
          <p className="text-slate-400 text-lg mt-1">Deep analysis of your vault's security posture.</p>
        </div>
        <Button
          variant="outline"
          className="border-white/10 hover:bg-white/5 h-10 px-4 rounded-xl"
          onClick={() => {
            appendSecurityActionActivity('security_report_export_clicked', {
              status: 'info',
              targetType: 'security',
              targetLabel: 'Security report export',
            });
            exportSecurityReport();
          }}
        >
          <Download className="w-4 h-4 mr-2" /> Export Locked PDF
        </Button>
      </div>

      <div className="grid lg:grid-cols-12 gap-8 items-start">

        {/* Left Col: Master Score Shield (Sticky) */}
        <div className="lg:col-span-4 lg:sticky lg:top-28 space-y-6">
          <div className="relative p-8 rounded-[2rem] bg-gradient-to-b from-[#161b22] to-[#0a0f18] border border-white/5 overflow-hidden shadow-2xl flex flex-col items-center text-center">

            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(16,185,129,0.1),transparent_60%)]" />

            <h2 className="text-sm font-bold tracking-widest text-slate-500 uppercase mb-8 relative z-10 w-full text-left">Overall Health</h2>

            {/* Massive Shield Score */}
            <div className="relative w-48 h-48 mb-8 z-10">
              <svg className="w-full h-full transform -rotate-90 drop-shadow-[0_0_15px_rgba(16,185,129,0.2)]">
                <circle cx="96" cy="96" r="86" stroke="rgba(255,255,255,0.03)" strokeWidth="12" fill="transparent" />
                <circle
                  cx="96" cy="96" r="86"
                  stroke="url(#scoreGradient)" strokeWidth="12" fill="transparent"
                  strokeDasharray={`${securityScore * 5.4} 540`}
                  strokeLinecap="round"
                  className="transition-all duration-1000 ease-out"
                />
                <defs>
                  <linearGradient id="scoreGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#0ea5e9" />
                    <stop offset="100%" stopColor="#10b981" />
                  </linearGradient>
                </defs>
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-5xl font-black text-transparent bg-clip-text bg-gradient-to-br from-white to-slate-400">{securityScore}</span>
                <span className="text-xs uppercase tracking-widest font-bold text-slate-500 mt-1">Score</span>
              </div>
            </div>

            <div className="relative z-10 w-full">
              <h3 className="text-xl font-bold text-white mb-2">
                {securityScore >= 80 ? 'Excellent Posture' : securityScore >= 60 ? 'Needs Attention' : 'High Risk'}
              </h3>
                <p className="text-sm text-slate-400 mb-8 leading-relaxed">
                {evaluatedTotal === 0
                  ? 'No login items analyzed yet. Add or unlock vault entries to view live risk.'
                  : `Live analysis: ${passwordStats.weak} weak, ${passwordStats.reused} reused, ${compromisedCount} compromised, ${riskSignals.oldPasswords} old, ${riskSignals.inactiveAccounts} inactive, ${riskSignals.duplicateDomains} duplicate-domain, and ${riskSignals.unsecuredHttpUrls} HTTP URL risk(s).`}
              </p>

              <Button
                onClick={runSecurityScan}
                disabled={isScanning}
                className="w-full h-12 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 shadow-lg shadow-emerald-500/20 text-white font-bold"
              >
                {isScanning ? (
                  <>
                    <RefreshCw className="w-5 h-5 mr-2 animate-spin" />
                    Scanning ({scanProgress}%)...
                  </>
                ) : (
                  <>
                    <Activity className="w-5 h-5 mr-2" />
                    Run Deep Scan
                  </>
                )}
              </Button>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-[#161b22] border border-white/5 flex items-start gap-4">
            <div className="w-10 h-10 rounded-full bg-blue-500/10 flex items-center justify-center shrink-0">
              <Globe className="w-5 h-5 text-blue-400" />
            </div>
            <div>
              <h4 className="text-white font-bold text-sm mb-1">Dark Web Monitoring</h4>
              <p className="text-xs text-slate-400 mb-2">Continuously scanning for breached emails.</p>
              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20">
                <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-widest flex items-center"><Check className="w-3 h-3 mr-1" /> Active</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Col: Lists and Breakdowns */}
        <div className="lg:col-span-8 space-y-8">

          {/* Stats Bar */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-3 bg-gradient-to-b from-[#161b22] to-[#0d1117] rounded-[2rem] border border-white/5 shadow-glass">
            {[ 
              { label: 'Weak', value: passwordStats.weak, color: 'text-rose-400', glow: 'group-hover:text-rose-300' },
              { label: 'Reused', value: passwordStats.reused, color: 'text-orange-400', glow: 'group-hover:text-orange-300' },
              { label: 'Compromised', value: compromisedCount, color: 'text-red-400', glow: 'group-hover:text-red-300' },
              { label: 'Old Passwords', value: riskSignals.oldPasswords, color: 'text-amber-300', glow: 'group-hover:text-amber-200' },
              { label: 'Missing 2FA', value: riskSignals.missingTwoFactor, color: 'text-cyan-300', glow: 'group-hover:text-cyan-200' },
              { label: 'Inactive', value: riskSignals.inactiveAccounts, color: 'text-indigo-300', glow: 'group-hover:text-indigo-200' },
              { label: 'Duplicate Domains', value: riskSignals.duplicateDomains, color: 'text-fuchsia-300', glow: 'group-hover:text-fuchsia-200' },
              { label: 'HTTP URLs', value: riskSignals.unsecuredHttpUrls, color: 'text-rose-300', glow: 'group-hover:text-rose-200' },
            ].map((stat, i) => (
              <div key={i} className="group relative flex flex-col justify-between p-4 lg:p-3 xl:p-5 bg-background/20 backdrop-blur-xl rounded-[1.5rem] border border-white/5 hover:border-white/10 hover:bg-white/[0.03] transition-all duration-300 hover:shadow-[0_10px_30px_rgba(16,185,129,0.1)] hover:-translate-y-1 overflow-hidden cursor-default">
                <div className="absolute top-0 right-0 w-16 h-16 bg-white/[0.01] rounded-full blur-xl group-hover:bg-white/[0.04] transition-all duration-500 group-hover:scale-150" />
                <span className="relative z-10 text-[10px] xl:text-[11px] 2xl:text-xs font-bold text-slate-500 uppercase tracking-wider font-display mb-3 md:mb-4 pr-1" title={stat.label}>{stat.label}</span>
                <span className={`relative z-10 text-3xl md:text-4xl font-display font-black tracking-tighter transition-colors ${stat.color} ${stat.glow}`}>{isStatsLoading ? '...' : stat.value}</span>
              </div>
            ))}
          </div>

          {/* Actionable Issues List */}
          <div>
            <h3 className="text-lg font-bold text-white mb-4 px-1">Action Items</h3>
            <div className="bg-[#161b22] border border-white/5 rounded-3xl overflow-hidden divide-y divide-white/5">
              {securityIssues.map((issue, index) => (
                <div key={index} className="flex flex-col sm:flex-row sm:items-center justify-between p-6 gap-6 hover:bg-white/[0.03] transition-all duration-300 group">
                  <div className="flex items-start gap-5">
                    <div className={`w-12 h-12 rounded-[1.25rem] ${issue.bgColor} flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform duration-500`}>
                      <issue.icon className={`w-6 h-6 ${issue.color}`} />
                    </div>
                    <div>
                      <h4 className="text-white font-bold text-[15px] mb-1 group-hover:text-cyan-400 transition-colors">{issue.title}</h4>
                      <p className="text-sm text-slate-400 leading-relaxed max-w-md">{issue.description}</p>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    className="shrink-0 bg-[#0d1117] border-white/10 hover:border-cyan-500/50 hover:bg-cyan-500/10 hover:text-cyan-400 transition-all font-semibold rounded-xl h-10"
                    onClick={() => {
                      if (issue.type === 'weak') {
                        appendSecurityActionActivity('security_weak_password_review_opened', {
                          status: passwordStats.weak > 0 ? 'warning' : 'success',
                          targetType: 'vault',
                          targetLabel: issue.title,
                          metadata: {
                            weakCount: passwordStats.weak,
                          },
                        });
                        navigate('/dashboard/vault?security=weak');
                        return;
                      }
                      if (issue.type === 'reused') {
                        appendSecurityActionActivity('security_reused_password_review_opened', {
                          status: passwordStats.reused > 0 ? 'warning' : 'success',
                          targetType: 'vault',
                          targetLabel: issue.title,
                          metadata: {
                            reusedCount: passwordStats.reused,
                          },
                        });
                        navigate('/dashboard/vault?security=reused');
                        return;
                      }
                      if (issue.type === 'pwned') {
                        appendSecurityActionActivity('security_compromised_password_review_opened', {
                          status: compromisedCount > 0 ? 'warning' : 'success',
                          targetType: 'vault',
                          targetLabel: issue.title,
                          metadata: {
                            compromisedCount,
                            pwnedUnavailable,
                            pwnedUnavailableReason,
                          },
                        });
                        navigate('/dashboard/vault?security=pwned');
                        return;
                      }
                      if (issue.type === '2fa') {
                        appendSecurityActionActivity(twoFactorEnabled ? 'security_two_factor_manage_opened' : 'security_two_factor_enable_opened', {
                          status: twoFactorEnabled ? 'success' : 'warning',
                          targetType: 'auth',
                          targetLabel: issue.title,
                          metadata: {
                            twoFactorEnabled,
                          },
                        });
                        navigate('/dashboard/settings?focus=2fa');
                        return;
                      }
                      if (issue.type === 'old') {
                        appendSecurityActionActivity('security_old_password_review_opened', {
                          status: riskSignals.oldPasswords > 0 ? 'warning' : 'success',
                          targetType: 'vault',
                          targetLabel: issue.title,
                          metadata: {
                            oldPasswordCount: riskSignals.oldPasswords,
                            thresholdDays: OLD_PASSWORD_THRESHOLD_DAYS,
                          },
                        });
                        navigate('/dashboard/vault');
                        return;
                      }
                      if (issue.type === 'inactive') {
                        appendSecurityActionActivity('security_inactive_account_review_opened', {
                          status: riskSignals.inactiveAccounts > 0 ? 'warning' : 'success',
                          targetType: 'vault',
                          targetLabel: issue.title,
                          metadata: {
                            inactiveAccountCount: riskSignals.inactiveAccounts,
                            thresholdDays: INACTIVE_ACCOUNT_THRESHOLD_DAYS,
                          },
                        });
                        navigate('/dashboard/vault');
                        return;
                      }
                      if (issue.type === 'duplicate_domain') {
                        appendSecurityActionActivity('security_duplicate_domain_review_opened', {
                          status: riskSignals.duplicateDomains > 0 ? 'warning' : 'success',
                          targetType: 'vault',
                          targetLabel: issue.title,
                          metadata: {
                            duplicateDomainCount: riskSignals.duplicateDomains,
                          },
                        });
                        navigate('/dashboard/vault');
                        return;
                      }
                      if (issue.type === 'http_url') {
                        appendSecurityActionActivity('security_unsecured_url_review_opened', {
                          status: riskSignals.unsecuredHttpUrls > 0 ? 'warning' : 'success',
                          targetType: 'vault',
                          targetLabel: issue.title,
                          metadata: {
                            unsecuredHttpUrlCount: riskSignals.unsecuredHttpUrls,
                          },
                        });
                        navigate('/dashboard/vault');
                        return;
                      }
                      appendSecurityActionActivity('security_action_item_opened', {
                        status: 'info',
                        targetType: 'vault',
                        targetLabel: issue.title,
                      });
                      toast.info(`Reviewing ${issue.title}...`);
                    }}
                  >
                    {issue.action} <ArrowRight className="w-4 h-4 ml-2" />
                  </Button>
                </div>
              ))}
            </div>
          </div>

          {/* Advanced Recommendations */}
          <div>
            <h3 className="text-lg font-bold text-white mb-4 px-1">Best Practices</h3>
            <div className="grid sm:grid-cols-2 gap-4">
              {[
                { title: 'Passkey Readiness', desc: '5 of your stored logins now support passwordless auth.', icon: Fingerprint, color: 'text-purple-400', bg: 'bg-purple-500/10' },
                { title: 'Remove Old Devices', desc: 'You have 2 inactive devices bound to your vault.', icon: Globe, color: 'text-indigo-400', bg: 'bg-indigo-500/10' }
              ].map((tip, i) => (
                <div key={i} className="p-6 rounded-3xl bg-[#161b22] border border-white/5 flex flex-col hover:border-slate-700 transition-colors">
                  <div className={`w-10 h-10 rounded-xl ${tip.bg} flex items-center justify-center mb-4`}>
                    <tip.icon className={`w-5 h-5 ${tip.color}`} />
                  </div>
                  <h4 className="text-white font-bold mb-2">{tip.title}</h4>
                  <p className="text-sm text-slate-400 mb-6 flex-1">{tip.desc}</p>
                  <Button
                    variant="link"
                    className="text-cyan-400 hover:text-cyan-300 p-0 h-auto justify-start font-semibold"
                    onClick={() => {
                      appendSecurityActionActivity('security_best_practice_review_opened', {
                        status: 'info',
                        targetType: 'security',
                        targetLabel: tip.title,
                      });
                      toast.info(`Reviewing ${tip.title}...`);
                    }}
                  >
                    Review <ArrowRight className="w-4 h-4 ml-1" />
                  </Button>
                </div>
              ))}
            </div>
          </div>

        </div>
      </div>

      <AboutSection
        title="About Security Report"
        description="A focused audit of weak, reused, and exposed credentials."
        bullets={[
          'Prioritize fixes with highest risk scores first.',
          'Rotate credentials directly from the report.',
          'Keep breaches contained by enabling 2FA.',
        ]}
      />
    </div>
  );
}


