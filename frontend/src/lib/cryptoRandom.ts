const UINT32_RANGE = 0x100000000;

function getSecureCrypto(): Crypto {
  const cryptoObject = globalThis.crypto;
  if (!cryptoObject || typeof cryptoObject.getRandomValues !== 'function') {
    throw new Error('Secure random source unavailable.');
  }
  return cryptoObject;
}

export function secureRandomInt(maxExclusive: number): number {
  if (!Number.isSafeInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > UINT32_RANGE) {
    throw new Error('Invalid secure random range.');
  }

  const limit = UINT32_RANGE - (UINT32_RANGE % maxExclusive);
  const bucket = new Uint32Array(1);
  const cryptoObject = getSecureCrypto();

  do {
    cryptoObject.getRandomValues(bucket);
  } while (bucket[0] >= limit);

  return bucket[0] % maxExclusive;
}

export function securePick(values: string): string;
export function securePick<T>(values: readonly T[]): T;
export function securePick<T>(values: readonly T[] | string): T | string {
  if (values.length <= 0) {
    throw new Error('Cannot pick from an empty collection.');
  }
  return values[secureRandomInt(values.length)] as T | string;
}

export function secureRandomString(length: number, alphabet: string): string {
  if (!Number.isSafeInteger(length) || length < 0) {
    throw new Error('Invalid secure random string length.');
  }
  if (!alphabet) {
    throw new Error('Secure random string alphabet is required.');
  }

  let output = '';
  for (let index = 0; index < length; index += 1) {
    output += securePick(alphabet);
  }
  return output;
}

export function secureShuffle<T>(items: readonly T[]): T[] {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = secureRandomInt(index + 1);
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

export function secureRandomHex(byteLength: number): string {
  if (!Number.isSafeInteger(byteLength) || byteLength <= 0) {
    throw new Error('Invalid secure random byte length.');
  }

  const bytes = new Uint8Array(byteLength);
  getSecureCrypto().getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function secureRandomId(prefix = 'id'): string {
  const safePrefix = String(prefix || 'id').replace(/[^a-zA-Z0-9_-]/g, '') || 'id';
  return `${safePrefix}-${Date.now().toString(36)}-${secureRandomHex(8)}`;
}
