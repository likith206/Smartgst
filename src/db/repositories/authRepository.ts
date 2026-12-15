import { getDatabase, runInTransaction } from '../database';
import { UserProfile, Business } from '../../types/models';
import { generateId, hashPassword, verifyPassword } from '../../utils/id';
import { nowISO } from '../../utils/dateUtils';
import { getSupabaseClient } from '../../services/supabaseClient';
import {
  ensureCloudUserProfile,
  pullCloudWorkspaceBootstrap,
  pushInitialRegistrationData,
  syncPendingData,
} from '../../services/syncService';
import {
  checkAuthRateLimit,
  clearAuthFailures,
  getRecoveryHash,
  recordAuthFailure,
  setRecoveryHash,
} from '../../services/secureSession';

export interface RegisterPayload {
  email: string;
  password: string;
  recoveryPin?: string;
  ownerName: string;
  phone: string;
  businessName: string;
  gstin: string;
  address: string;
  state: string;
  stateCode: string;
  businessPhone: string;
  businessEmail: string;
  logoUri: string | null;
  invoicePrefix: string;
}

export interface RegisterResult {
  user: UserProfile;
  business: Business;
  cloudStatus: 'synced' | 'email_confirmation_required' | 'pending_sync' | 'local_only';
  cloudMessage?: string;
}

