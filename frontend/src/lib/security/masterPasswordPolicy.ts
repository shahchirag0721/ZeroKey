import { checkSha1HashWithPublicPwned, sha1Hex } from '@/lib/pwnedPasswords';

export const MIN_MASTER_PASSPHRASE_LENGTH = 14;
export const MAX_MASTER_PASSPHRASE_LENGTH = 128;
export const MIN_MASTER_PASSPHRASE_ZXCVBN_SCORE = 3;
export const MASTER_PASSWORD_POLICY_TIMEOUT_MS = 18000;

export type MasterPasswordStrengthLabel = 'very_weak' | 'weak' | 'fair' | 'good' | 'strong';

type MasterPasswordPolicyReason =
  | 'ok'
  | 'required'
  | 'too_short'
  | 'too_long'
  | 'too_weak'
  | 'strength_check_unavailable'
  | 'common_or_blocklisted'
  | 'breached'
  | 'breach_check_unavailable';

type MasterPasswordPolicyWarningCode =
  | 'contains_email'
  | 'contains_email_local_part';

type MasterPasswordPolicyContext = {
  email?: string | null;
  additionalUserInputs?: string[];
};

export type MasterPasswordPolicyWarning = {
  code: MasterPasswordPolicyWarningCode;
  message: string;
};

export type MasterPasswordStrength = {
  score: number;
  label: MasterPasswordStrengthLabel;
  minRequiredScore: number;
  crackTimeDisplay: string;
  feedbackWarning: string;
  feedbackSuggestions: string[];
};

export type MasterPasswordPolicyResult = {
  ok: boolean;
  reason: MasterPasswordPolicyReason;
  message: string;
  strength: MasterPasswordStrength;
  warnings: MasterPasswordPolicyWarning[];
  breachedCount?: number;
};

type ZxcvbnModuleResult = {
  score?: number;
  crack_times_display?: {
    offline_slow_hashing_1e4_per_second?: string | number;
  };
  feedback?: {
    warning?: string;
    suggestions?: string[];
  };
};

type ZxcvbnFunction = (password: string, userInputs?: string[]) => ZxcvbnModuleResult;
type ZxcvbnModuleShape = {
  default?: unknown;
};

let zxcvbnLoaderPromise: Promise<ZxcvbnFunction | null> | null = null;

const COMMON_BLOCKLIST = new Set([
  '123456',
  '123456789',
  '12345678',
  '12345',
  '123123',
  '111111',
  '000000',
  'qwerty',
  'qwertyuiop',
  'qwerty123',
  'abc123',
  'password',
  'password1',
  'password123',
  'passw0rd',
  'p@ssw0rd',
  'admin',
  'administrator',
  'root',
  'letmein',
  'welcome',
  'welcome123',
  'iloveyou',
  'dragon',
  'sunshine',
  'princess',
  'monkey',
  'football',
  'baseball',
  'charlie',
  'donald',
  'superman',
  'batman',
  'trustno1',
  'freedom',
  'whatever',
  'passphrase',
  'masterpassword',
  'master key',
  'masterkey',
  'changeme',
  'default',
  'temp1234',
  'guest',
  'guest123',
  'login',
  'login123',
  'secret',
  'secret123',
  'secure123',
  'hacker',
  'hacking',
  'welcome1',
  'welcome!',
  'zaq12wsx',
  '1q2w3e4r',
  '1q2w3e4r5t',
  'asdfgh',
  'asdfghjkl',
  'zxcvbn',
  'qazwsx',
  '654321',
  '987654321',
  '112233',
  '121212',
  '159753',
  '147258369',
  'pass@123',
  'password@123',
  'password@1234',
  'admin123',
  'admin@123',
  'admin@1234',
  'root123',
  'test',
  'test123',
  'testing123',
  'demo123',
  'company123',
  'india123',
  'india@123',
  'bharat123',
  'hello123',
  'hello@123',
  'welcome@123',
  'qwerty@123',
  'qwerty12345',
  'abc@123',
  'abc12345',
  'abcdef',
  'abcdefg',
  'abcdefgh',
  'abc123456',
  'my password',
  'my passphrase',
  'i love you',
  'let me in',
  'open sesame',
  'toor',
  'god',
  'jesus',
  'naruto',
  'pokemon',
  'starwars',
  'liverpool',
  'arsenal',
  'chelsea',
  'manchester',
  'cricket',
  'computer',
  'internet',
  'windows',
  'windows123',
  'microsoft',
  'google',
  'facebook',
  'linkedin',
  'instagram',
  'snapchat',
  'tiktok',
  'github',
  'pass',
  'secret pass',
  'hunter2',
  'lovely',
  'flower',
  'summer',
  'winter',
  'autumn',
  'spring',
  'aaa111',
  'abcabc',
  '00000000',
  '1234567890',
  '0987654321',
  'password password',
  'master password',
  'letmein123',
  'welcome2024',
  'welcome2025',
  'welcome2026',
  'zerokey',
  'zerokey123',
]);

