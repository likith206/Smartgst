import { beforeEach, describe, expect, it, vi } from 'vitest';

const capturedSql: Array<{ sql: string; params: unknown[] }> = [];
const mockDbState = {
  users: [] as any[],
  businesses: [] as any[],
  invoices: [] as any[],
};

function countPlaceholders(sql: string): number {
  let count = 0;
  let inSingleQuote = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'" && sql[i - 1] !== '\\') {
      inSingleQuote = !inSingleQuote;
      continue;
    }
    if (!inSingleQuote && ch === '?') count++;
  }
  return count;
}

const mockDb = {
  getFirstAsync: vi.fn(async (sql: string, params: unknown[] = []) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.startsWith('SELECT id FROM users WHERE LOWER(email) = ?')) {
      const email = String(params[0]).toLowerCase();
      return mockDbState.users.find((u) => u.email.toLowerCase() === email) ?? null;
    }
    if (q.startsWith('SELECT * FROM users WHERE id = ? OR LOWER(email) = ?')) {
      const [id, email] = params.map(String);
      return (
        mockDbState.users.find(
          (u) => u.id === id || u.email.toLowerCase() === email.toLowerCase()
        ) ?? null
      );
    }
    if (q.startsWith('SELECT * FROM users WHERE id = ?')) {
      return mockDbState.users.find((u) => u.id === params[0]) ?? null;
    }
    if (q.startsWith('SELECT id, email, owner_name, phone, created_at, updated_at FROM users WHERE id = ?')) {
      return mockDbState.users.find((u) => u.id === params[0]) ?? null;
    }
    if (q.startsWith('SELECT * FROM users WHERE LOWER(email) = ?')) {
      const email = String(params[0]).toLowerCase();
      return mockDbState.users.find((u) => u.email.toLowerCase() === email) ?? null;
    }
    if (q.startsWith('SELECT COUNT(*) as cnt FROM businesses WHERE user_id = ?')) {
      return {
        cnt: mockDbState.businesses.filter((b) => b.user_id === params[0]).length,
      };
    }
    if (q.includes('sync_status = \'pending\'')) {
      if (q.includes('FROM businesses WHERE id = ?')) {
        return {
          cnt: mockDbState.businesses.filter(
            (b) => b.id === params[0] && b.sync_status === 'pending'
          ).length,
        };
      }
      return { cnt: 0 };
    }
    if (q.startsWith('SELECT * FROM businesses WHERE id = ? AND user_id = ?')) {
      return (
        mockDbState.businesses.find(
          (b) => b.id === params[0] && b.user_id === params[1] && b.sync_status === 'pending'
        ) ?? null
      );
    }
    if (q.startsWith('SELECT sync_status, updated_at FROM invoices WHERE id = ?')) {
      return mockDbState.invoices.find((i) => i.id === params[0]) ?? null;
    }
    return null;
  }),
  getAllAsync: vi.fn(async (sql: string, params: unknown[] = []) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.startsWith("SELECT id FROM businesses WHERE user_id = ? AND sync_status = 'pending'")) {
      return mockDbState.businesses.filter(
        (b) => b.user_id === params[0] && b.sync_status === 'pending'
      );
    }
    return [];
  }),
  runAsync: vi.fn(async (sql: string, params: unknown[] = []) => {
    expect(params.length).toBe(countPlaceholders(sql));
    capturedSql.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.startsWith('INSERT INTO users')) {
      mockDbState.users.push({
        id: params[0],
        email: params[1],
        owner_name: params[2],
        phone: params[3],
        password_hash: params[4],
        created_at: params[5],
        updated_at: params[6],
      });
    } else if (q.startsWith('INSERT INTO businesses')) {
      mockDbState.businesses.push({
        id: params[0],
        user_id: params[1],
        business_name: params[2],
        sync_status: q.includes("'synced'") ? 'synced' : 'pending',
      });
    } else if (q.startsWith("UPDATE businesses SET sync_status = 'synced'")) {
      const biz = mockDbState.businesses.find((b) => b.id === params[0]);
      if (biz) biz.sync_status = 'synced';
    }
    return { changes: 1 };
  }),
};

const mockNetInfoFetch = vi.fn(async () => ({ isConnected: true }));

vi.mock('@react-native-community/netinfo', () => ({
  default: { fetch: mockNetInfoFetch },
}));

vi.mock('expo-crypto', () => ({
  randomUUID: vi.fn(() => `uuid-${Math.random().toString(36).slice(2, 10)}`),
  getRandomBytesAsync: vi.fn(async () => new Uint8Array(16).fill(7)),
  digestStringAsync: vi.fn(async () => 'legacy'),
  CryptoDigestAlgorithm: { SHA256: 'SHA256' },
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
}));

