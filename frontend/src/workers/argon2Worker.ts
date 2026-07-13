/// <reference lib="webworker" />
import { argon2idAsync } from '@noble/hashes/argon2.js';

type Argon2Profile = {
  memoryKib: number;
  iterations: number;
  parallelism: number;
};

type Argon2Message = {
  id: number;
  secret: string;
  saltBase64: string;
  profile: Argon2Profile;
  lengthBytes: number;
};

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

self.onmessage = async (event: MessageEvent<Argon2Message>) => {
  const { id, secret, saltBase64, profile, lengthBytes } = event.data;
  try {
    const salt = fromBase64(saltBase64);
    const bytes = await argon2idAsync(secret, salt, {
      t: profile.iterations,
      m: profile.memoryKib,
      p: profile.parallelism,
      dkLen: lengthBytes,
      maxmem: 2 ** 32 - 1,
      asyncTick: 10,
      version: 0x13,
    });

    self.postMessage({ id, ok: true, bytes: bytes.buffer }, [bytes.buffer]);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Argon2 worker failed';
    self.postMessage({ id, ok: false, error: message });
  }
};