function normalizeForBlocklist(passphrase: string): string {
  return String(passphrase || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeForComparison(input: string): string {
  return String(input || '')
    .normalize('NFKC')
    .toLowerCase()
    .trim();
}

function normalizeForContainsCheck(input: string): string {
  return normalizeForComparison(input).replace(/[^a-z0-9]/g, '');
}

function scoreToLabel(score: number): MasterPasswordStrengthLabel {
  if (score >= 4) return 'strong';
  if (score >= 3) return 'good';
  if (score >= 2) return 'fair';
  if (score >= 1) return 'weak';
  return 'very_weak';
}

function getSafeEmail(value: string | null | undefined): string {
  return normalizeForComparison(value || '');
}

function deriveUserInputsFromContext(context?: MasterPasswordPolicyContext): string[] {
  const seed = new Set<string>();
  const safeEmail = getSafeEmail(context?.email);
  if (safeEmail) {
    seed.add(safeEmail);

    const [localPart, domainPart] = safeEmail.split('@');
    if (localPart && localPart.length >= 3) {
      seed.add(localPart);
      localPart
        .split(/[^a-z0-9]+/g)
        .map((token) => token.trim())
        .filter((token) => token.length >= 3)
        .forEach((token) => seed.add(token));
    }
    if (domainPart) {
      const domainRoot = domainPart.split('.')[0];
      if (domainRoot && domainRoot.length >= 4) {
        seed.add(domainRoot);
      }
    }
  }

  for (const entry of context?.additionalUserInputs || []) {
    const token = normalizeForComparison(entry);
    if (token) seed.add(token);
  }

  return Array.from(seed);
}

function clampStrengthScore(value: unknown): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(4, Math.round(numeric)));
}

function createStrengthFromScore(
  score: number,
  crackTimeDisplay: string,
  feedbackWarning: string,
  feedbackSuggestions: string[],
): MasterPasswordStrength {
  return {
    score,
    label: scoreToLabel(score),
    minRequiredScore: MIN_MASTER_PASSPHRASE_ZXCVBN_SCORE,
    crackTimeDisplay,
    feedbackWarning,
    feedbackSuggestions,
  };
}

async function loadZxcvbnFunction(): Promise<ZxcvbnFunction | null> {
  if (!zxcvbnLoaderPromise) {
    zxcvbnLoaderPromise = import('zxcvbn')
      .then((module) => {
        const candidate = (module as ZxcvbnModuleShape).default ?? module;
        if (typeof candidate === 'function') {
          return candidate as ZxcvbnFunction;
        }
        return null;
      })
      .catch(() => null);
  }
  return zxcvbnLoaderPromise;
}

