const SESSION_USER_KEY = 'smartgst_session_user_id';
const RECOVERY_HASH_PREFIX = 'smartgst_recovery_';
const RATE_LIMIT_PREFIX = 'smartgst_rl_';

const memoryStorage = new Map<string, string>();

function sanitizeKey(raw: string): string {
  return raw.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
}

function getBrowserStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Private browsing or blocked storage fallback
  }
  return null;
}

export async function setSecureItem(key: string, value: string): Promise<void> {
  const safeKey = sanitizeKey(key);
  const storage = getBrowserStorage();
  if (storage) {
    try {
      storage.setItem(safeKey, value);
      return;
    } catch {
      // Fallback to in-memory map if quota exceeded
    }
  }
  memoryStorage.set(safeKey, value);
}

export async function getSecureItem(key: string): Promise<string | null> {
  const safeKey = sanitizeKey(key);
  const storage = getBrowserStorage();
  if (storage) {
    try {
      return storage.getItem(safeKey);
    } catch {
      // Ignore storage access errors
    }
  }
  return memoryStorage.get(safeKey) ?? null;
}

export async function deleteSecureItem(key: string): Promise<void> {
  const safeKey = sanitizeKey(key);
  const storage = getBrowserStorage();
  if (storage) {
    try {
      storage.removeItem(safeKey);
    } catch {
      // Ignore storage access errors
    }
  }
  memoryStorage.delete(safeKey);
}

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

export async function getMigratedSecureSecret(key: string): Promise<string> {
  return (await getSecureItem(key)) ?? '';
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
