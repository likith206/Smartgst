import { getDatabase, runInTransaction } from '../database';
import {
  KhataEntry,
  KhataEntryType,
  KhataPartySummary,
} from '../../types/models';
import { generateId } from '../../utils/id';
import { nowISO, todayISO } from '../../utils/dateUtils';
import { round2 } from '../../utils/gstCalculator';

function mapKhataEntry(r: any): KhataEntry {
  return {
    id: r.id,
    businessId: r.business_id,
    customerId: r.customer_id,
    partyName: r.party_name,
    partyPhone: r.party_phone || '',
    partyAddress: r.party_address || '',
    entryType: r.entry_type,
    productId: r.product_id ?? null,
    productName: r.product_name || '',
    quantity: Number(r.quantity ?? 1),
    unit: r.unit || 'PCS',
    rate: Number(r.rate ?? 0),
    amount: Number(r.amount ?? 0),
    entryDate: r.entry_date,
    paymentMode: r.payment_mode || 'Cash',
    notes: r.notes || '',
    invoiceId: r.invoice_id,
    syncId: r.sync_id,
    syncStatus: r.sync_status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export interface CreateKhataEntryInput {
  customerId?: string | null;
  partyName: string;
  partyPhone?: string;
  partyAddress?: string;
  entryType: KhataEntryType;
  productId?: string | null;
  productName?: string;
  quantity?: number;
  unit?: string;
  rate?: number;
  amount: number;
  entryDate?: string;
  paymentMode?: string;
  notes?: string;
  invoiceId?: string | null;
}

export async function createKhataEntry(
  businessId: string,
  input: CreateKhataEntryInput
): Promise<KhataEntry> {
  const amount = round2(Number(input.amount) || 0);
  if (amount <= 0) {
    throw new Error('Amount must be greater than zero.');
  }
  if (!input.partyName.trim()) {
    throw new Error('Customer / Party name is required.');
  }

  const db = await getDatabase();
  const id = generateId();
  const syncId = generateId();
  const now = nowISO();
  const entryDate = input.entryDate || todayISO();

  await db.runAsync(
    `INSERT INTO khata_entries (
      id, business_id, customer_id, party_name, party_phone, party_address,
      entry_type, product_id, product_name, quantity, unit, rate, amount,
      entry_date, payment_mode, notes, invoice_id,
      sync_id, sync_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    [
      id,
      businessId,
      input.customerId ?? null,
      input.partyName.trim(),
      (input.partyPhone ?? '').trim(),
      (input.partyAddress ?? '').trim(),
      input.entryType,
      input.productId ?? null,
      (input.productName ?? '').trim(),
      Math.max(0.001, Number(input.quantity ?? 1) || 1),
      (input.unit || 'PCS').trim().toUpperCase(),
      Math.max(0, round2(Number(input.rate ?? 0) || 0)),
      amount,
      entryDate,
      input.paymentMode || 'Cash',
      (input.notes ?? '').trim(),
      input.invoiceId ?? null,
      syncId,
      now,
      now,
    ]
  );

  const row = await db.getFirstAsync<any>(
    'SELECT * FROM khata_entries WHERE id = ?',
    [id]
  );
  return mapKhataEntry(row);
}

export async function createKhataPurchaseBatch(
  businessId: string,
  party: {
    customerId?: string | null;
    partyName: string;
    partyPhone?: string;
    partyAddress?: string;
    entryDate?: string;
    notes?: string;
  },
  items: {
    productId?: string | null;
    productName: string;
    quantity: number;
    unit: string;
    rate: number;
    amount: number;
  }[]
): Promise<KhataEntry[]> {
  if (!party.partyName.trim()) {
    throw new Error('Customer name is required.');
  }
  if (!items || items.length === 0) {
    throw new Error('Add at least one product.');
  }

  const now = nowISO();
  const entryDate = party.entryDate || todayISO();

  return runInTransaction(async (db) => {
    const created: KhataEntry[] = [];
    for (const item of items) {
      const amount = round2(Number(item.amount) || 0);
      if (amount <= 0 || !item.productName.trim()) continue;
      const id = generateId();
      const syncId = generateId();
      await db.runAsync(
        `INSERT INTO khata_entries (
          id, business_id, customer_id, party_name, party_phone, party_address,
          entry_type, product_id, product_name, quantity, unit, rate, amount,
          entry_date, payment_mode, notes, invoice_id,
          sync_id, sync_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'gave', ?, ?, ?, ?, ?, ?, ?, 'Credit', ?, NULL, ?, 'pending', ?, ?)`,
        [
          id,
          businessId,
          party.customerId ?? null,
          party.partyName.trim(),
          (party.partyPhone ?? '').trim(),
          (party.partyAddress ?? '').trim(),
          item.productId ?? null,
          item.productName.trim(),
          Math.max(0.001, Number(item.quantity) || 1),
          (item.unit || 'PCS').trim().toUpperCase(),
          Math.max(0, round2(Number(item.rate) || 0)),
          amount,
          entryDate,
          (party.notes ?? '').trim(),
          syncId,
          now,
          now,
        ]
      );
      const row = await db.getFirstAsync<any>(
        'SELECT * FROM khata_entries WHERE id = ?',
        [id]
      );
      if (row) created.push(mapKhataEntry(row));
    }
    if (created.length === 0) {
      throw new Error('Enter valid product name and amount.');
    }
    return created;
  });
}

export async function deleteKhataEntry(
  businessId: string,
  entryId: string
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM khata_entries WHERE id = ? AND business_id = ?', [
    entryId,
    businessId,
  ]);
}

export async function listKhataParties(
  businessId: string,
  search = ''
): Promise<{
  totalYouWillGet: number;
  totalYouWillGive: number;
  parties: KhataPartySummary[];
}> {
  const db = await getDatabase();
  const q = search.trim().toLowerCase();

  const rows = await db.getAllAsync<any>(
    `SELECT * FROM khata_entries
     WHERE business_id = ?
     ORDER BY entry_date DESC, created_at DESC`,
    [businessId]
  );

  const map = new Map<string, KhataPartySummary>();

  for (const r of rows) {
    const key = r.customer_id
      ? `cust:${r.customer_id}`
      : `name:${String(r.party_name).trim().toLowerCase()}`;

    const existing = map.get(key);
    const gave = r.entry_type === 'gave' ? Number(r.amount) || 0 : 0;
    const got = r.entry_type === 'got' ? Number(r.amount) || 0 : 0;

    if (existing) {
      existing.totalGave = round2(existing.totalGave + gave);
      existing.totalGot = round2(existing.totalGot + got);
      existing.netBalance = round2(existing.totalGave - existing.totalGot);
      existing.entryCount += 1;
      if (!existing.partyPhone && r.party_phone) {
        existing.partyPhone = r.party_phone;
      }
      if (!existing.partyAddress && r.party_address) {
        existing.partyAddress = r.party_address;
      }
      if (r.entry_date > existing.lastEntryDate) {
        existing.lastEntryDate = r.entry_date;
      }
    } else {
      map.set(key, {
        partyKey: key,
        customerId: r.customer_id ?? null,
        partyName: r.party_name,
        partyPhone: r.party_phone || '',
        partyAddress: r.party_address || '',
        totalGave: round2(gave),
        totalGot: round2(got),
        netBalance: round2(gave - got),
        lastEntryDate: r.entry_date,
        entryCount: 1,
      });
    }
  }

  let totalYouWillGet = 0;
  let totalYouWillGive = 0;

  const allParties = Array.from(map.values());
  for (const p of allParties) {
    if (p.netBalance > 0) {
      totalYouWillGet = round2(totalYouWillGet + p.netBalance);
    } else if (p.netBalance < 0) {
      totalYouWillGive = round2(totalYouWillGive + Math.abs(p.netBalance));
    }
  }

  const filtered = allParties
    .filter(
      (p) =>
        !q ||
        p.partyName.toLowerCase().includes(q) ||
        p.partyPhone.toLowerCase().includes(q) ||
        p.partyAddress.toLowerCase().includes(q)
    )
    .sort((a, b) => b.lastEntryDate.localeCompare(a.lastEntryDate));

  return { totalYouWillGet, totalYouWillGive, parties: filtered };
}

export async function getPartyKhataEntries(
  businessId: string,
  partyKey: string
): Promise<KhataEntry[]> {
  const db = await getDatabase();
  if (partyKey.startsWith('cust:')) {
    const custId = partyKey.slice(5);
    const rows = await db.getAllAsync<any>(
      `SELECT * FROM khata_entries
       WHERE business_id = ? AND customer_id = ?
       ORDER BY entry_date ASC, created_at ASC`,
      [businessId, custId]
    );
    return rows.map(mapKhataEntry);
  }

  const normalizedName = partyKey.startsWith('name:')
    ? partyKey.slice(5)
    : partyKey.toLowerCase();

  const rows = await db.getAllAsync<any>(
    `SELECT * FROM khata_entries
     WHERE business_id = ? AND customer_id IS NULL AND LOWER(TRIM(party_name)) = ?
     ORDER BY entry_date ASC, created_at ASC`,
    [businessId, normalizedName]
  );
  return rows.map(mapKhataEntry);
}
