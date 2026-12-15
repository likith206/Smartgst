import NetInfo from '@react-native-community/netinfo';
import type { SupabaseClient, User as SupabaseAuthUser } from '@supabase/supabase-js';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getDatabase, runInTransaction } from '../db/database';
import type { Business, UserProfile } from '../types/models';
import { nowISO } from '../utils/dateUtils';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';

export interface SyncResult {
  syncedCount: number;
  pendingCount: number;
  status: 'synced' | 'offline' | 'local_only' | 'error';
  message: string;
}

export interface PullResult {
  pulledBusinesses: number;
  pulledRecords: number;
  status: 'synced' | 'offline' | 'local_only' | 'error';
  message: string;
}

export const OFFLINE_ONLY_SYNC_MESSAGE =
  'Offline-only mode: Cloud sync is not configured in this build.';

export const CLOUD_SESSION_PAUSED_MESSAGE =
  'Cloud Sync Paused: Sign in again after email verification to sync across devices.';

let isSyncRunning = false;
let isPullRunning = false;

export async function checkCloudSessionActive(userId: string): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase || !isSupabaseConfigured()) {
    return false;
  }
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.user) {
      return false;
    }
    return data.session.user.id === userId;
  } catch {
    return false;
  }
}

export async function getPendingSyncCount(businessId: string): Promise<number> {
  const db = await getDatabase();
  const tables = [
    'customers',
    'products',
    'invoices',
    'payments',
    'inventory_transactions',
    'khata_entries',
  ];
  let total = 0;

  const bizRow = await db.getFirstAsync<{ cnt: number }>(
    "SELECT COUNT(*) as cnt FROM businesses WHERE id = ? AND sync_status = 'pending'",
    [businessId]
  );
  total += bizRow?.cnt ?? 0;

  for (const t of ['business_settings', 'gst_settings', ...tables]) {
    const r = await db.getFirstAsync<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM ${t} WHERE business_id = ? AND sync_status = 'pending'`,
      [businessId]
    );
    total += r?.cnt ?? 0;
  }
  return total;
}

/**
 * Ensures a matching row exists in public.users for the authenticated Supabase user
 * so foreign keys (businesses.user_id -> public.users.id) succeed during sync.
 */
export async function ensureCloudUserProfile(
  userId: string,
  clientOverride?: SupabaseClient,
  authUserOverride?: SupabaseAuthUser
): Promise<{ ok: boolean; error?: string }> {
  const supabase = clientOverride ?? getSupabaseClient();
  if (!supabase || !isSupabaseConfigured()) {
    return { ok: false, error: OFFLINE_ONLY_SYNC_MESSAGE };
  }

  try {
    let authUser = authUserOverride;
    if (!authUser) {
      const { data: authData, error: authErr } = await supabase.auth.getUser();
      if (authErr || !authData.user || authData.user.id !== userId) {
        return { ok: false, error: 'Active cloud session not found.' };
      }
      authUser = authData.user;
    } else if (authUser.id !== userId) {
      return { ok: false, error: 'Active cloud session not found.' };
    }

    const db = await getDatabase();
    const localUser = await db.getFirstAsync<{
      id: string;
      email: string;
      owner_name: string;
      phone: string;
      created_at: string;
      updated_at: string;
    }>('SELECT id, email, owner_name, phone, created_at, updated_at FROM users WHERE id = ?', [
      userId,
    ]);

    const now = nowISO();
    const email = (localUser?.email || authUser.email || '').trim().toLowerCase();
    if (!email) {
      return { ok: false, error: 'Authenticated user has no email address.' };
    }

    const ownerName =
      (localUser?.owner_name && localUser.owner_name !== 'Business Owner'
        ? localUser.owner_name
        : (authUser.user_metadata?.owner_name as string) || localUser?.owner_name) ||
      'Business Owner';
    const phone =
      localUser?.phone ||
      (authUser.user_metadata?.phone as string) ||
      '';

    const { error } = await supabase.from('users').upsert(
      {
        id: userId,
        email,
        owner_name: ownerName.trim(),
        phone: phone.trim(),
        created_at: localUser?.created_at || now,
        updated_at: localUser?.updated_at || now,
      },
      { onConflict: 'id' }
    );

    if (error) {
      // Handle existing row or email uniqueness conflict cleanly without blocking business sync
      const { data: existingById } = await supabase
        .from('users')
        .select('id')
        .eq('id', userId)
        .maybeSingle();
      if (existingById) {
        await supabase
          .from('users')
          .update({
            owner_name: ownerName.trim(),
            phone: phone.trim(),
            updated_at: localUser?.updated_at || now,
          })
          .eq('id', userId);
        return { ok: true };
      }

      const msg = (error.message || '').toLowerCase();
      if (error.code === '23505' || msg.includes('duplicate') || msg.includes('unique')) {
        // Fallback insert with distinct placeholder email if another legacy row claimed that email
        const fallbackRes = await supabase.from('users').upsert(
          {
            id: userId,
            email: `${userId}+${email}`,
            owner_name: ownerName.trim(),
            phone: phone.trim(),
            created_at: localUser?.created_at || now,
            updated_at: localUser?.updated_at || now,
          },
          { onConflict: 'id' }
        );
        if (!fallbackRes.error) {
          return { ok: true };
        }
      }
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Unable to sync user profile.' };
  }
}

/**
 * Fast initial cloud push immediately after account + business registration.
 * Avoids scanning unrelated SQLite tables so registration stays under 1-2s.
 */
export async function pushInitialRegistrationData(params: {
  user: UserProfile;
  business: Business;
  settingsId: string;
  gstSettingsId: string;
  clientOverride?: SupabaseClient;
  authUserOverride?: SupabaseAuthUser;
}): Promise<SyncResult> {
  const { user, business, settingsId, gstSettingsId } = params;
  const supabase = params.clientOverride ?? getSupabaseClient();
  if (!supabase || !isSupabaseConfigured()) {
    return {
      syncedCount: 0,
      pendingCount: 3,
      status: 'local_only',
      message: OFFLINE_ONLY_SYNC_MESSAGE,
    };
  }

  try {
    const userEnsure = await ensureCloudUserProfile(
      user.id,
      supabase,
      params.authUserOverride
    );
    if (!userEnsure.ok) {
      return {
        syncedCount: 0,
        pendingCount: 3,
        status: 'error',
        message: userEnsure.error || 'Unable to sync user profile.',
      };
    }

    const { error: bizErr } = await supabase.from('businesses').upsert(
      {
        id: business.id,
        user_id: user.id,
        business_name: business.businessName,
        owner_name: business.ownerName,
        gstin: business.gstin,
        address: business.address,
        state: business.state,
        state_code: business.stateCode,
        phone: business.phone,
        email: business.email,
        invoice_prefix: business.invoicePrefix,
        next_invoice_number: business.nextInvoiceNumber,
        is_default: business.isDefault,
        sync_id: business.syncId,
        created_at: business.createdAt,
        updated_at: business.updatedAt,
      },
      { onConflict: 'sync_id' }
    );

    if (bizErr) {
      return {
        syncedCount: 0,
        pendingCount: 3,
        status: 'error',
        message: bizErr.message || 'Unable to sync business profile.',
      };
    }

    const [bsRes, gsRes] = await Promise.all([
      supabase.from('business_settings').upsert(
        {
          id: settingsId,
          business_id: business.id,
          invoice_template: 'classic',
          updated_at: business.updatedAt,
        },
        { onConflict: 'business_id' }
      ),
      supabase.from('gst_settings').upsert(
        {
          id: gstSettingsId,
          business_id: business.id,
          enabled_rates: [0, 5, 12, 18, 28],
          allow_custom_rates: true,
          max_custom_rate: 100,
          default_tax_mode: 'exclusive',
          enable_round_off: true,
          updated_at: business.updatedAt,
        },
        { onConflict: 'business_id' }
      ),
    ]);

    await runInTransaction(async (db) => {
      await db.runAsync("UPDATE businesses SET sync_status = 'synced' WHERE id = ?", [
        business.id,
      ]);
      if (!bsRes.error) {
        await db.runAsync(
          "UPDATE business_settings SET sync_status = 'synced' WHERE id = ?",
          [settingsId]
        );
      }
      if (!gsRes.error) {
        await db.runAsync(
          "UPDATE gst_settings SET sync_status = 'synced' WHERE id = ?",
          [gstSettingsId]
        );
      }
    });

    const failedSettings = (bsRes.error ? 1 : 0) + (gsRes.error ? 1 : 0);
    return {
      syncedCount: 3 - failedSettings,
      pendingCount: failedSettings,
      status: failedSettings > 0 ? 'error' : 'synced',
      message:
        failedSettings > 0
          ? 'Business synced; settings will retry in background.'
          : 'Account synced to cloud.',
    };
  } catch {
    return {
      syncedCount: 0,
      pendingCount: 3,
      status: 'error',
      message: 'Cloud sync will retry automatically.',
    };
  }
}

export async function syncPendingData(
  businessId: string,
  userId: string
): Promise<SyncResult> {
  if (isSyncRunning) {
    const pendingCount = await getPendingSyncCount(businessId);
    return {
      syncedCount: 0,
      pendingCount,
      status: 'local_only',
      message: 'Sync already in progress.',
    };
  }

  const net = await NetInfo.fetch();
  if (!net.isConnected) {
    const pendingCount = await getPendingSyncCount(businessId);
    return {
      syncedCount: 0,
      pendingCount,
      status: 'offline',
      message: 'Offline mode: changes saved safely to local SQLite.',
    };
  }

  const supabase = getSupabaseClient();
  if (!supabase || !isSupabaseConfigured()) {
    const pendingCount = await getPendingSyncCount(businessId);
    return {
      syncedCount: 0,
      pendingCount,
      status: 'local_only',
      message: OFFLINE_ONLY_SYNC_MESSAGE,
    };
  }

  isSyncRunning = true;
  let syncedCount = 0;

  try {
    const db = await getDatabase();
    const { data: authData } = await supabase.auth.getUser();
    if (!authData.user) {
      const pendingCount = await getPendingSyncCount(businessId);
      return {
        syncedCount: 0,
        pendingCount,
        status: 'local_only',
        message: CLOUD_SESSION_PAUSED_MESSAGE,
      };
    }

    const cloudUserId = authData.user.id;
    if (cloudUserId !== userId) {
      const pendingCount = await getPendingSyncCount(businessId);
      return {
        syncedCount: 0,
        pendingCount,
        status: 'error',
        message: 'Cloud session mismatch. Please sign out and log back in.',
      };
    }

    const initialPending = await getPendingSyncCount(businessId);
    if (initialPending === 0) {
      return {
        syncedCount: 0,
        pendingCount: 0,
        status: 'synced',
        message: 'All records are up to date.',
      };
    }

    // 0. Ensure public.users row exists before pushing businesses (FK requirement)
    const userEnsure = await ensureCloudUserProfile(cloudUserId, supabase, authData.user);
    if (!userEnsure.ok) {
      return {
        syncedCount: 0,
        pendingCount: initialPending,
        status: 'error',
        message: 'Cloud user profile sync failed; please check your connection and try again.',
      };
    }

    let failedCount = 0;

    // 1. Sync business
    const biz = await db.getFirstAsync<any>(
      "SELECT * FROM businesses WHERE id = ? AND user_id = ? AND sync_status = 'pending'",
      [businessId, cloudUserId]
    );
    if (biz) {
      const { error } = await supabase.from('businesses').upsert(
        {
          id: biz.id,
          user_id: cloudUserId,
          business_name: biz.business_name,
          owner_name: biz.owner_name,
          gstin: biz.gstin,
          address: biz.address,
          state: biz.state,
          state_code: biz.state_code,
          phone: biz.phone,
          email: biz.email,
          invoice_prefix: biz.invoice_prefix,
          next_invoice_number: biz.next_invoice_number,
          is_default: biz.is_default === 1,
          sync_id: biz.sync_id,
          created_at: biz.created_at,
          updated_at: biz.updated_at,
        },
        { onConflict: 'sync_id' }
      );
      if (!error) {
        await db.runAsync("UPDATE businesses SET sync_status = 'synced' WHERE id = ?", [
          biz.id,
        ]);
        syncedCount += 1;
      } else {
        failedCount += 1;
      }
    }

    // 1b. Sync business_settings & gst_settings
    const bizSettings = await db.getFirstAsync<any>(
      "SELECT * FROM business_settings WHERE business_id = ? AND sync_status = 'pending'",
      [businessId]
    );
    if (bizSettings) {
      const { error } = await supabase.from('business_settings').upsert(
        {
          id: bizSettings.id,
          business_id: bizSettings.business_id,
          invoice_template: bizSettings.invoice_template,
          bank_name: bizSettings.bank_name,
          account_number: bizSettings.account_number,
          ifsc_code: bizSettings.ifsc_code,
          upi_id: bizSettings.upi_id,
          default_payment_terms: bizSettings.default_payment_terms,
          terms_and_conditions: bizSettings.terms_and_conditions,
          updated_at: bizSettings.updated_at,
        },
        { onConflict: 'business_id' }
      );
      if (!error) {
        await db.runAsync(
          "UPDATE business_settings SET sync_status = 'synced' WHERE id = ?",
          [bizSettings.id]
        );
        syncedCount += 1;
      } else {
        failedCount += 1;
      }
    }

    const gstSettings = await db.getFirstAsync<any>(
      "SELECT * FROM gst_settings WHERE business_id = ? AND sync_status = 'pending'",
      [businessId]
    );
    if (gstSettings) {
      let parsedRates: number[] = [0, 5, 12, 18, 28];
      try {
        parsedRates = JSON.parse(gstSettings.enabled_rates);
      } catch {
        parsedRates = [0, 5, 12, 18, 28];
      }
      const { error } = await supabase.from('gst_settings').upsert(
        {
          id: gstSettings.id,
          business_id: gstSettings.business_id,
          enabled_rates: parsedRates,
          allow_custom_rates: gstSettings.allow_custom_rates === 1,
          max_custom_rate: gstSettings.max_custom_rate,
          default_tax_mode: gstSettings.default_tax_mode,
          enable_round_off: gstSettings.enable_round_off === 1,
          updated_at: gstSettings.updated_at,
        },
        { onConflict: 'business_id' }
      );
      if (!error) {
        await db.runAsync(
          "UPDATE gst_settings SET sync_status = 'synced' WHERE id = ?",
          [gstSettings.id]
        );
        syncedCount += 1;
      } else {
        failedCount += 1;
      }
    }

    // 2. Sync customers (idempotent on sync_id)
    const customers = await db.getAllAsync<any>(
      "SELECT * FROM customers WHERE business_id = ? AND sync_status = 'pending'",
      [businessId]
    );
    for (const c of customers) {
      const { error } = await supabase.from('customers').upsert(
        {
          id: c.id,
          business_id: c.business_id,
          name: c.name,
          gstin: c.gstin,
          billing_address: c.billing_address,
          state: c.state,
          state_code: c.state_code,
          phone: c.phone,
          email: c.email,
          sync_id: c.sync_id,
          deleted_at: c.deleted_at,
          created_at: c.created_at,
          updated_at: c.updated_at,
        },
        { onConflict: 'sync_id' }
      );
      if (!error) {
        await db.runAsync("UPDATE customers SET sync_status = 'synced' WHERE id = ?", [
          c.id,
        ]);
        syncedCount += 1;
      } else {
        failedCount += 1;
      }
    }

    // 3. Sync products (idempotent on sync_id)
    const products = await db.getAllAsync<any>(
      "SELECT * FROM products WHERE business_id = ? AND sync_status = 'pending'",
      [businessId]
    );
    for (const p of products) {
      const { error } = await supabase.from('products').upsert(
        {
          id: p.id,
          business_id: p.business_id,
          name: p.name,
          product_code: p.product_code,
          hsn_code: p.hsn_code,
          gst_rate: p.gst_rate,
          purchase_price: p.purchase_price,
          selling_price: p.selling_price,
          stock_quantity: p.stock_quantity,
          low_stock_threshold: p.low_stock_threshold,
          unit: p.unit,
          tax_mode: p.tax_mode,
          sync_id: p.sync_id,
          deleted_at: p.deleted_at,
          created_at: p.created_at,
          updated_at: p.updated_at,
        },
        { onConflict: 'sync_id' }
      );
      if (!error) {
        await db.runAsync("UPDATE products SET sync_status = 'synced' WHERE id = ?", [
          p.id,
        ]);
        syncedCount += 1;
      } else {
        failedCount += 1;
      }
    }

    // 4. Sync invoices + items (idempotent on sync_id to prevent duplicate invoices)
    const invoices = await db.getAllAsync<any>(
      "SELECT * FROM invoices WHERE business_id = ? AND sync_status = 'pending'",
      [businessId]
    );
    for (const inv of invoices) {
      const { error } = await supabase.from('invoices').upsert(
        {
          id: inv.id,
          business_id: inv.business_id,
          customer_id: inv.customer_id,
          invoice_number: inv.invoice_number,
          invoice_date: inv.invoice_date,
          due_date: inv.due_date,
          place_of_supply: inv.place_of_supply,
          place_of_supply_code: inv.place_of_supply_code,
          supply_type: inv.supply_type,
          customer_name: inv.customer_name,
          customer_gstin: inv.customer_gstin,
          customer_pan: inv.customer_pan || '',
          customer_address: inv.customer_address,
          customer_phone: inv.customer_phone,
          consignee_same_as_buyer: inv.consignee_same_as_buyer !== 0,
          consignee_name: inv.consignee_name || '',
          consignee_address: inv.consignee_address || '',
          consignee_phone: inv.consignee_phone || '',
          consignee_gstin: inv.consignee_gstin || '',
          consignee_state: inv.consignee_state || '',
          consignee_state_code: inv.consignee_state_code || '',
          delivery_mode: inv.delivery_mode,
          vehicle_number: inv.vehicle_number,
          eway_bill_number: inv.eway_bill_number,
          payment_mode: inv.payment_mode,
          payment_status: inv.payment_status,
          subtotal: inv.subtotal,
          total_discount: inv.total_discount,
          taxable_value: inv.taxable_value,
          cgst_total: inv.cgst_total,
          sgst_total: inv.sgst_total,
          igst_total: inv.igst_total,
          total_tax: inv.total_tax,
          grand_total: inv.grand_total,
          round_off: inv.round_off,
          final_amount: inv.final_amount,
          amount_paid: inv.amount_paid,
          balance_due: inv.balance_due,
          notes: inv.notes,
          is_cancelled: inv.is_cancelled === 1,
          cancel_reason: inv.cancel_reason,
          sync_id: inv.sync_id,
          created_at: inv.created_at,
          updated_at: inv.updated_at,
        },
        { onConflict: 'sync_id' }
      );

      if (!error) {
        const items = await db.getAllAsync<any>(
          'SELECT * FROM invoice_items WHERE invoice_id = ?',
          [inv.id]
        );
        const { error: delErr } = await supabase
          .from('invoice_items')
          .delete()
          .eq('invoice_id', inv.id);
        let itemsErr = delErr;
        if (!itemsErr && items.length > 0) {
          const resItems = await supabase
            .from('invoice_items')
            .upsert(items, { onConflict: 'id' });
          itemsErr = resItems.error;
        }
        if (!itemsErr) {
          await db.runAsync("UPDATE invoices SET sync_status = 'synced' WHERE id = ?", [
            inv.id,
          ]);
          syncedCount += 1;
        } else {
          failedCount += 1;
        }
      } else {
        failedCount += 1;
      }
    }

    // 5. Sync payments
    const payments = await db.getAllAsync<any>(
      "SELECT * FROM payments WHERE business_id = ? AND sync_status = 'pending'",
      [businessId]
    );
    for (const pay of payments) {
      const { error } = await supabase.from('payments').upsert(
        {
          id: pay.id,
          business_id: pay.business_id,
          invoice_id: pay.invoice_id,
          customer_id: pay.customer_id,
          amount: pay.amount,
          payment_mode: pay.payment_mode,
          payment_date: pay.payment_date,
          reference_number: pay.reference_number,
          notes: pay.notes,
          sync_id: pay.sync_id,
          created_at: pay.created_at,
        },
        { onConflict: 'sync_id' }
      );
      if (!error) {
        await db.runAsync("UPDATE payments SET sync_status = 'synced' WHERE id = ?", [
          pay.id,
        ]);
        syncedCount += 1;
      } else {
        failedCount += 1;
      }
    }

    // 6. Sync Khata entries
    const khataRows = await db.getAllAsync<any>(
      "SELECT * FROM khata_entries WHERE business_id = ? AND sync_status = 'pending'",
      [businessId]
    );
    for (const k of khataRows) {
      const { error } = await supabase.from('khata_entries').upsert(
        {
          id: k.id,
          business_id: k.business_id,
          customer_id: k.customer_id,
          party_name: k.party_name,
          party_phone: k.party_phone,
          party_address: k.party_address || '',
          entry_type: k.entry_type,
          product_id: k.product_id,
          product_name: k.product_name || '',
          quantity: k.quantity ?? 1,
          unit: k.unit || 'PCS',
          rate: k.rate ?? 0,
          amount: k.amount,
          entry_date: k.entry_date,
          payment_mode: k.payment_mode,
          notes: k.notes,
          invoice_id: k.invoice_id,
          sync_id: k.sync_id,
          created_at: k.created_at,
          updated_at: k.updated_at,
        },
        { onConflict: 'sync_id' }
      );
      if (!error) {
        await db.runAsync("UPDATE khata_entries SET sync_status = 'synced' WHERE id = ?", [
          k.id,
        ]);
        syncedCount += 1;
      } else {
        failedCount += 1;
      }
    }

    // 7. Sync inventory_transactions
    const invTxs = await db.getAllAsync<any>(
      "SELECT * FROM inventory_transactions WHERE business_id = ? AND sync_status = 'pending'",
      [businessId]
    );
    for (const tx of invTxs) {
      const { error } = await supabase.from('inventory_transactions').upsert(
        {
          id: tx.id,
          business_id: tx.business_id,
          product_id: tx.product_id,
          invoice_id: tx.invoice_id,
          transaction_type: tx.transaction_type,
          quantity_change: tx.quantity_change,
          balance_after: tx.balance_after,
          notes: tx.notes,
          sync_id: tx.sync_id,
          created_at: tx.created_at,
        },
        { onConflict: 'sync_id' }
      );
      if (!error) {
        await db.runAsync(
          "UPDATE inventory_transactions SET sync_status = 'synced' WHERE id = ?",
          [tx.id]
        );
        syncedCount += 1;
      } else {
        failedCount += 1;
      }
    }

    const pendingCount = await getPendingSyncCount(businessId);
    return {
      syncedCount,
      pendingCount,
      status: failedCount > 0 ? 'error' : 'synced',
      message:
        failedCount > 0
          ? `Synced ${syncedCount} record(s); ${failedCount} record(s) failed and remain pending.`
          : syncedCount > 0
            ? `Synced ${syncedCount} record(s) to cloud.`
            : 'All records are up to date.',
    };
  } catch {
    const pendingCount = await getPendingSyncCount(businessId);
    return {
      syncedCount,
      pendingCount,
      status: 'error',
      message: 'Cloud sync encountered an error; data remains safe offline.',
    };
  } finally {
    isSyncRunning = false;
  }
}

async function upsertWorkspaceRowsInTx(
  db: SQLiteDatabase,
  userId: string,
  cloudUser: any | null,
  cloudBusinesses: any[],
  bizSettingsRows: any[],
  gstSettingsRows: any[]
): Promise<number> {
  let changes = 0;

  if (cloudUser) {
    const localUser = await db.getFirstAsync<{ updated_at: string; owner_name: string }>(
      'SELECT updated_at, owner_name FROM users WHERE id = ?',
      [userId]
    );
    if (
      localUser &&
      (localUser.owner_name === 'Business Owner' ||
        (cloudUser.updated_at && cloudUser.updated_at >= localUser.updated_at))
    ) {
      await db.runAsync(
        'UPDATE users SET owner_name = ?, phone = ?, updated_at = ? WHERE id = ?',
        [
          cloudUser.owner_name || localUser.owner_name,
          cloudUser.phone ?? '',
          cloudUser.updated_at || nowISO(),
          userId,
        ]
      );
    }
  }

  for (const b of cloudBusinesses) {
    const res = await db.runAsync(
      `INSERT INTO businesses (
        id, user_id, business_name, owner_name, gstin, address, state, state_code,
        phone, email, logo_uri, signature_uri, invoice_prefix, next_invoice_number,
        is_default, sync_id, sync_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced', ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        business_name = excluded.business_name,
        owner_name = excluded.owner_name,
        gstin = excluded.gstin,
        address = excluded.address,
        state = excluded.state,
        state_code = excluded.state_code,
        phone = excluded.phone,
        email = excluded.email,
        logo_uri = COALESCE(NULLIF(excluded.logo_uri, ''), businesses.logo_uri),
        signature_uri = COALESCE(NULLIF(excluded.signature_uri, ''), businesses.signature_uri),
        invoice_prefix = excluded.invoice_prefix,
        next_invoice_number = CASE
          WHEN excluded.next_invoice_number > businesses.next_invoice_number
          THEN excluded.next_invoice_number
          ELSE businesses.next_invoice_number
        END,
        is_default = excluded.is_default,
        sync_status = 'synced',
        updated_at = excluded.updated_at
      WHERE businesses.sync_status != 'pending' OR excluded.updated_at > businesses.updated_at`,
      [
        b.id,
        b.user_id,
        b.business_name,
        b.owner_name,
        b.gstin ?? '',
        b.address,
        b.state,
        b.state_code,
        b.phone,
        b.email ?? '',
        b.logo_uri ?? null,
        b.signature_uri ?? null,
        b.invoice_prefix ?? 'INV',
        b.next_invoice_number ?? 1,
        b.is_default ? 1 : 0,
        b.sync_id,
        b.created_at,
        b.updated_at,
      ]
    );
    changes += res.changes;
  }

  for (const bs of bizSettingsRows) {
    const res = await db.runAsync(
      `INSERT INTO business_settings (
        id, business_id, invoice_template, bank_name, account_number,
        ifsc_code, upi_id, default_payment_terms, terms_and_conditions,
        sync_status, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced', ?)
      ON CONFLICT(business_id) DO UPDATE SET
        invoice_template = excluded.invoice_template,
        bank_name = excluded.bank_name,
        account_number = excluded.account_number,
        ifsc_code = excluded.ifsc_code,
        upi_id = excluded.upi_id,
        default_payment_terms = excluded.default_payment_terms,
        terms_and_conditions = excluded.terms_and_conditions,
        sync_status = 'synced',
        updated_at = excluded.updated_at
      WHERE business_settings.sync_status != 'pending' OR excluded.updated_at > business_settings.updated_at`,
      [
        bs.id,
        bs.business_id,
        bs.invoice_template ?? 'classic',
        bs.bank_name ?? '',
        bs.account_number ?? '',
        bs.ifsc_code ?? '',
        bs.upi_id ?? '',
        bs.default_payment_terms ?? 'Due on receipt',
        bs.terms_and_conditions ??
          '1. Goods once sold will not be taken back.\n2. Subject to local jurisdiction.',
        bs.updated_at,
      ]
    );
    changes += res.changes;
  }

  for (const gs of gstSettingsRows) {
    const ratesJson = JSON.stringify(
      Array.isArray(gs.enabled_rates) && gs.enabled_rates.length > 0
        ? gs.enabled_rates
        : [0, 5, 12, 18, 28]
    );
    const res = await db.runAsync(
      `INSERT INTO gst_settings (
        id, business_id, enabled_rates, allow_custom_rates, max_custom_rate,
        default_tax_mode, enable_round_off, sync_status, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'synced', ?)
      ON CONFLICT(business_id) DO UPDATE SET
        enabled_rates = excluded.enabled_rates,
        allow_custom_rates = excluded.allow_custom_rates,
        max_custom_rate = excluded.max_custom_rate,
        default_tax_mode = excluded.default_tax_mode,
        enable_round_off = excluded.enable_round_off,
        sync_status = 'synced',
        updated_at = excluded.updated_at
      WHERE gst_settings.sync_status != 'pending' OR excluded.updated_at > gst_settings.updated_at`,
      [
        gs.id,
        gs.business_id,
        ratesJson,
        gs.allow_custom_rates === false ? 0 : 1,
        gs.max_custom_rate ?? 100,
        gs.default_tax_mode ?? 'exclusive',
        gs.enable_round_off === false ? 0 : 1,
        gs.updated_at,
      ]
    );
    changes += res.changes;
  }

  return changes;
}

/**
 * Fast login bootstrap: downloads only the user profile, businesses, and
 * business/GST settings so Device 2 enters the Dashboard in <1s.
 * Historical invoices/customers/products/khata are synced in the background.
 */
export async function pullCloudWorkspaceBootstrap(
  userId: string,
  clientOverride?: SupabaseClient,
  authUserOverride?: SupabaseAuthUser
): Promise<PullResult> {
  const net = await NetInfo.fetch();
  if (!net.isConnected) {
    return {
      pulledBusinesses: 0,
      pulledRecords: 0,
      status: 'offline',
      message: 'Offline mode: cannot reach cloud right now.',
    };
  }

  const supabase = clientOverride ?? getSupabaseClient();
  if (!supabase || !isSupabaseConfigured()) {
    return {
      pulledBusinesses: 0,
      pulledRecords: 0,
      status: 'local_only',
      message: OFFLINE_ONLY_SYNC_MESSAGE,
    };
  }

  try {
    let authUser = authUserOverride;
    if (!authUser) {
      const { data: authData } = await supabase.auth.getUser();
      authUser = authData.user ?? undefined;
    }
    if (!authUser) {
      return {
        pulledBusinesses: 0,
        pulledRecords: 0,
        status: 'local_only',
        message: CLOUD_SESSION_PAUSED_MESSAGE,
      };
    }
    if (authUser.id !== userId) {
      return {
        pulledBusinesses: 0,
        pulledRecords: 0,
        status: 'error',
        message: 'Cloud session mismatch. Please sign out and log back in.',
      };
    }

    const [userRes, bizRes] = await Promise.all([
      supabase.from('users').select('*').eq('id', userId).maybeSingle(),
      supabase
        .from('businesses')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: true }),
    ]);

    if (userRes.error || bizRes.error) {
      return {
        pulledBusinesses: 0,
        pulledRecords: 0,
        status: 'error',
        message: 'Unable to fetch cloud workspace.',
      };
    }

    const cloudUser = userRes.data;
    const cloudBusinesses = bizRes.data ?? [];

    if (!cloudUser) {
      await ensureCloudUserProfile(userId, supabase, authUser);
    }

    if (cloudBusinesses.length === 0) {
      if (cloudUser) {
        const db = await getDatabase();
        await db.runAsync(
          'UPDATE users SET owner_name = ?, phone = ?, updated_at = ? WHERE id = ?',
          [
            cloudUser.owner_name || 'Business Owner',
            cloudUser.phone || '',
            cloudUser.updated_at || nowISO(),
            userId,
          ]
        );
      }
      return {
        pulledBusinesses: 0,
        pulledRecords: 0,
        status: 'synced',
        message: 'No cloud businesses found.',
      };
    }

    const bizIds = cloudBusinesses.map((b: any) => b.id);
    const [bizSettingsRes, gstSettingsRes] = await Promise.all([
      supabase.from('business_settings').select('*').in('business_id', bizIds),
      supabase.from('gst_settings').select('*').in('business_id', bizIds),
    ]);

    if (bizSettingsRes.error || gstSettingsRes.error) {
      return {
        pulledBusinesses: 0,
        pulledRecords: 0,
        status: 'error',
        message: 'Unable to fetch cloud business settings.',
      };
    }

    let pulledRecords = 0;
    await runInTransaction(async (db) => {
      pulledRecords = await upsertWorkspaceRowsInTx(
        db,
        userId,
        cloudUser,
        cloudBusinesses,
        bizSettingsRes.data ?? [],
        gstSettingsRes.data ?? []
      );
    });

    return {
      pulledBusinesses: cloudBusinesses.length,
      pulledRecords,
      status: 'synced',
      message: `Loaded ${cloudBusinesses.length} business profile(s) from cloud.`,
    };
  } catch {
    return {
      pulledBusinesses: 0,
      pulledRecords: 0,
      status: 'error',
      message: 'Cloud workspace download encountered an error.',
    };
  }
}

/**
 * Pulls the authenticated user's profile, businesses, settings, customers,
 * products, invoices, invoice_items, payments, inventory_transactions, and
 * khata_entries from Supabase into local SQLite for multi-device login & sync.
 */
export async function pullCloudDataForUser(userId: string): Promise<PullResult> {
  if (isPullRunning) {
    return {
      pulledBusinesses: 0,
      pulledRecords: 0,
      status: 'local_only',
      message: 'Cloud download already in progress.',
    };
  }

  const net = await NetInfo.fetch();
  if (!net.isConnected) {
    return {
      pulledBusinesses: 0,
      pulledRecords: 0,
      status: 'offline',
      message: 'Offline mode: cannot reach cloud right now.',
    };
  }

  const supabase = getSupabaseClient();
  if (!supabase || !isSupabaseConfigured()) {
    return {
      pulledBusinesses: 0,
      pulledRecords: 0,
      status: 'local_only',
      message: OFFLINE_ONLY_SYNC_MESSAGE,
    };
  }

  isPullRunning = true;
  try {
    const { data: authData } = await supabase.auth.getUser();
    if (!authData.user) {
      return {
        pulledBusinesses: 0,
        pulledRecords: 0,
        status: 'local_only',
        message: CLOUD_SESSION_PAUSED_MESSAGE,
      };
    }
    if (authData.user.id !== userId) {
      return {
        pulledBusinesses: 0,
        pulledRecords: 0,
        status: 'error',
        message: 'Cloud session mismatch. Please sign out and log back in.',
      };
    }

    const [userRes, bizRes] = await Promise.all([
      supabase.from('users').select('*').eq('id', userId).maybeSingle(),
      supabase
        .from('businesses')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: true }),
    ]);

    if (userRes.error) {
      return {
        pulledBusinesses: 0,
        pulledRecords: 0,
        status: 'error',
        message: 'Unable to fetch cloud user profile.',
      };
    }
    if (bizRes.error) {
      return {
        pulledBusinesses: 0,
        pulledRecords: 0,
        status: 'error',
        message: 'Unable to fetch cloud business profiles.',
      };
    }

    const cloudUser = userRes.data;
    const cloudBusinesses = bizRes.data ?? [];

    if (!cloudUser) {
      await ensureCloudUserProfile(userId, supabase, authData.user);
    }

    if (cloudBusinesses.length === 0) {
      if (cloudUser) {
        const db = await getDatabase();
        await db.runAsync(
          'UPDATE users SET owner_name = ?, phone = ?, updated_at = ? WHERE id = ?',
          [
            cloudUser.owner_name || 'Business Owner',
            cloudUser.phone || '',
            cloudUser.updated_at || nowISO(),
            userId,
          ]
        );
      }
      return {
        pulledBusinesses: 0,
        pulledRecords: 0,
        status: 'synced',
        message: 'No cloud businesses found.',
      };
    }

    const bizIds = cloudBusinesses.map((b: any) => b.id);
    const [
      bizSettingsRes,
      gstSettingsRes,
      customersRes,
      productsRes,
      invoicesRes,
      paymentsRes,
      invTxRes,
      khataRes,
    ] = await Promise.all([
      supabase.from('business_settings').select('*').in('business_id', bizIds),
      supabase.from('gst_settings').select('*').in('business_id', bizIds),
      supabase.from('customers').select('*').in('business_id', bizIds),
      supabase.from('products').select('*').in('business_id', bizIds),
      supabase.from('invoices').select('*').in('business_id', bizIds),
      supabase.from('payments').select('*').in('business_id', bizIds),
      supabase.from('inventory_transactions').select('*').in('business_id', bizIds),
      supabase.from('khata_entries').select('*').in('business_id', bizIds),
    ]);

    const firstFetchErr =
      bizSettingsRes.error ||
      gstSettingsRes.error ||
      customersRes.error ||
      productsRes.error ||
      invoicesRes.error ||
      paymentsRes.error ||
      invTxRes.error ||
      khataRes.error;

    if (firstFetchErr) {
      return {
        pulledBusinesses: 0,
        pulledRecords: 0,
        status: 'error',
        message: 'Unable to download business records from cloud.',
      };
    }

    const cloudInvoices = invoicesRes.data ?? [];
    const invoiceIds = cloudInvoices.map((inv: any) => inv.id);
    const cloudInvoiceItems: any[] = [];
    for (let i = 0; i < invoiceIds.length; i += 100) {
      const chunk = invoiceIds.slice(i, i + 100);
      const { data: itemsChunk, error: itemsErr } = await supabase
        .from('invoice_items')
        .select('*')
        .in('invoice_id', chunk);
      if (itemsErr) {
        return {
          pulledBusinesses: 0,
          pulledRecords: 0,
          status: 'error',
          message: 'Unable to download invoice line items from cloud.',
        };
      }
      if (itemsChunk) {
        cloudInvoiceItems.push(...itemsChunk);
      }
    }

    const itemsByInvoiceId = new Map<string, any[]>();
    for (const item of cloudInvoiceItems) {
      const list = itemsByInvoiceId.get(item.invoice_id);
      if (list) list.push(item);
      else itemsByInvoiceId.set(item.invoice_id, [item]);
    }

    let pulledRecords = 0;

    await runInTransaction(async (db) => {
      pulledRecords += await upsertWorkspaceRowsInTx(
        db,
        userId,
        cloudUser,
        cloudBusinesses,
        bizSettingsRes.data ?? [],
        gstSettingsRes.data ?? []
      );

      for (const c of customersRes.data ?? []) {
        const res = await db.runAsync(
          `INSERT INTO customers (
            id, business_id, name, gstin, billing_address, state, state_code,
            phone, email, sync_id, sync_status, deleted_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced', ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            gstin = excluded.gstin,
            billing_address = excluded.billing_address,
            state = excluded.state,
            state_code = excluded.state_code,
            phone = excluded.phone,
            email = excluded.email,
            deleted_at = excluded.deleted_at,
            sync_status = 'synced',
            updated_at = excluded.updated_at
          WHERE customers.sync_status != 'pending' OR excluded.updated_at > customers.updated_at`,
          [
            c.id,
            c.business_id,
            c.name,
            c.gstin ?? '',
            c.billing_address ?? '',
            c.state,
            c.state_code,
            c.phone ?? '',
            c.email ?? '',
            c.sync_id,
            c.deleted_at ?? null,
            c.created_at,
            c.updated_at,
          ]
        );
        pulledRecords += res.changes;
      }

      for (const p of productsRes.data ?? []) {
        const res = await db.runAsync(
          `INSERT INTO products (
            id, business_id, name, product_code, hsn_code, gst_rate,
            purchase_price, selling_price, stock_quantity, low_stock_threshold,
            unit, tax_mode, sync_id, sync_status, deleted_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced', ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            product_code = excluded.product_code,
            hsn_code = excluded.hsn_code,
            gst_rate = excluded.gst_rate,
            purchase_price = excluded.purchase_price,
            selling_price = excluded.selling_price,
            stock_quantity = excluded.stock_quantity,
            low_stock_threshold = excluded.low_stock_threshold,
            unit = excluded.unit,
            tax_mode = excluded.tax_mode,
            deleted_at = excluded.deleted_at,
            sync_status = 'synced',
            updated_at = excluded.updated_at
          WHERE products.sync_status != 'pending' OR excluded.updated_at > products.updated_at`,
          [
            p.id,
            p.business_id,
            p.name,
            p.product_code ?? '',
            p.hsn_code ?? '',
            p.gst_rate ?? 18,
            p.purchase_price ?? 0,
            p.selling_price ?? 0,
            p.stock_quantity ?? 0,
            p.low_stock_threshold ?? 5,
            p.unit ?? 'PCS',
            p.tax_mode ?? 'exclusive',
            p.sync_id,
            p.deleted_at ?? null,
            p.created_at,
            p.updated_at,
          ]
        );
        pulledRecords += res.changes;
      }

      for (const inv of cloudInvoices) {
        const existingInv = await db.getFirstAsync<{
          sync_status: string;
          updated_at: string;
        }>('SELECT sync_status, updated_at FROM invoices WHERE id = ?', [inv.id]);

        const shouldApply =
          !existingInv ||
          existingInv.sync_status !== 'pending' ||
          inv.updated_at > existingInv.updated_at;

        if (!shouldApply) continue;

        await db.runAsync(
          `INSERT INTO invoices (
            id, business_id, customer_id, invoice_number, invoice_date, due_date,
            place_of_supply, place_of_supply_code, supply_type, customer_name,
            customer_gstin, customer_pan, customer_address, customer_phone,
            consignee_same_as_buyer, consignee_name, consignee_address, consignee_phone,
            consignee_gstin, consignee_state, consignee_state_code, delivery_mode,
            vehicle_number, eway_bill_number, payment_mode, payment_status,
            subtotal, total_discount, taxable_value, cgst_total, sgst_total,
            igst_total, total_tax, grand_total, round_off, final_amount,
            amount_paid, balance_due, notes, is_cancelled, cancel_reason,
            sync_id, sync_status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced', ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            customer_id = excluded.customer_id,
            invoice_number = excluded.invoice_number,
            invoice_date = excluded.invoice_date,
            due_date = excluded.due_date,
            place_of_supply = excluded.place_of_supply,
            place_of_supply_code = excluded.place_of_supply_code,
            supply_type = excluded.supply_type,
            customer_name = excluded.customer_name,
            customer_gstin = excluded.customer_gstin,
            customer_pan = excluded.customer_pan,
            customer_address = excluded.customer_address,
            customer_phone = excluded.customer_phone,
            consignee_same_as_buyer = excluded.consignee_same_as_buyer,
            consignee_name = excluded.consignee_name,
            consignee_address = excluded.consignee_address,
            consignee_phone = excluded.consignee_phone,
            consignee_gstin = excluded.consignee_gstin,
            consignee_state = excluded.consignee_state,
            consignee_state_code = excluded.consignee_state_code,
            delivery_mode = excluded.delivery_mode,
            vehicle_number = excluded.vehicle_number,
            eway_bill_number = excluded.eway_bill_number,
            payment_mode = excluded.payment_mode,
            payment_status = excluded.payment_status,
            subtotal = excluded.subtotal,
            total_discount = excluded.total_discount,
            taxable_value = excluded.taxable_value,
            cgst_total = excluded.cgst_total,
            sgst_total = excluded.sgst_total,
            igst_total = excluded.igst_total,
            total_tax = excluded.total_tax,
            grand_total = excluded.grand_total,
            round_off = excluded.round_off,
            final_amount = excluded.final_amount,
            amount_paid = excluded.amount_paid,
            balance_due = excluded.balance_due,
            notes = excluded.notes,
            is_cancelled = excluded.is_cancelled,
            cancel_reason = excluded.cancel_reason,
            sync_status = 'synced',
            updated_at = excluded.updated_at`,
          [
            inv.id,
            inv.business_id,
            inv.customer_id ?? null,
            inv.invoice_number,
            inv.invoice_date,
            inv.due_date ?? null,
            inv.place_of_supply,
            inv.place_of_supply_code,
            inv.supply_type,
            inv.customer_name,
            inv.customer_gstin ?? '',
            inv.customer_pan ?? '',
            inv.customer_address ?? '',
            inv.customer_phone ?? '',
            inv.consignee_same_as_buyer === false ? 0 : 1,
            inv.consignee_name ?? '',
            inv.consignee_address ?? '',
            inv.consignee_phone ?? '',
            inv.consignee_gstin ?? '',
            inv.consignee_state ?? '',
            inv.consignee_state_code ?? '',
            inv.delivery_mode ?? '',
            inv.vehicle_number ?? '',
            inv.eway_bill_number ?? '',
            inv.payment_mode ?? 'Cash',
            inv.payment_status ?? 'unpaid',
            inv.subtotal ?? 0,
            inv.total_discount ?? 0,
            inv.taxable_value ?? 0,
            inv.cgst_total ?? 0,
            inv.sgst_total ?? 0,
            inv.igst_total ?? 0,
            inv.total_tax ?? 0,
            inv.grand_total ?? 0,
            inv.round_off ?? 0,
            inv.final_amount ?? 0,
            inv.amount_paid ?? 0,
            inv.balance_due ?? 0,
            inv.notes ?? '',
            inv.is_cancelled ? 1 : 0,
            inv.cancel_reason ?? null,
            inv.sync_id,
            inv.created_at,
            inv.updated_at,
          ]
        );
        pulledRecords += 1;

        await db.runAsync('DELETE FROM invoice_items WHERE invoice_id = ?', [inv.id]);
        for (const item of itemsByInvoiceId.get(inv.id) ?? []) {
          await db.runAsync(
            `INSERT INTO invoice_items (
              id, invoice_id, product_id, product_name, hsn_sac_code, quantity, unit,
              unit_price, discount, discount_type, tax_mode, gst_rate, taxable_value,
              cgst_rate, sgst_rate, igst_rate, cgst_amount, sgst_amount, igst_amount, line_total
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              item.id,
              item.invoice_id,
              item.product_id ?? null,
              item.product_name,
              item.hsn_sac_code ?? '',
              item.quantity,
              item.unit ?? 'PCS',
              item.unit_price,
              item.discount ?? 0,
              item.discount_type ?? 'amount',
              item.tax_mode ?? 'exclusive',
              item.gst_rate,
              item.taxable_value,
              item.cgst_rate ?? 0,
              item.sgst_rate ?? 0,
              item.igst_rate ?? 0,
              item.cgst_amount ?? 0,
              item.sgst_amount ?? 0,
              item.igst_amount ?? 0,
              item.line_total,
            ]
          );
        }
      }

      for (const pay of paymentsRes.data ?? []) {
        const res = await db.runAsync(
          `INSERT INTO payments (
            id, business_id, invoice_id, customer_id, amount, payment_mode,
            payment_date, reference_number, notes, sync_id, sync_status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced', ?)
          ON CONFLICT(id) DO UPDATE SET
            amount = excluded.amount,
            payment_mode = excluded.payment_mode,
            payment_date = excluded.payment_date,
            reference_number = excluded.reference_number,
            notes = excluded.notes,
            sync_status = 'synced'
          WHERE payments.sync_status != 'pending'`,
          [
            pay.id,
            pay.business_id,
            pay.invoice_id,
            pay.customer_id ?? null,
            pay.amount,
            pay.payment_mode,
            pay.payment_date,
            pay.reference_number ?? '',
            pay.notes ?? '',
            pay.sync_id,
            pay.created_at,
          ]
        );
        pulledRecords += res.changes;
      }

      for (const tx of invTxRes.data ?? []) {
        const res = await db.runAsync(
          `INSERT INTO inventory_transactions (
            id, business_id, product_id, invoice_id, transaction_type,
            quantity_change, balance_after, notes, sync_id, sync_status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced', ?)
          ON CONFLICT(id) DO UPDATE SET
            transaction_type = excluded.transaction_type,
            quantity_change = excluded.quantity_change,
            balance_after = excluded.balance_after,
            notes = excluded.notes,
            sync_status = 'synced'
          WHERE inventory_transactions.sync_status != 'pending'`,
          [
            tx.id,
            tx.business_id,
            tx.product_id,
            tx.invoice_id ?? null,
            tx.transaction_type,
            tx.quantity_change,
            tx.balance_after,
            tx.notes ?? '',
            tx.sync_id,
            tx.created_at,
          ]
        );
        pulledRecords += res.changes;
      }

      for (const k of khataRes.data ?? []) {
        const res = await db.runAsync(
          `INSERT INTO khata_entries (
            id, business_id, customer_id, party_name, party_phone, party_address,
            entry_type, product_id, product_name, quantity, unit, rate, amount,
            entry_date, payment_mode, notes, invoice_id, sync_id, sync_status,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced', ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            customer_id = excluded.customer_id,
            party_name = excluded.party_name,
            party_phone = excluded.party_phone,
            party_address = excluded.party_address,
            entry_type = excluded.entry_type,
            product_id = excluded.product_id,
            product_name = excluded.product_name,
            quantity = excluded.quantity,
            unit = excluded.unit,
            rate = excluded.rate,
            amount = excluded.amount,
            entry_date = excluded.entry_date,
            payment_mode = excluded.payment_mode,
            notes = excluded.notes,
            invoice_id = excluded.invoice_id,
            sync_status = 'synced',
            updated_at = excluded.updated_at
          WHERE khata_entries.sync_status != 'pending' OR excluded.updated_at > khata_entries.updated_at`,
          [
            k.id,
            k.business_id,
            k.customer_id ?? null,
            k.party_name,
            k.party_phone ?? '',
            k.party_address ?? '',
            k.entry_type,
            k.product_id ?? null,
            k.product_name ?? '',
            k.quantity ?? 1,
            k.unit ?? 'PCS',
            k.rate ?? 0,
            k.amount,
            k.entry_date,
            k.payment_mode ?? 'Cash',
            k.notes ?? '',
            k.invoice_id ?? null,
            k.sync_id,
            k.created_at,
            k.updated_at,
          ]
        );
        pulledRecords += res.changes;
      }
    });

    return {
      pulledBusinesses: cloudBusinesses.length,
      pulledRecords,
      status: 'synced',
      message: `Downloaded ${cloudBusinesses.length} business profile(s) from cloud.`,
    };
  } catch {
    return {
      pulledBusinesses: 0,
      pulledRecords: 0,
      status: 'error',
      message: 'Cloud download encountered an error.',
    };
  } finally {
    isPullRunning = false;
  }
}