vi.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
    setItemAsync: vi.fn(async (k: string, v: string) => {
      store.set(k, v);
    }),
    getItemAsync: vi.fn(async (k: string) => store.get(k) ?? null),
    deleteItemAsync: vi.fn(async (k: string) => {
      store.delete(k);
    }),
  };
});

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => {}),
    removeItem: vi.fn(async () => {}),
  },
}));

vi.mock('../src/db/database', () => ({
  getDatabase: vi.fn(async () => mockDb),
  runInTransaction: vi.fn(async (fn: (db: typeof mockDb) => Promise<unknown>) => fn(mockDb)),
}));

const supabaseCalls: string[] = [];
let mockCloudUserId = 'cloud-user-1';
let mockCloudBusinesses: any[] = [];
let mockSignInError: any = null;
let mockSignUpResult: any = null;
let mockSupabaseEnabled = true;

const mockSupabaseClient = {
  auth: {
    signUp: vi.fn(async () => mockSignUpResult),
    signInWithPassword: vi.fn(async () => {
      if (mockSignInError) {
        return { data: { user: null, session: null }, error: mockSignInError };
      }
      return {
        data: {
          user: {
            id: mockCloudUserId,
            email: 'owner@shop.in',
            user_metadata: { owner_name: 'Rajesh', phone: '9876543210' },
          },
          session: { access_token: 'tok' },
        },
        error: null,
      };
    }),
    signOut: vi.fn(async () => ({ error: null })),
    getUser: vi.fn(async () => ({
      data: {
        user: {
          id: mockCloudUserId,
          email: 'owner@shop.in',
          user_metadata: { owner_name: 'Rajesh', phone: '9876543210' },
        },
      },
      error: null,
    })),
  },
  from: vi.fn((table: string) => {
    supabaseCalls.push(table);
    return {
      upsert: vi.fn(async () => ({ error: null })),
      delete: vi.fn(() => ({ eq: vi.fn(async () => ({ error: null })) })),
      select: vi.fn(() => ({
        eq: vi.fn((_col: string, _val: string) => ({
          maybeSingle: vi.fn(async () => ({
            data: {
              id: mockCloudUserId,
              email: 'owner@shop.in',
              owner_name: 'Rajesh',
              phone: '9876543210',
              updated_at: '2026-12-13T10:00:00.000Z',
            },
            error: null,
          })),
          order: vi.fn(async () => ({
            data: mockCloudBusinesses,
            error: null,
          })),
        })),
        in: vi.fn(async () => {
          if (table === 'invoices') {
            return {
              data: [
                {
                  id: 'inv-1',
                  business_id: 'biz-1',
                  customer_id: null,
                  invoice_number: 'INV-0001',
                  invoice_date: '2026-12-13',
                  due_date: null,
                  place_of_supply: 'Maharashtra',
                  place_of_supply_code: '27',
                  supply_type: 'intra_state',
                  customer_name: 'Walk-in',
                  subtotal: 100,
                  taxable_value: 100,
                  cgst_total: 9,
                  sgst_total: 9,
                  igst_total: 0,
                  total_tax: 18,
                  grand_total: 118,
                  round_off: 0,
                  final_amount: 118,
                  amount_paid: 118,
                  balance_due: 0,
                  sync_id: 'sync-inv-1',
                  created_at: '2026-12-13T10:00:00.000Z',
                  updated_at: '2026-12-13T10:00:00.000Z',
                },
              ],
              error: null,
            };
          }
          if (table === 'invoice_items') {
            return {
              data: [
                {
                  id: 'item-1',
                  invoice_id: 'inv-1',
                  product_id: null,
                  product_name: 'Widget',
                  hsn_sac_code: '8539',
                  quantity: 1,
                  unit: 'PCS',
                  unit_price: 100,
                  discount: 0,
                  discount_type: 'amount',
                  tax_mode: 'exclusive',
                  gst_rate: 18,
                  taxable_value: 100,
                  cgst_rate: 9,
                  sgst_rate: 9,
                  igst_rate: 0,
                  cgst_amount: 9,
                  sgst_amount: 9,
                  igst_amount: 0,
                  line_total: 118,
                },
              ],
              error: null,
            };
          }
          return { data: [], error: null };
        }),
      })),
    };
  }),
};

vi.mock('../src/services/supabaseClient', () => ({
  isSupabaseConfigured: vi.fn(() => mockSupabaseEnabled),
  getSupabaseClient: vi.fn(() => (mockSupabaseEnabled ? mockSupabaseClient : null)),
}));