export async function registerUserAndBusiness(
  payload: RegisterPayload
): Promise<RegisterResult> {
  const email = payload.email.trim().toLowerCase();
  if (!payload.password || payload.password.length < 8) {
    throw new Error('Password must be at least 8 characters.');
  }
  const cleanRecoveryPin = (payload.recoveryPin || '').trim();
  if (cleanRecoveryPin && cleanRecoveryPin.length < 4) {
    throw new Error('Recovery PIN must be at least 4 characters.');
  }

  const preDb = await getDatabase();
  const existingLocal = await preDb.getFirstAsync<{ id: string }>(
    'SELECT id FROM users WHERE LOWER(email) = ?',
    [email]
  );
  if (existingLocal) {
    throw new Error('An account with this email already exists on this device. Please sign in.');
  }

  const now = nowISO();
  const passwordHash = await hashPassword(payload.password);

  let userId = generateId();
  let hasCloudSession = false;
  let cloudAuthUser: any = undefined;
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password: payload.password,
      options: {
        data: {
          owner_name: payload.ownerName.trim(),
          phone: payload.phone.trim(),
        },
      },
    });
    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (msg.includes('already registered') || msg.includes('already exists')) {
        throw new Error(
          'An account with this email already exists. Please sign in instead.'
        );
      }
      if (msg.includes('fetch') || msg.includes('network') || msg.includes('timeout')) {
        throw new Error(
          'Unable to reach server. Check your internet connection and try again.'
        );
      }
      if (msg.includes('password')) {
        throw new Error('Password must be at least 8 characters.');
      }
      throw new Error('Unable to register account. Please check your details and try again.');
    }
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error('An account with this email already exists. Please sign in instead.');
    }
    if (data.user?.id) {
      userId = data.user.id;
      cloudAuthUser = data.user;
    }
    hasCloudSession = Boolean(data.session);

    // Fallback immediate sign-in if signUp succeeded without returning a session
    // (succeeds right away when Supabase auto-confirm is enabled).
    if (!hasCloudSession) {
      try {
        const signInRes = await supabase.auth.signInWithPassword({
          email,
          password: payload.password,
        });
        if (!signInRes.error && signInRes.data?.session) {
          hasCloudSession = true;
          if (signInRes.data.user?.id) {
            userId = signInRes.data.user.id;
            cloudAuthUser = signInRes.data.user;
          }
        }
      } catch {
        // Email confirmation is still required server-side
      }
    }
  }

  const result = await runInTransaction(async (db) => {
    const existing = await db.getFirstAsync<{ id: string }>(
      'SELECT id FROM users WHERE LOWER(email) = ?',
      [email]
    );
    if (existing) {
      throw new Error('An account with this email already exists.');
    }

    const businessId = generateId();
    const businessSyncId = generateId();
    const settingsId = generateId();
    const gstSettingsId = generateId();
    const prefix = (payload.invoicePrefix || 'INV').trim().toUpperCase();

    await db.runAsync(
      `INSERT INTO users (id, email, owner_name, phone, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [userId, email, payload.ownerName.trim(), payload.phone.trim(), passwordHash, now, now]
    );

    await db.runAsync(
      `INSERT INTO businesses (
        id, user_id, business_name, owner_name, gstin, address, state, state_code,
        phone, email, logo_uri, signature_uri, invoice_prefix, next_invoice_number,
        is_default, sync_id, sync_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 1, 1, ?, 'pending', ?, ?)`,
      [
        businessId,
        userId,
        payload.businessName.trim(),
        payload.ownerName.trim(),
        payload.gstin.trim().toUpperCase(),
        payload.address.trim(),
        payload.state.trim(),
        payload.stateCode.trim().padStart(2, '0'),
        payload.businessPhone.trim() || payload.phone.trim(),
        payload.businessEmail.trim() || email,
        payload.logoUri,
        prefix,
        businessSyncId,
        now,
        now,
      ]
    );

    await db.runAsync(
      `INSERT INTO business_settings (id, business_id, invoice_template, sync_status, updated_at)
       VALUES (?, ?, 'classic', 'pending', ?)`,
      [settingsId, businessId, now]
    );

    await db.runAsync(
      `INSERT INTO gst_settings (id, business_id, enabled_rates, allow_custom_rates, max_custom_rate, default_tax_mode, enable_round_off, sync_status, updated_at)
       VALUES (?, ?, '[0,5,12,18,28]', 1, 100, 'exclusive', 1, 'pending', ?)`,
      [gstSettingsId, businessId, now]
    );

    await db.runAsync(
      `INSERT INTO audit_logs (id, business_id, entity_type, entity_id, action, previous_data, new_data, performed_by, created_at)
       VALUES (?, ?, 'business', ?, 'CREATE', NULL, ?, ?, ?)`,
      [
        generateId(),
        businessId,
        businessId,
        JSON.stringify({ businessName: payload.businessName.trim(), gstin: payload.gstin.trim() }),
        userId,
        now,
      ]
    );

    const user: UserProfile = {
      id: userId,
      email,
      ownerName: payload.ownerName.trim(),
      phone: payload.phone.trim(),
      createdAt: now,
      updatedAt: now,
    };

    const business: Business = {
      id: businessId,
      userId,
      businessName: payload.businessName.trim(),
      ownerName: payload.ownerName.trim(),
      gstin: payload.gstin.trim().toUpperCase(),
      address: payload.address.trim(),
      state: payload.state.trim(),
      stateCode: payload.stateCode.trim().padStart(2, '0'),
      phone: payload.businessPhone.trim() || payload.phone.trim(),
      email: payload.businessEmail.trim() || email,
      logoUri: payload.logoUri,
      signatureUri: null,
      invoicePrefix: prefix,
      nextInvoiceNumber: 1,
      isDefault: true,
      syncId: businessSyncId,
      syncStatus: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    return { user, business, settingsId, gstSettingsId };
  });

  if (cleanRecoveryPin) {
    const recoveryHash = await hashPassword(cleanRecoveryPin);
    await setRecoveryHash(email, recoveryHash);
  }

  if (!supabase) {
    return {
      user: result.user,
      business: result.business,
      cloudStatus: 'local_only',
    };
  }

  if (!hasCloudSession) {
    return {
      user: result.user,
      business: result.business,
      cloudStatus: 'email_confirmation_required',
      cloudMessage:
        'Verify your email, then sign in on this device to sync across devices.',
    };
  }

  const syncRes = await pushInitialRegistrationData({
    user: result.user,
    business: result.business,
    settingsId: result.settingsId,
    gstSettingsId: result.gstSettingsId,
    clientOverride: supabase,
    authUserOverride: cloudAuthUser,
  });

  return {
    user: result.user,
    business: result.business,
    cloudStatus: syncRes.status === 'synced' ? 'synced' : 'pending_sync',
    cloudMessage: syncRes.message,
  };
}

export async function resendVerificationEmail(emailInput: string): Promise<void> {
  const email = emailInput.trim().toLowerCase();
  if (!email) {
    throw new Error('Enter your email address first.');
  }
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Cloud sync is not configured in this build.');
  }
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
  });
  if (error) {
    throw new Error(error.message || 'Unable to resend verification email right now.');
  }
}

export async function loginUser(
  emailInput: string,
  password: string
): Promise<UserProfile> {
  const email = emailInput.trim().toLowerCase();
  const rateKey = `login:${email}`;
  await checkAuthRateLimit(rateKey);

  const db = await getDatabase();
  const supabase = getSupabaseClient();
  if (supabase) {
    let networkError = false;
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (!error && data.user) {
        await clearAuthFailures(rateKey);
        const passwordHash = await hashPassword(password);
        const cloudUserId = data.user.id;
        const now = nowISO();
        const metaOwnerName =
          (data.user.user_metadata?.owner_name as string) || 'Business Owner';
        const metaPhone = (data.user.user_metadata?.phone as string) || '';

        const existingLocal = await db.getFirstAsync<{
          id: string;
          email: string;
          owner_name: string;
          phone: string;
          created_at: string;
          updated_at: string;
        }>('SELECT * FROM users WHERE id = ? OR LOWER(email) = ?', [
          cloudUserId,
          email,
        ]);

        if (existingLocal && existingLocal.id !== cloudUserId) {
          // Migrate legacy offline-only user ID to Supabase auth user ID without losing local businesses
          await runInTransaction(async (tx) => {
            await tx.runAsync('UPDATE users SET email = ? WHERE id = ?', [
              `migrating-${existingLocal.id}@local`,
              existingLocal.id,
            ]);
            await tx.runAsync(
              `INSERT INTO users (id, email, owner_name, phone, password_hash, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [
                cloudUserId,
                email,
                existingLocal.owner_name || metaOwnerName,
                existingLocal.phone || metaPhone,
                passwordHash,
                existingLocal.created_at,
                now,
              ]
            );
            await tx.runAsync(
              'UPDATE businesses SET user_id = ? WHERE user_id = ?',
              [cloudUserId, existingLocal.id]
            );
            await tx.runAsync(
              'UPDATE audit_logs SET performed_by = ? WHERE performed_by = ?',
              [cloudUserId, existingLocal.id]
            );
            await tx.runAsync('DELETE FROM users WHERE id = ?', [existingLocal.id]);
          });
        } else if (existingLocal) {
          await db.runAsync(
            'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
            [passwordHash, now, existingLocal.id]
          );
        } else {
          await db.runAsync(
            `INSERT INTO users (id, email, owner_name, phone, password_hash, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [cloudUserId, email, metaOwnerName, metaPhone, passwordHash, now, now]
          );
        }

        // Fast login path: ensure public.users exists, push any pending local businesses,
        // and bootstrap only businesses + settings so login completes quickly on Device 2.
        await ensureCloudUserProfile(cloudUserId, supabase, data.user);
        const pendingBusinesses = await db.getAllAsync<{ id: string }>(
          "SELECT id FROM businesses WHERE user_id = ? AND sync_status = 'pending'",
          [cloudUserId]
        );
        for (const pb of pendingBusinesses) {
          await syncPendingData(pb.id, cloudUserId);
        }

        await pullCloudWorkspaceBootstrap(cloudUserId, supabase, data.user);

        const syncedProfile = await getUserById(cloudUserId);
        if (syncedProfile) {
          return syncedProfile;
        }

        return {
          id: cloudUserId,
          email,
          ownerName: metaOwnerName,
          phone: metaPhone,
          createdAt: now,
          updatedAt: now,
        };
      }

      if (error) {
        const msg = (error.message || '').toLowerCase();
        const errCode = ((error as any)?.code || '').toLowerCase();
        if (msg.includes('fetch') || msg.includes('network') || msg.includes('timeout')) {
          networkError = true;
        } else if (
          msg.includes('not confirmed') ||
          msg.includes('confirm') ||
          errCode === 'email_not_confirmed'
        ) {
          const confirmErr = new Error(
            'Email not confirmed. Check your inbox or tap Resend Verification Email.'
          ) as Error & { code?: string };
          confirmErr.code = 'EMAIL_NOT_CONFIRMED';
          throw confirmErr;
        } else {
          await recordAuthFailure(rateKey);
          throw new Error('Invalid email or password.');
        }
      }
    } catch (err: any) {
      const msg = (err?.message || '').toLowerCase();
      if (
        !networkError &&
        (msg.includes('fetch') ||
          msg.includes('network') ||
          msg.includes('timeout') ||
          msg.includes('abort'))
      ) {
        networkError = true;
      } else if (!networkError && err?.message) {
        throw err;
      }
      // Fallback to offline local verification only when network is unreachable
    }

    if (networkError) {
      const offlineRow = await db.getFirstAsync<{
        id: string;
        email: string;
        owner_name: string;
        phone: string;
        password_hash: string | null;
        created_at: string;
        updated_at: string;
      }>('SELECT * FROM users WHERE LOWER(email) = ?', [email]);

      if (!offlineRow) {
        throw new Error(
          'Unable to reach server. Connect to the internet to sign in on this device.'
        );
      }

      const offlineCheck = await verifyPassword(password, offlineRow.password_hash);
      if (!offlineCheck.valid) {
        await recordAuthFailure(rateKey);
        throw new Error('Invalid email or password.');
      }

      await clearAuthFailures(rateKey);
      return {
        id: offlineRow.id,
        email: offlineRow.email,
        ownerName: offlineRow.owner_name,
        phone: offlineRow.phone,
        createdAt: offlineRow.created_at,
        updatedAt: offlineRow.updated_at,
      };
    }
  }

  const row = await db.getFirstAsync<{
    id: string;
    email: string;
    owner_name: string;
    phone: string;
    password_hash: string | null;
    created_at: string;
    updated_at: string;
  }>('SELECT * FROM users WHERE LOWER(email) = ?', [email]);

  if (!row) {
    await recordAuthFailure(rateKey);
    throw new Error('Invalid email or password.');
  }

  const check = await verifyPassword(password, row.password_hash);
  if (!check.valid) {
    await recordAuthFailure(rateKey);
    throw new Error('Invalid email or password.');
  }

  await clearAuthFailures(rateKey);

  if (check.needsRehash) {
    const upgradedHash = await hashPassword(password);
    await db.runAsync(
      'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
      [upgradedHash, nowISO(), row.id]
    );
  }

  return {
    id: row.id,
    email: row.email,
    ownerName: row.owner_name,
    phone: row.phone,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function resetUserPassword(
  emailInput: string,
  recoveryPin: string,
  newPassword?: string
): Promise<{ mode: 'supabase_email' | 'local_updated'; message: string }> {
  const email = emailInput.trim().toLowerCase();
  const rateKey = `reset:${email}`;
  await checkAuthRateLimit(rateKey);

  const supabase = getSupabaseClient();
  if (supabase) {
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    if (error) {
      await recordAuthFailure(rateKey);
      throw new Error('Unable to send password reset email. Please try again later.');
    }
    await clearAuthFailures(rateKey);
    return {
      mode: 'supabase_email',
      message: 'If an account exists for that email, a password reset link has been sent.',
    };
  }

  const cleanPin = (recoveryPin || '').trim();
  const storedRecoveryHash = await getRecoveryHash(email);
  if (!storedRecoveryHash) {
    await recordAuthFailure(rateKey);
    throw new Error(
      'Offline password reset requires a Recovery PIN set during account registration.'
    );
  }

  const pinCheck = await verifyPassword(cleanPin, storedRecoveryHash);
  if (!pinCheck.valid) {
    await recordAuthFailure(rateKey);
    throw new Error('Invalid email or Recovery PIN.');
  }

  const db = await getDatabase();
  const row = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM users WHERE LOWER(email) = ?',
    [email]
  );
  if (!row) {
    await recordAuthFailure(rateKey);
    throw new Error('Invalid email or Recovery PIN.');
  }
  if (!newPassword || newPassword.length < 8) {
    throw new Error('Enter a new password of at least 8 characters.');
  }

  const newHash = await hashPassword(newPassword);
  await db.runAsync(
    'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
    [newHash, nowISO(), row.id]
  );
  await clearAuthFailures(rateKey);

  return {
    mode: 'local_updated',
    message: 'Password updated successfully on this device. You can now log in.',
  };
}

export async function getUserById(userId: string): Promise<UserProfile | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{
    id: string;
    email: string;
    owner_name: string;
    phone: string;
    created_at: string;
    updated_at: string;
  }>('SELECT * FROM users WHERE id = ?', [userId]);

  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    ownerName: row.owner_name,
    phone: row.phone,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function updateUserProfile(
  userId: string,
  updates: { ownerName: string; phone: string }
): Promise<UserProfile> {
  const db = await getDatabase();
  const now = nowISO();
  await db.runAsync(
    'UPDATE users SET owner_name = ?, phone = ?, updated_at = ? WHERE id = ?',
    [updates.ownerName.trim(), updates.phone.trim(), now, userId]
  );
  const updated = await getUserById(userId);
  if (!updated) throw new Error('User not found.');

  // Best-effort cloud profile sync
  await ensureCloudUserProfile(userId).catch(() => {});

  return updated;
}
