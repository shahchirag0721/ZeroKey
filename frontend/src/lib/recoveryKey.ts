import { secureRandomString } from './cryptoRandom.ts';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const GENERATED_KEY = /^(?:[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}-){3}[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

export function isGeneratedRecoveryKey(value: string): boolean {
  return GENERATED_KEY.test(value);
}

export function normalizeRecoveryKeyInput(value: string): string {
  const key = value.trim();
  const upper = key.toUpperCase();
  // Generated keys use uppercase ASCII. Other historical formats keep their existing bytes.
  return /^[a-z2-9-]+$/i.test(key) && isGeneratedRecoveryKey(upper) ? upper : key;
}

export function generateRecoveryKey(): string {
  return Array.from({ length: 4 }, () => secureRandomString(6, ALPHABET)).join('-');
}