describe('Multi-device auth and cloud sync', () => {
  beforeEach(() => {
    capturedSql.length = 0;
    supabaseCalls.length = 0;
    mockDbState.users = [];
    mockDbState.businesses = [];
    mockDbState.invoices = [];
    mockSignInError = null;
    mockSupabaseEnabled = true;
    mockCloudUserId = 'cloud-user-1';
    mockCloudBusinesses = [
      {
        id: 'biz-1',
        user_id: 'cloud-user-1',
        business_name: 'Shree Traders',
        owner_name: 'Rajesh',
        gstin: '27ABCDE1234F1Z5',
        address: 'Pune',
        state: 'Maharashtra',
        state_code: '27',
        phone: '9876543210',
        email: 'owner@shop.in',
        invoice_prefix: 'INV',
        next_invoice_number: 2,
        is_default: true,
        sync_id: 'sync-biz-1',
        created_at: '2026-12-13T10:00:00.000Z',
        updated_at: '2026-12-13T10:00:00.000Z',
      },
    ];
  });

  it('upserts public.users before pushing businesses in syncPendingData', async () => {
    mockDbState.users.push({
      id: 'cloud-user-1',
      email: 'owner@shop.in',
      owner_name: 'Rajesh',
      phone: '9876543210',
      created_at: '2026-12-13T10:00:00.000Z',
      updated_at: '2026-12-13T10:00:00.000Z',
    });
    mockDbState.businesses.push({
      id: 'biz-1',
      user_id: 'cloud-user-1',
      business_name: 'Shree Traders',
      owner_name: 'Rajesh',
      gstin: '',
      address: 'Pune',
      state: 'Maharashtra',
      state_code: '27',
      phone: '9876543210',
      email: 'owner@shop.in',
      invoice_prefix: 'INV',
      next_invoice_number: 1,
      is_default: 1,
      sync_id: 'sync-biz-1',
      sync_status: 'pending',
      created_at: '2026-12-13T10:00:00.000Z',
      updated_at: '2026-12-13T10:00:00.000Z',
    });

    const { syncPendingData } = await import('../src/services/syncService');
    const res = await syncPendingData('biz-1', 'cloud-user-1');

    expect(res.status).toBe('synced');
    expect(supabaseCalls[0]).toBe('users');
    expect(supabaseCalls[1]).toBe('businesses');
  });

  it('pulls businesses and invoices on Device 2 login when local SQLite is empty', async () => {
    const { loginUser } = await import('../src/db/repositories/authRepository');
    const user = await loginUser('owner@shop.in', 'Secret123!');

    expect(user.id).toBe('cloud-user-1');
    expect(mockDbState.users.length).toBe(1);
    expect(mockDbState.businesses.length).toBe(1);
    expect(capturedSql.some((c) => c.sql.startsWith('INSERT INTO businesses'))).toBe(true);
    expect(capturedSql.some((c) => c.sql.startsWith('INSERT INTO invoices'))).toBe(true);
    expect(capturedSql.some((c) => c.sql.startsWith('INSERT INTO invoice_items'))).toBe(true);
  });

  it('surfaces a clear message when email confirmation is pending on signIn', async () => {
    mockSignInError = { message: 'Email not confirmed', code: 'email_not_confirmed' };
    const { loginUser } = await import('../src/db/repositories/authRepository');

    await expect(loginUser('owner@shop.in', 'Secret123!')).rejects.toThrow(
      /Email not confirmed/i
    );
  });

  it('flags email_confirmation_required during registration when Supabase returns no session', async () => {
    mockSignUpResult = {
      data: {
        user: { id: 'cloud-user-2', identities: [{ id: 'ident-1' }] },
        session: null,
      },
      error: null,
    };
    const { registerUserAndBusiness } = await import(
      '../src/db/repositories/authRepository'
    );
    const res = await registerUserAndBusiness({
      email: 'new@shop.in',
      password: 'Password123',
      recoveryPin: '1234',
      ownerName: 'Anita',
      phone: '9876543210',
      businessName: 'Anita Mart',
      gstin: '',
      address: 'Mumbai',
      state: 'Maharashtra',
      stateCode: '27',
      businessPhone: '9876543210',
      businessEmail: 'new@shop.in',
      logoUri: null,
      invoicePrefix: 'INV',
    });

    expect(res.cloudStatus).toBe('email_confirmation_required');
    expect(res.cloudMessage).toMatch(/verification link/i);
  });

  it('reports offline-only mode clearly when Supabase credentials are absent', async () => {
    mockSupabaseEnabled = false;
    const { syncPendingData, OFFLINE_ONLY_SYNC_MESSAGE } = await import(
      '../src/services/syncService'
    );
    const res = await syncPendingData('biz-1', 'local-user-1');

    expect(res.status).toBe('local_only');
    expect(res.message).toBe(OFFLINE_ONLY_SYNC_MESSAGE);
    expect(res.message).not.toMatch(/Cloud sync ready/i);
  });
});
