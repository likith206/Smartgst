import { getDatabase, runInTransaction } from '../database';
import {
  Business,
  BusinessSettings,
  GstSettings,
  InvoiceTemplateType,
  TaxMode,
} from '../../types/models';
import { generateId } from '../../utils/id';
import { nowISO } from '../../utils/dateUtils';

interface BusinessRow {
  id: string;
  user_id: string;
  business_name: string;
  owner_name: string;
  gstin: string;
  address: string;
  state: string;
  state_code: string;
  phone: string;
  email: string;
  logo_uri: string | null;
  signature_uri: string | null;
  invoice_prefix: string;
  next_invoice_number: number;
  is_default: number;
  sync_id: string;
  sync_status: 'pending' | 'synced' | 'error';
  created_at: string;
  updated_at: string;
}

function mapBusiness(row: BusinessRow): Business {
  return {
    id: row.id,
    userId: row.user_id,
    businessName: row.business_name,
    ownerName: row.owner_name,
    gstin: row.gstin,
    address: row.address,
    state: row.state,
    stateCode: row.state_code,
    phone: row.phone,
    email: row.email,
    logoUri: row.logo_uri,
    signatureUri: row.signature_uri,
    invoicePrefix: row.invoice_prefix,
    nextInvoiceNumber: row.next_invoice_number,
    isDefault: row.is_default === 1,
    syncId: row.sync_id,
    syncStatus: row.sync_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getBusinessesByUser(userId: string): Promise<Business[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<BusinessRow>(
    'SELECT * FROM businesses WHERE user_id = ? ORDER BY is_default DESC, created_at ASC',
    [userId]
  );
  return rows.map(mapBusiness);
}

export async function getBusinessById(
  businessId: string,
  userId?: string
): Promise<Business | null> {
  const db = await getDatabase();
  const row = userId
    ? await db.getFirstAsync<BusinessRow>(
        'SELECT * FROM businesses WHERE id = ? AND user_id = ?',
        [businessId, userId]
      )
    : await db.getFirstAsync<BusinessRow>(
        'SELECT * FROM businesses WHERE id = ?',
        [businessId]
      );
  return row ? mapBusiness(row) : null;
}

export interface BusinessInput {
  businessName: string;
  ownerName: string;
  gstin: string;
  address: string;
  state: string;
  stateCode: string;
  phone: string;
  email: string;
  logoUri?: string | null;
  signatureUri?: string | null;
  invoicePrefix: string;
  nextInvoiceNumber?: number;
}

export async function createBusiness(
  userId: string,
  input: BusinessInput
): Promise<Business> {
  const now = nowISO();
  const id = generateId();
  const syncId = generateId();

  return runInTransaction(async (db) => {
    const existingCount = await db.getFirstAsync<{ cnt: number }>(
      'SELECT COUNT(*) as cnt FROM businesses WHERE user_id = ?',
      [userId]
    );
    const isDefault = (existingCount?.cnt ?? 0) === 0 ? 1 : 0;
    const prefix = (input.invoicePrefix || 'INV').trim().toUpperCase();

    await db.runAsync(
      `INSERT INTO businesses (
        id, user_id, business_name, owner_name, gstin, address, state, state_code,
        phone, email, logo_uri, signature_uri, invoice_prefix, next_invoice_number,
        is_default, sync_id, sync_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      [
        id,
        userId,
        input.businessName.trim(),
        input.ownerName.trim(),
        input.gstin.trim().toUpperCase(),
        input.address.trim(),
        input.state.trim(),
        input.stateCode.trim().padStart(2, '0'),
        input.phone.trim(),
        input.email.trim(),
        input.logoUri ?? null,
        input.signatureUri ?? null,
        prefix,
        input.nextInvoiceNumber ?? 1,
        isDefault,
        syncId,
        now,
        now,
      ]
    );

    await db.runAsync(
      `INSERT INTO business_settings (id, business_id, invoice_template, sync_status, updated_at)
       VALUES (?, ?, 'classic', 'pending', ?)`,
      [generateId(), id, now]
    );

    await db.runAsync(
      `INSERT INTO gst_settings (id, business_id, enabled_rates, allow_custom_rates, max_custom_rate, default_tax_mode, enable_round_off, sync_status, updated_at)
       VALUES (?, ?, '[0,5,12,18,28]', 1, 100, 'exclusive', 1, 'pending', ?)`,
      [generateId(), id, now]
    );

    const created = await db.getFirstAsync<BusinessRow>(
      'SELECT * FROM businesses WHERE id = ?',
      [id]
    );
    return mapBusiness(created!);
  });
}

export async function updateBusiness(
  userId: string,
  businessId: string,
  input: Partial<BusinessInput>
): Promise<Business> {
  const db = await getDatabase();
  const current = await getBusinessById(businessId, userId);
  if (!current) throw new Error('Business profile not found.');

  const now = nowISO();
  await db.runAsync(
    `UPDATE businesses SET
      business_name = ?,
      owner_name = ?,
      gstin = ?,
      address = ?,
      state = ?,
      state_code = ?,
      phone = ?,
      email = ?,
      logo_uri = ?,
      signature_uri = ?,
      invoice_prefix = ?,
      next_invoice_number = ?,
      sync_status = 'pending',
      updated_at = ?
    WHERE id = ? AND user_id = ?`,
    [
      (input.businessName ?? current.businessName).trim(),
      (input.ownerName ?? current.ownerName).trim(),
      (input.gstin ?? current.gstin).trim().toUpperCase(),
      (input.address ?? current.address).trim(),
      (input.state ?? current.state).trim(),
      (input.stateCode ?? current.stateCode).trim().padStart(2, '0'),
      (input.phone ?? current.phone).trim(),
      (input.email ?? current.email).trim(),
      input.logoUri !== undefined ? input.logoUri : current.logoUri,
      input.signatureUri !== undefined
        ? input.signatureUri
        : current.signatureUri,
      (input.invoicePrefix ?? current.invoicePrefix).trim().toUpperCase(),
      input.nextInvoiceNumber ?? current.nextInvoiceNumber,
      now,
      businessId,
      userId,
    ]
  );

  const updated = await getBusinessById(businessId, userId);
  return updated!;
}

export async function setDefaultBusiness(
  userId: string,
  businessId: string
): Promise<void> {
  await runInTransaction(async (db) => {
    await db.runAsync('UPDATE businesses SET is_default = 0 WHERE user_id = ?', [
      userId,
    ]);
    await db.runAsync(
      "UPDATE businesses SET is_default = 1, sync_status = 'pending', updated_at = ? WHERE id = ? AND user_id = ?",
      [nowISO(), businessId, userId]
    );
  });
}

export async function getBusinessSettings(
  businessId: string
): Promise<BusinessSettings> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{
    id: string;
    business_id: string;
    invoice_template: InvoiceTemplateType;
    bank_name: string;
    account_number: string;
    ifsc_code: string;
    upi_id: string;
    default_payment_terms: string;
    terms_and_conditions: string;
    sync_status: 'pending' | 'synced' | 'error';
    updated_at: string;
  }>('SELECT * FROM business_settings WHERE business_id = ?', [businessId]);

  if (!row) {
    const id = generateId();
    const now = nowISO();
    await db.runAsync(
      `INSERT INTO business_settings (id, business_id, invoice_template, sync_status, updated_at)
       VALUES (?, ?, 'classic', 'pending', ?)`,
      [id, businessId, now]
    );
    return {
      id,
      businessId,
      invoiceTemplate: 'classic',
      bankName: '',
      accountNumber: '',
      ifscCode: '',
      upiId: '',
      defaultPaymentTerms: 'Due on receipt',
      termsAndConditions:
        '1. Goods once sold will not be taken back.\n2. Subject to local jurisdiction.',
      syncStatus: 'pending',
      updatedAt: now,
    };
  }

  return {
    id: row.id,
    businessId: row.business_id,
    invoiceTemplate: row.invoice_template,
    bankName: row.bank_name,
    accountNumber: row.account_number,
    ifscCode: row.ifsc_code,
    upiId: row.upi_id,
    defaultPaymentTerms: row.default_payment_terms,
    termsAndConditions: row.terms_and_conditions,
    syncStatus: row.sync_status,
    updatedAt: row.updated_at,
  };
}

export async function updateBusinessSettings(
  businessId: string,
  input: Partial<Omit<BusinessSettings, 'id' | 'businessId' | 'syncStatus' | 'updatedAt'>>
): Promise<BusinessSettings> {
  const db = await getDatabase();
  const current = await getBusinessSettings(businessId);
  const now = nowISO();

  await db.runAsync(
    `UPDATE business_settings SET
      invoice_template = ?,
      bank_name = ?,
      account_number = ?,
      ifsc_code = ?,
      upi_id = ?,
      default_payment_terms = ?,
      terms_and_conditions = ?,
      sync_status = 'pending',
      updated_at = ?
    WHERE business_id = ?`,
    [
      input.invoiceTemplate ?? current.invoiceTemplate,
      (input.bankName ?? current.bankName).trim(),
      (input.accountNumber ?? current.accountNumber).trim(),
      (input.ifscCode ?? current.ifscCode).trim().toUpperCase(),
      (input.upiId ?? current.upiId).trim(),
      (input.defaultPaymentTerms ?? current.defaultPaymentTerms).trim(),
      (input.termsAndConditions ?? current.termsAndConditions).trim(),
      now,
      businessId,
    ]
  );

  return getBusinessSettings(businessId);
}

export async function getGstSettings(businessId: string): Promise<GstSettings> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{
    id: string;
    business_id: string;
    enabled_rates: string;
    allow_custom_rates: number;
    max_custom_rate: number;
    default_tax_mode: TaxMode;
    enable_round_off: number;
    sync_status: 'pending' | 'synced' | 'error';
    updated_at: string;
  }>('SELECT * FROM gst_settings WHERE business_id = ?', [businessId]);

  if (!row) {
    const id = generateId();
    const now = nowISO();
    await db.runAsync(
      `INSERT INTO gst_settings (id, business_id, enabled_rates, allow_custom_rates, max_custom_rate, default_tax_mode, enable_round_off, sync_status, updated_at)
       VALUES (?, ?, '[0,5,12,18,28]', 1, 100, 'exclusive', 1, 'pending', ?)`,
      [id, businessId, now]
    );
    return {
      id,
      businessId,
      enabledRates: [0, 5, 12, 18, 28],
      allowCustomRates: true,
      maxCustomRate: 100,
      defaultTaxMode: 'exclusive',
      enableRoundOff: true,
      syncStatus: 'pending',
      updatedAt: now,
    };
  }

  let parsedRates: number[] = [0, 5, 12, 18, 28];
  try {
    const parsed = JSON.parse(row.enabled_rates);
    if (Array.isArray(parsed) && parsed.length > 0) {
      parsedRates = parsed.map(Number).filter((n) => Number.isFinite(n));
    }
  } catch {
    parsedRates = [0, 5, 12, 18, 28];
  }

  return {
    id: row.id,
    businessId: row.business_id,
    enabledRates: parsedRates,
    allowCustomRates: row.allow_custom_rates === 1,
    maxCustomRate: row.max_custom_rate,
    defaultTaxMode: row.default_tax_mode,
    enableRoundOff: row.enable_round_off === 1,
    syncStatus: row.sync_status,
    updatedAt: row.updated_at,
  };
}

export async function updateGstSettings(
  businessId: string,
  input: Partial<Omit<GstSettings, 'id' | 'businessId' | 'syncStatus' | 'updatedAt'>>
): Promise<GstSettings> {
  const db = await getDatabase();
  const current = await getGstSettings(businessId);
  const now = nowISO();

  const nextRates = (input.enabledRates ?? current.enabledRates)
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n >= 0)
    .sort((a, b) => a - b);

  await db.runAsync(
    `UPDATE gst_settings SET
      enabled_rates = ?,
      allow_custom_rates = ?,
      max_custom_rate = ?,
      default_tax_mode = ?,
      enable_round_off = ?,
      sync_status = 'pending',
      updated_at = ?
    WHERE business_id = ?`,
    [
      JSON.stringify(nextRates.length > 0 ? nextRates : [0, 5, 12, 18, 28]),
      (input.allowCustomRates ?? current.allowCustomRates) ? 1 : 0,
      input.maxCustomRate ?? current.maxCustomRate,
      input.defaultTaxMode ?? current.defaultTaxMode,
      (input.enableRoundOff ?? current.enableRoundOff) ? 1 : 0,
      now,
      businessId,
    ]
  );

  return getGstSettings(businessId);
}