function estimateStrengthScore(passphrase: string): number {
  if (!passphrase) return 0;
  const length = passphrase.length;
  const words = passphrase.trim().split(/\s+/g).filter(Boolean).length;
  const hasLower = /[a-z]/.test(passphrase);
  const hasUpper = /[A-Z]/.test(passphrase);
  const hasDigit = /[0-9]/.test(passphrase);
  const hasSymbol = /[^A-Za-z0-9\s]/.test(passphrase);
  const charClasses = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;
  const repeatedRun = /(.)\1{3,}/.test(passphrase);
  const obviousSequence = /(?:0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef|qwer|asdf|zxcv)/i.test(passphrase);

  let score = 0;
  if (length >= 10) score = 1;
  if (length >= 14) score = 2;
  if (length >= 18) score = 3;
  if (length >= 24) score = 4;

  if (words >= 4 && length >= 20) score = Math.max(score, 3);
  if (words >= 5 && length >= 24) score = Math.max(score, 4);
  if (charClasses >= 3 && length >= 16) score = Math.max(score, 3);
  if (charClasses >= 4 && length >= 20) score = Math.max(score, 4);

  if (repeatedRun || obviousSequence) {
    score = Math.max(0, score - 1);
  }
  return clampStrengthScore(score);
}

function buildPreviewStrength(passphrase: string): MasterPasswordStrength {
  const score = estimateStrengthScore(passphrase);
  const suggestions: string[] = [];
  if (passphrase.length < MIN_MASTER_PASSPHRASE_LENGTH) {
    suggestions.push(`Use at least ${MIN_MASTER_PASSPHRASE_LENGTH} characters.`);
  }
  if (!/\s/.test(passphrase)) {
    suggestions.push('Use a multi-word passphrase for stronger entropy.');
  }
  if (/(.)\1{3,}/.test(passphrase)) {
    suggestions.push('Avoid repeated characters.');
  }
  if (suggestions.length === 0 && score < MIN_MASTER_PASSPHRASE_ZXCVBN_SCORE) {
    suggestions.push('Add more unique words and unpredictable structure.');
  }
  const crackTime =
    score >= 4 ? 'centuries'
      : score === 3 ? 'years'
        : score === 2 ? 'months'
          : score === 1 ? 'days'
            : 'seconds';
  return createStrengthFromScore(score, crackTime, '', suggestions);
}

export function evaluateMasterPasswordStrength(
  passphrase: string,
  context?: MasterPasswordPolicyContext,
): MasterPasswordStrength {
  void context;
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    return createStrengthFromScore(0, '', '', []);
  }
  return buildPreviewStrength(passphrase);
}

function collectEmailReuseWarnings(
  passphrase: string,
  context?: MasterPasswordPolicyContext,
): MasterPasswordPolicyWarning[] {
  const safeEmail = getSafeEmail(context?.email);
  if (!safeEmail || !safeEmail.includes('@')) return [];

  const containsChecks = new Set<MasterPasswordPolicyWarningCode>();
  const normalizedPassphrase = normalizeForContainsCheck(passphrase);
  if (!normalizedPassphrase) return [];

  const [localPart] = safeEmail.split('@');
  const normalizedEmail = normalizeForContainsCheck(safeEmail);
  const normalizedLocalPart = normalizeForContainsCheck(localPart || '');

  if (normalizedEmail && normalizedPassphrase.includes(normalizedEmail)) {
    containsChecks.add('contains_email');
  }
  if (normalizedLocalPart && normalizedLocalPart.length >= 4 && normalizedPassphrase.includes(normalizedLocalPart)) {
    containsChecks.add('contains_email_local_part');
  }

  const warnings: MasterPasswordPolicyWarning[] = [];
  if (containsChecks.has('contains_email')) {
    warnings.push({
      code: 'contains_email',
      message: 'Avoid using your email address in the master passphrase.',
    });
  } else if (containsChecks.has('contains_email_local_part')) {
    warnings.push({
      code: 'contains_email_local_part',
      message: 'This passphrase includes part of your email. Use a less predictable phrase.',
    });
  }

  return warnings;
}

