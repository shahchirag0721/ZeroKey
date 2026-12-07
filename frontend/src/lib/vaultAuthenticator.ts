const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const DEFAULT_TOTP_PERIOD = 30;

type TotpAlgorithm = 'SHA-1' | 'SHA-256' | 'SHA-512';
type VaultAuthenticator = { secret: string; algorithm: TotpAlgorithm; digits: number; period: number; storedValue: string };

export function parseVaultAuthenticator(value: string): VaultAuthenticator | null {
  const input = value.trim();
  let key = input;
  let algorithm: TotpAlgorithm = 'SHA-1';
  let digits = 6;
  let period = DEFAULT_TOTP_PERIOD;

  if (input.toLowerCase().startsWith('otpauth://')) {
    let uri: URL;
    try {
      uri = new URL(input);
    } catch {
      return null;
    }
    if (uri.host !== 'totp' || uri.username || uri.password || uri.hash) return null;
    const params = uri.searchParams;
    if (['secret', 'algorithm', 'digits', 'period'].some(name => params.getAll(name).length > 1)) return null;
    key = params.get('secret') ?? '';
    const requested = (params.get('algorithm') ?? 'SHA1').toUpperCase();
    if (requested === 'SHA256') algorithm = 'SHA-256';
    else if (requested === 'SHA512') algorithm = 'SHA-512';
    else if (requested !== 'SHA1') return null;

    const digitValue = params.get('digits') ?? '6';
    if (digitValue !== '6' && digitValue !== '8') return null;
    digits = Number(digitValue);

    const periodValue = params.get('period') ?? String(DEFAULT_TOTP_PERIOD);
    if (!/^[1-9][0-9]*$/.test(periodValue)) return null;
    period = Number(periodValue);
    if (!Number.isSafeInteger(period) || period > 3600) return null;
  }

  const normalizedKey = key.toUpperCase().replace(/[\s-]+/g, '');
  const secret = normalizedKey.replace(/=+$/, '');
  if (!/^[A-Z2-7]{16,}$/.test(secret)) return null;
  const paddingByRemainder: Record<number, number> = { 0: 0, 2: 6, 4: 4, 5: 3, 7: 1 };
  const expectedPadding = paddingByRemainder[secret.length % 8];
  if (expectedPadding === undefined) return null;
  const padding = normalizedKey.length - secret.length;
  if (padding && padding !== expectedPadding) return null;
  const unusedBits = secret.length * 5 % 8;
  if (BASE32.indexOf(secret.at(-1)!) & ((1 << unusedBits) - 1)) return null;
  const storedValue = algorithm === 'SHA-1' && digits === 6 && period === DEFAULT_TOTP_PERIOD ? secret : input;
  return { secret, algorithm, digits, period, storedValue };
}

export async function getVaultAuthenticatorCode(authenticator: VaultAuthenticator, now = Date.now()) {
  if (!Number.isFinite(now) || now < 0) throw new RangeError('Invalid authenticator time.');
  const { secret, algorithm, digits, period } = authenticator;
  const bytes = new Uint8Array(Math.floor(secret.length * 5 / 8));
  let bits = 0;
  let buffer = 0;
  let index = 0;
  for (const char of secret) {
    buffer = (buffer << 5) | BASE32.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes[index++] = (buffer >>> bits) & 255;
    }
  }

  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: algorithm }, false, ['sign']);
  } finally {
    bytes.fill(0);
  }
  const seconds = Math.floor(now / 1000);
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(Math.floor(seconds / period)));
  const signature = await crypto.subtle.sign('HMAC', key, counter);
  const digest = new DataView(signature);
  const offset = digest.getUint8(digest.byteLength - 1) & 15;
  const number = (digest.getUint32(offset) & 0x7fffffff) % 10 ** digits;
  return { code: String(number).padStart(digits, '0'), secondsRemaining: period - seconds % period };
}