export interface WorkspaceSyncOutcome {
  result: SyncResult;
  shouldReloadWorkspace: boolean;
  cloudSessionMissing: boolean;
}

/**
 * Unified bidirectional sync step for foreground resume, reconnect, and manual sync.
 * Handles both active-business push+pull and 0-business bootstrap pull when
 * Device 2 signed in before Device 1 finished syncing.
 */
export async function syncWorkspaceStep(
  userId: string,
  activeBusinessId: string | null
): Promise<WorkspaceSyncOutcome> {
  if (!isSupabaseConfigured()) {
    const pendingCount = activeBusinessId
      ? await getPendingSyncCount(activeBusinessId)
      : 0;
    return {
      result: {
        syncedCount: 0,
        pendingCount,
        status: 'local_only',
        message: OFFLINE_ONLY_SYNC_MESSAGE,
      },
      shouldReloadWorkspace: false,
      cloudSessionMissing: false,
    };
  }

  const net = await NetInfo.fetch();
  if (!net.isConnected) {
    const pendingCount = activeBusinessId
      ? await getPendingSyncCount(activeBusinessId)
      : 0;
    return {
      result: {
        syncedCount: 0,
        pendingCount,
        status: 'offline',
        message: 'Offline mode: changes saved safely to local SQLite.',
      },
      shouldReloadWorkspace: false,
      cloudSessionMissing: false,
    };
  }

  const hasSession = await checkCloudSessionActive(userId);
  if (!hasSession) {
    const pendingCount = activeBusinessId
      ? await getPendingSyncCount(activeBusinessId)
      : 0;
    return {
      result: {
        syncedCount: 0,
        pendingCount,
        status: 'local_only',
        message: CLOUD_SESSION_PAUSED_MESSAGE,
      },
      shouldReloadWorkspace: false,
      cloudSessionMissing: true,
    };
  }

  if (!activeBusinessId) {
    const bootstrapRes = await pullCloudWorkspaceBootstrap(userId);
    let pullRes = bootstrapRes;
    if (bootstrapRes.status === 'synced' && bootstrapRes.pulledBusinesses > 0) {
      pullRes = await pullCloudDataForUser(userId);
    }
    const pulled = pullRes.pulledBusinesses > 0 || pullRes.pulledRecords > 0;
    return {
      result: {
        syncedCount: 0,
        pendingCount: 0,
        status: pullRes.status,
        message: pullRes.message,
      },
      shouldReloadWorkspace: pulled,
      cloudSessionMissing: false,
    };
  }

  const pushRes = await syncPendingData(activeBusinessId, userId);
  let combinedRes = pushRes;
  let shouldReloadWorkspace = false;

  if (pushRes.status !== 'offline' && pushRes.status !== 'local_only') {
    const pullRes = await pullCloudDataForUser(userId);
    if (pullRes.status === 'synced' && (pullRes.pulledRecords > 0 || pullRes.pulledBusinesses > 0)) {
      shouldReloadWorkspace = true;
      combinedRes = {
        ...pushRes,
        pendingCount: await getPendingSyncCount(activeBusinessId),
        message:
          pushRes.syncedCount > 0
            ? `${pushRes.message} Pulled ${pullRes.pulledRecords} cloud update(s).`
            : `Pulled ${pullRes.pulledRecords} cloud update(s).`,
      };
    } else if (pullRes.status === 'error' && pushRes.status === 'synced') {
      combinedRes = {
        ...pushRes,
        status: 'error',
        message: `${pushRes.message} (${pullRes.message})`,
      };
    }
  }

  return {
    result: combinedRes,
    shouldReloadWorkspace,
    cloudSessionMissing:
      combinedRes.status === 'local_only' &&
      combinedRes.message === CLOUD_SESSION_PAUSED_MESSAGE,
  };
}