export function evaluateLocalMasterPasswordPolicy(
  passphrase: string,
  context?: MasterPasswordPolicyContext,
): MasterPasswordPolicyResult {
  const strength = evaluateMasterPasswordStrength(passphrase, context);
  const warnings = collectEmailReuseWarnings(passphrase, context);

  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    return {
      ok: false,
      reason: 'required',
      message: 'Master passphrase is required.',
      strength,
      warnings,
    };
  }

  if (passphrase.length < MIN_MASTER_PASSPHRASE_LENGTH) {
    return {
      ok: false,
      reason: 'too_short',
      message: `Master passphrase must be at least ${MIN_MASTER_PASSPHRASE_LENGTH} characters.`,
      strength,
      warnings,
    };
  }

  if (passphrase.length > MAX_MASTER_PASSPHRASE_LENGTH) {
    return {
      ok: false,
      reason: 'too_long',
      message: `Master passphrase must be ${MAX_MASTER_PASSPHRASE_LENGTH} characters or fewer.`,
      strength,
      warnings,
    };
  }

  const normalized = normalizeForBlocklist(passphrase);
  if (COMMON_BLOCKLIST.has(normalized)) {
    return {
      ok: false,
      reason: 'common_or_blocklisted',
      message: 'This passphrase is too common. Choose a unique passphrase.',
      strength,
      warnings,
    };
  }

  return {
    ok: true,
    reason: 'ok',
    message: 'Local checks passed.',
    strength,
    warnings,
  };
}

export async function evaluateOfflineMasterPasswordPolicy(
  passphrase: string,
  context?: MasterPasswordPolicyContext,
): Promise<MasterPasswordPolicyResult> {
  const localCheck = evaluateLocalMasterPasswordPolicy(passphrase, context);
  if (!localCheck.ok) {
    return localCheck;
  }

  const zxcvbnFunction = await loadZxcvbnFunction();
  if (!zxcvbnFunction) {
    return {
      ok: false,
      reason: 'strength_check_unavailable',
      message: 'Could not verify passphrase strength right now. Please retry in a few seconds.',
      strength: localCheck.strength,
      warnings: localCheck.warnings,
    };
  }

  const userInputs = deriveUserInputsFromContext(context);
  const zxcvbnResult = zxcvbnFunction(passphrase, userInputs);
  const strictStrength = createStrengthFromScore(
    clampStrengthScore(zxcvbnResult.score),
    String(zxcvbnResult.crack_times_display?.offline_slow_hashing_1e4_per_second || ''),
    String(zxcvbnResult.feedback?.warning || ''),
    Array.isArray(zxcvbnResult.feedback?.suggestions)
      ? zxcvbnResult.feedback.suggestions.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : [],
  );
  if (strictStrength.score < MIN_MASTER_PASSPHRASE_ZXCVBN_SCORE) {
    return {
      ok: false,
      reason: 'too_weak',
      message: `Passphrase strength is too weak (${strictStrength.score}/4). Choose a longer, less predictable phrase.`,
      strength: strictStrength,
      warnings: localCheck.warnings,
    };
  }

  return {
    ok: true,
    reason: 'ok',
    message: 'Passphrase accepted by local checks.',
    strength: strictStrength,
    warnings: localCheck.warnings,
  };
}

export async function evaluateMasterPasswordPolicy(
  passphrase: string,
  context?: MasterPasswordPolicyContext,
): Promise<MasterPasswordPolicyResult> {
  const localCheck = await evaluateOfflineMasterPasswordPolicy(passphrase, context);
  if (!localCheck.ok) return localCheck;

  const sha1Hash = await sha1Hex(passphrase);
  const breachedCheck = await checkSha1HashWithPublicPwned(sha1Hash);
  if (breachedCheck.unavailable) {
    return {
      ok: false,
      reason: 'breach_check_unavailable',
      message: 'Could not verify breach status right now. Please try again in a few seconds.',
      strength: localCheck.strength,
      warnings: localCheck.warnings,
    };
  }

  if (breachedCheck.count > 0) {
    return {
      ok: false,
      reason: 'breached',
      message: 'This passphrase appears in breach data. Choose a different one.',
      strength: localCheck.strength,
      warnings: localCheck.warnings,
      breachedCount: breachedCheck.count,
    };
  }

  return {
    ok: true,
    reason: 'ok',
    message: 'Passphrase accepted.',
    strength: localCheck.strength,
    warnings: localCheck.warnings,
  };
}
