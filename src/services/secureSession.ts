import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

const SESSION_USER_KEY = 'smartgst_session_user_id';
const RECOVERY_HASH_PREFIX = 'smartgst_recovery_';
const RATE_LIMIT_PREFIX = 'smartgst_rl_';
const CHUNK_SIZE = 1800;

const webMemoryStorage = new Map<string, string>();
const knownChunkedKeys = new Set<string>();

function sanitizeSecureKey(raw: string): string {
  // SecureStore keys only permit [A-Za-z0-9._-]
  return raw.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
}

const SECURE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

async function deleteChunkParts(safeKey: string): Promise<void> {
  const chunkCountStr = await SecureStore.getItemAsync(`${safeKey}__chunks`);
  if (chunkCountStr) {
    const count = Number(chunkCountStr);
    const deletes: Promise<void>[] = [
      SecureStore.deleteItemAsync(`${safeKey}__chunks`),
    ];
    if (Number.isInteger(count) && count > 0 && count <= 64) {
      for (let idx = 0; idx < count; idx++) {
        deletes.push(SecureStore.deleteItemAsync(`${safeKey}__c${idx}`));
      }
    }
    await Promise.all(deletes);
  }
  knownChunkedKeys.delete(safeKey);
}

export async function setSecureItem(key: string, value: string): Promise<void> {
  const safeKey = sanitizeSecureKey(key);
  if (Platform.OS === 'web') {
    webMemoryStorage.set(safeKey, value);
    return;
  }

  if (value.length <= CHUNK_SIZE) {
    await SecureStore.setItemAsync(safeKey, value, SECURE_OPTIONS);
    if (knownChunkedKeys.has(safeKey)) {
      await deleteChunkParts(safeKey);
    }
    return;
  }

  if (knownChunkedKeys.has(safeKey)) {
    await deleteChunkParts(safeKey);
  }

  const chunks: string[] = [];
  for (let i = 0; i < value.length; i += CHUNK_SIZE) {
    chunks.push(value.slice(i, i + CHUNK_SIZE));
  }
  knownChunkedKeys.add(safeKey);
  await Promise.all([
    SecureStore.deleteItemAsync(safeKey),
    SecureStore.setItemAsync(
      `${safeKey}__chunks`,
      String(chunks.length),
      SECURE_OPTIONS
    ),
    ...chunks.map((chunk, idx) =>
      SecureStore.setItemAsync(`${safeKey}__c${idx}`, chunk, SECURE_OPTIONS)
    ),
  ]);
}

export async function getSecureItem(key: string): Promise<string | null> {
  const safeKey = sanitizeSecureKey(key);
  if (Platform.OS === 'web') {
    return webMemoryStorage.get(safeKey) ?? null;
  }

  const direct = await SecureStore.getItemAsync(safeKey);
  if (direct !== null) {
    return direct;
  }

  const chunkCountStr = await SecureStore.getItemAsync(`${safeKey}__chunks`);
  if (chunkCountStr) {
    knownChunkedKeys.add(safeKey);
    const count = Number(chunkCountStr);
    if (!Number.isInteger(count) || count <= 0 || count > 64) {
      return null;
    }
    const parts = await Promise.all(
      Array.from({ length: count }, (_, idx) =>
        SecureStore.getItemAsync(`${safeKey}__c${idx}`)
      )
    );
    if (parts.some((p) => p === null)) {
      return null;
    }
    return parts.join('');
  }

  return null;
}

export async function deleteSecureItem(key: string): Promise<void> {
  const safeKey = sanitizeSecureKey(key);
  if (Platform.OS === 'web') {
    webMemoryStorage.delete(safeKey);
    return;
  }

  await Promise.all([
    SecureStore.deleteItemAsync(safeKey),
    deleteChunkParts(safeKey),
  ]);
}

/**
 * Storage adapter for Supabase Auth so JWTs and refresh tokens are persisted in
 * encrypted SecureStore instead of plaintext AsyncStorage / localStorage.
 */
export const SecureSupabaseStorageAdapter = {
  getItem: (key: string) => getSecureItem(key),
  setItem: (key: string, value: string) => setSecureItem(key, value),
  removeItem: (key: string) => deleteSecureItem(key),
};

export async function saveSessionUserId(userId: string | null): Promise<void> {
  if (userId) {
    await setSecureItem(SESSION_USER_KEY, userId);
  } else {
    await deleteSecureItem(SESSION_USER_KEY);
  }
}

export async function loadSessionUserId(): Promise<string | null> {
  return getSecureItem(SESSION_USER_KEY);
}

/**
 * Migrates a secret key once from legacy plaintext AsyncStorage into SecureStore.
 */
export async function getMigratedSecureSecret(key: string): Promise<string> {
  const secureVal = await getSecureItem(key);
  if (secureVal) return secureVal;

  try {
    const legacyVal = await AsyncStorage.getItem(key);
    if (legacyVal) {
      await setSecureItem(key, legacyVal);
      await AsyncStorage.removeItem(key);
      return legacyVal;
    }
  } catch {
    // Ignore storage migration errors
  }
  return '';
}

export async function setRecoveryHash(
  email: string,
  hash: string
): Promise<void> {
  await setSecureItem(`${RECOVERY_HASH_PREFIX}${email.trim().toLowerCase()}`, hash);
}

export async function getRecoveryHash(email: string): Promise<string | null> {
  return getSecureItem(`${RECOVERY_HASH_PREFIX}${email.trim().toLowerCase()}`);
}

interface RateLimitState {
  failures: number;
  lockedUntil: number;
}

export async function checkAuthRateLimit(scopeKey: string): Promise<void> {
  const raw = await getSecureItem(`${RATE_LIMIT_PREFIX}${scopeKey.toLowerCase()}`);
  if (!raw) return;
  try {
    const state = JSON.parse(raw) as RateLimitState;
    const now = Date.now();
    if (state.lockedUntil && state.lockedUntil > now) {
      const waitSec = Math.ceil((state.lockedUntil - now) / 1000);
      throw new Error(
        `Too many failed attempts. Please wait ${waitSec} second(s) before trying again.`
      );
    }
  } catch (err: any) {
    if (err?.message?.includes('Too many failed attempts')) {
      throw err;
    }
  }
}

export async function recordAuthFailure(scopeKey: string): Promise<void> {
  const k = `${RATE_LIMIT_PREFIX}${scopeKey.toLowerCase()}`;
  let failures = 1;
  try {
    const raw = await getSecureItem(k);
    if (raw) {
      const prev = JSON.parse(raw) as RateLimitState;
      failures = (prev.failures || 0) + 1;
    }
  } catch {
    failures = 1;
  }

  let lockMs = 0;
  if (failures >= 10) lockMs = 5 * 60 * 1000;
  else if (failures >= 8) lockMs = 2 * 60 * 1000;
  else if (failures >= 5) lockMs = 30 * 1000;

  const state: RateLimitState = {
    failures,
    lockedUntil: lockMs > 0 ? Date.now() + lockMs : 0,
  };
  await setSecureItem(k, JSON.stringify(state));
}

export async function clearAuthFailures(scopeKey: string): Promise<void> {
  await deleteSecureItem(`${RATE_LIMIT_PREFIX}${scopeKey.toLowerCase()}`);
}
