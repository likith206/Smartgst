import * as Crypto from 'expo-crypto';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

const PBKDF2_PREFIX = 'pbkdf2_sha256';
const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const KEY_LEN = 32;

export function generateId(): string {
  return Crypto.randomUUID();
}

export function constantTimeEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = await Crypto.getRandomBytesAsync(SALT_BYTES);
  const derived = await pbkdf2Async(sha256, password, salt, {
    c: PBKDF2_ITERATIONS,
    dkLen: KEY_LEN,
    asyncTick: 8,
  });
  return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(derived)}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string | null | undefined
): Promise<{ valid: boolean; needsRehash: boolean }> {
  if (!storedHash) {
    return { valid: false, needsRehash: false };
  }

  if (storedHash.startsWith(`${PBKDF2_PREFIX}$`)) {
    const parts = storedHash.split('$');
    if (parts.length !== 4) {
      return { valid: false, needsRehash: false };
    }
    const iterations = Number(parts[1]);
    const saltHex = parts[2];
    const expectedHex = parts[3];
    if (!Number.isFinite(iterations) || iterations < 10_000 || !saltHex || !expectedHex) {
      return { valid: false, needsRehash: false };
    }
    try {
      const derived = await pbkdf2Async(sha256, password, hexToBytes(saltHex), {
        c: iterations,
        dkLen: expectedHex.length / 2,
        asyncTick: 8,
      });
      const actualHex = bytesToHex(derived);
      return {
        valid: constantTimeEqual(actualHex, expectedHex),
        needsRehash: iterations < PBKDF2_ITERATIONS,
      };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  // Graceful migration path for legacy local accounts created before PBKDF2 upgrade
  const legacyDigest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `smartgst_salt_v1:${password}`
  );
  const valid = constantTimeEqual(legacyDigest, storedHash);
  return { valid, needsRehash: valid };
}
