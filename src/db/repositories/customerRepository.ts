import { getDatabase } from '../database';
import { Customer, Invoice } from '../../types/models';
import { generateId } from '../../utils/id';
import { nowISO } from '../../utils/dateUtils';
import { round2 } from '../../utils/gstCalculator';

interface CustomerRow {
  id: string;
  business_id: string;
  name: string;
  gstin: string;
  billing_address: string;
  state: string;
  state_code: string;
  phone: string;
  email: string;
  sync_id: string;
  sync_status: 'pending' | 'synced' | 'error';
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapCustomer(row: CustomerRow): Customer {
  return {
    id: row.id,
    businessId: row.business_id,
    name: row.name,
    gstin: row.gstin,
    billingAddress: row.billing_address,
    state: row.state,
    stateCode: row.state_code,
    phone: row.phone,
    email: row.email,
    syncId: row.sync_id,
    syncStatus: row.sync_status,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface CustomerInput {
  name: string;
  gstin?: string;
  billingAddress?: string;
  state: string;
  stateCode: string;
  phone: string;
  email?: string;
}

export async function listCustomers(
  businessId: string,
  search = ''
): Promise<(Customer & { pendingAmount: number; totalBilled: number })[]> {
  const db = await getDatabase();
  const q = search.trim().toLowerCase();

  const rows = await db.getAllAsync<
    CustomerRow & { pending_amount: number | null; total_billed: number | null }
  >(
    `SELECT c.*,
      COALESCE(SUM(CASE WHEN i.is_cancelled = 0 THEN i.balance_due ELSE 0 END), 0) AS pending_amount,
      COALESCE(SUM(CASE WHEN i.is_cancelled = 0 THEN i.final_amount ELSE 0 END), 0) AS total_billed
     FROM customers c
     LEFT JOIN invoices i ON i.customer_id = c.id
     WHERE c.business_id = ? AND c.deleted_at IS NULL
       AND (? = '' OR LOWER(c.name) LIKE ? OR LOWER(c.phone) LIKE ? OR LOWER(c.gstin) LIKE ?)
     GROUP BY c.id
     ORDER BY c.name COLLATE NOCASE ASC`,
    [businessId, q, `%${q}%`, `%${q}%`, `%${q}%`]
  );

  return rows.map((r) => ({
    ...mapCustomer(r),
    pendingAmount: round2(r.pending_amount ?? 0),
    totalBilled: round2(r.total_billed ?? 0),
  }));
}

export async function getCustomerById(
  businessId: string,
  id: string
): Promise<Customer | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<CustomerRow>(
    'SELECT * FROM customers WHERE id = ? AND business_id = ? AND deleted_at IS NULL',
    [id, businessId]
  );
  return row ? mapCustomer(row) : null;
}

export async function createCustomer(
  businessId: string,
  input: CustomerInput
): Promise<Customer> {
  const db = await getDatabase();
  const id = generateId();
  const syncId = generateId();
  const now = nowISO();

  await db.runAsync(
    `INSERT INTO customers (
      id, business_id, name, gstin, billing_address, state, state_code, phone, email,
      sync_id, sync_status, deleted_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?, ?)`,
    [
      id,
      businessId,
      input.name.trim(),
      (input.gstin ?? '').trim().toUpperCase(),
      (input.billingAddress ?? '').trim(),
      input.state.trim(),
      input.stateCode.trim().padStart(2, '0'),
      input.phone.trim(),
      (input.email ?? '').trim(),
      syncId,
      now,
      now,
    ]
  );

  const created = await getCustomerById(businessId, id);
  return created!;
}

export async function updateCustomer(
  businessId: string,
  id: string,
  input: CustomerInput
): Promise<Customer> {
  const db = await getDatabase();
  const now = nowISO();
  await db.runAsync(
    `UPDATE customers SET
      name = ?,
      gstin = ?,
      billing_address = ?,
      state = ?,
      state_code = ?,
      phone = ?,
      email = ?,
      sync_status = 'pending',
      updated_at = ?
    WHERE id = ? AND business_id = ? AND deleted_at IS NULL`,
    [
      input.name.trim(),
      (input.gstin ?? '').trim().toUpperCase(),
      (input.billingAddress ?? '').trim(),
      input.state.trim(),
      input.stateCode.trim().padStart(2, '0'),
      input.phone.trim(),
      (input.email ?? '').trim(),
      now,
      id,
      businessId,
    ]
  );

  const updated = await getCustomerById(businessId, id);
  if (!updated) throw new Error('Customer not found.');
  return updated;
}

export async function deleteCustomer(
  businessId: string,
  id: string
): Promise<void> {
  const db = await getDatabase();
  const now = nowISO();
  await db.runAsync(
    "UPDATE customers SET deleted_at = ?, sync_status = 'pending', updated_at = ? WHERE id = ? AND business_id = ?",
    [now, now, id, businessId]
  );
}

export async function getCustomerHistory(
  businessId: string,
  customerId: string
): Promise<{
  invoices: Invoice[];
  totalBilled: number;
  totalPaid: number;
  pendingAmount: number;
}> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT * FROM invoices
     WHERE customer_id = ? AND business_id = ?
     ORDER BY invoice_date DESC, created_at DESC`,
    [customerId, businessId]
  );

  const invoices: Invoice[] = rows.map((r) => ({
    id: r.id,
    businessId: r.business_id,
    customerId: r.customer_id,
    invoiceNumber: r.invoice_number,
    invoiceDate: r.invoice_date,
    dueDate: r.due_date,
    placeOfSupply: r.place_of_supply,
    placeOfSupplyCode: r.place_of_supply_code,
    supplyType: r.supply_type,
    customerName: r.customer_name,
    customerGstin: r.customer_gstin,
    customerPan: r.customer_pan || '',
    customerAddress: r.customer_address,
    customerPhone: r.customer_phone,
    consigneeSameAsBuyer: r.consignee_same_as_buyer !== 0,
    consigneeName: r.consignee_name || '',
    consigneeAddress: r.consignee_address || '',
    consigneePhone: r.consignee_phone || '',
    consigneeGstin: r.consignee_gstin || '',
    consigneeState: r.consignee_state || '',
    consigneeStateCode: r.consignee_state_code || '',
    deliveryMode: r.delivery_mode || '',
    vehicleNumber: r.vehicle_number || '',
    ewayBillNumber: r.eway_bill_number || '',
    paymentMode: r.payment_mode,
    paymentStatus: r.payment_status,
    subtotal: r.subtotal,
    totalDiscount: r.total_discount,
    taxableValue: r.taxable_value,
    cgstTotal: r.cgst_total,
    sgstTotal: r.sgst_total,
    igstTotal: r.igst_total,
    totalTax: r.total_tax,
    grandTotal: r.grand_total,
    roundOff: r.round_off,
    finalAmount: r.final_amount,
    amountPaid: r.amount_paid,
    balanceDue: r.balance_due,
    notes: r.notes,
    isCancelled: r.is_cancelled === 1,
    cancelReason: r.cancel_reason,
    syncId: r.sync_id,
    syncStatus: r.sync_status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  let totalBilled = 0;
  let totalPaid = 0;
  let pendingAmount = 0;
  for (const inv of invoices) {
    if (!inv.isCancelled) {
      totalBilled = round2(totalBilled + inv.finalAmount);
      totalPaid = round2(totalPaid + inv.amountPaid);
      pendingAmount = round2(pendingAmount + inv.balanceDue);
    }
  }

  return { invoices, totalBilled, totalPaid, pendingAmount };
}
