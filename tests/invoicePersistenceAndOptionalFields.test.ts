import { describe, expect, it, vi, beforeEach } from 'vitest';
import { validateGSTIN, validatePhone } from '../src/utils/validators';

interface CapturedSqlCall {
  sql: string;
  params: unknown[];
}

function splitTopLevelCsv(input: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let inSingleQuote = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "'" && input[i - 1] !== '\\') {
      inSingleQuote = !inSingleQuote;
      current += ch;
      continue;
    }
    if (!inSingleQuote) {
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === ',' && depth === 0) {
        parts.push(current.trim());
        current = '';
        continue;
      }
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function countPlaceholders(sql: string): number {
  let count = 0;
  let inSingleQuote = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'" && sql[i - 1] !== '\\') {
      inSingleQuote = !inSingleQuote;
      continue;
    }
    if (!inSingleQuote && ch === '?') {
      count++;
    }
  }
  return count;
}

function assertSqlCountsMatch(call: CapturedSqlCall) {
  const normalized = call.sql.replace(/\s+/g, ' ').trim();
  const placeholderCount = countPlaceholders(normalized);
  expect(call.params.length).toBe(placeholderCount);

  const insertMatch = normalized.match(
    /^INSERT INTO\s+\w+\s*\(([^)]+)\)\s*VALUES\s*\((.+)\)$/i
  );
  if (insertMatch) {
    const cols = splitTopLevelCsv(insertMatch[1]);
    const vals = splitTopLevelCsv(insertMatch[2]);
    expect(vals.length).toBe(cols.length);
  }
}

const capturedCalls: CapturedSqlCall[] = [];

const mockDb = {
  getFirstAsync: vi.fn(async (sql: string, params: unknown[] = []) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.startsWith('SELECT id FROM invoices')) {
      return null;
    }
    if (q.startsWith('SELECT stock_quantity FROM products')) {
      return { stock_quantity: 50 };
    }
    if (q.startsWith('SELECT * FROM invoices WHERE id = ? AND business_id = ?')) {
      return {
        id: params[0],
        business_id: params[1],
        customer_id: null,
        invoice_number: 'INV-0001',
        invoice_date: '2026-12-13',
        due_date: null,
        place_of_supply: 'Maharashtra',
        place_of_supply_code: '27',
        supply_type: 'intra_state',
        customer_name: 'Walk-in Buyer',
        customer_gstin: '',
        customer_pan: '',
        customer_address: '',
        customer_phone: '',
        consignee_same_as_buyer: 1,
        consignee_name: '',
        consignee_address: '',
        consignee_phone: '',
        consignee_gstin: '',
        consignee_state: '',
        consignee_state_code: '',
        delivery_mode: 'Self Pickup',
        vehicle_number: '',
        eway_bill_number: '',
        payment_mode: 'Cash',
        payment_status: 'paid',
        subtotal: 100,
        total_discount: 0,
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
        notes: '',
        is_cancelled: 0,
        cancel_reason: null,
        sync_id: 'sync-1',
        sync_status: 'pending',
        created_at: '2026-12-13T00:00:00.000Z',
        updated_at: '2026-12-13T00:00:00.000Z',
      };
    }
    if (q.startsWith('SELECT * FROM invoices WHERE id = ?')) {
      return {
        id: params[0],
        business_id: 'biz-1',
        customer_id: null,
        invoice_number: 'INV-0001',
        invoice_date: '2026-12-13',
        due_date: null,
        place_of_supply: 'Maharashtra',
        place_of_supply_code: '27',
        supply_type: 'intra_state',
        customer_name: 'Walk-in Buyer',
        customer_gstin: '',
        customer_pan: '',
        customer_address: '',
        customer_phone: '',
        consignee_same_as_buyer: 1,
        consignee_name: '',
        consignee_address: '',
        consignee_phone: '',
        consignee_gstin: '',
        consignee_state: '',
        consignee_state_code: '',
        delivery_mode: 'Self Pickup',
        vehicle_number: '',
        eway_bill_number: '',
        payment_mode: 'Cash',
        payment_status: 'paid',
        subtotal: 100,
        total_discount: 0,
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
        notes: '',
        is_cancelled: 0,
        cancel_reason: null,
        sync_id: 'sync-1',
        sync_status: 'pending',
        created_at: '2026-12-13T00:00:00.000Z',
        updated_at: '2026-12-13T00:00:00.000Z',
      };
    }
    return null;
  }),
  getAllAsync: vi.fn(async () => []),
  runAsync: vi.fn(async (sql: string, params: unknown[] = []) => {
    capturedCalls.push({ sql, params });
    return { changes: 1, lastInsertRowId: 1 };
  }),
};

vi.mock('../src/db/database', () => ({
  getDatabase: vi.fn(async () => mockDb),
  runInTransaction: vi.fn(async (fn: (db: typeof mockDb) => Promise<unknown>) =>
    fn(mockDb)
  ),
}));

vi.mock('../src/db/repositories/businessRepository', () => ({
  getBusinessById: vi.fn(async () => ({
    id: 'biz-1',
    userId: 'user-1',
    businessName: 'Test Store',
    ownerName: 'Owner',
    gstin: '',
    address: 'Mumbai',
    state: 'Maharashtra',
    stateCode: '27',
    phone: '9876543210',
    email: '',
    logoUri: null,
    signatureUri: null,
    invoicePrefix: 'INV',
    nextInvoiceNumber: 1,
    isDefault: true,
    syncId: 'biz-sync-1',
    syncStatus: 'pending',
    createdAt: '2026-12-13T00:00:00.000Z',
    updatedAt: '2026-12-13T00:00:00.000Z',
  })),
  getGstSettings: vi.fn(async () => ({
    id: 'gst-1',
    businessId: 'biz-1',
    enabledRates: [0, 5, 12, 18, 28],
    allowCustomRates: true,
    maxCustomRate: 100,
    defaultTaxMode: 'exclusive',
    enableRoundOff: true,
    syncStatus: 'pending',
    updatedAt: '2026-12-13T00:00:00.000Z',
  })),
}));

vi.mock('../src/utils/id', () => ({
  generateId: vi.fn(() => 'id-' + Math.random().toString(36).slice(2, 10)),
}));

describe('Optional Phone & GSTIN Validators', () => {
  it('allows blank phone and blank GSTIN by default', () => {
    expect(validatePhone('')).toEqual({ valid: true, normalized: '' });
    expect(validatePhone('   ')).toEqual({ valid: true, normalized: '' });
    expect(validatePhone('', false)).toEqual({ valid: true, normalized: '' });
    expect(validateGSTIN('')).toEqual({ valid: true });
    expect(validateGSTIN('   ', false)).toEqual({ valid: true });
  });

  it('requires phone only when required=true is passed', () => {
    expect(validatePhone('', true).valid).toBe(false);
    expect(validatePhone('9876543210', true)).toEqual({
      valid: true,
      normalized: '9876543210',
    });
  });

  it('still validates format when non-empty phone or GSTIN is entered', () => {
    expect(validatePhone('12345', false).valid).toBe(false);
    expect(validatePhone('+91 98765-43210', false)).toEqual({
      valid: true,
      normalized: '9876543210',
    });
    expect(validateGSTIN('BADGSTIN', false).valid).toBe(false);
  });
});

describe('Invoice SQL Persistence', () => {
  beforeEach(() => {
    capturedCalls.length = 0;
    vi.clearAllMocks();
  });

  it('matches all 45 columns, placeholders, and params in createInvoice with blank phone and GSTIN', async () => {
    const { createInvoice } = await import(
      '../src/db/repositories/invoiceRepository'
    );

    const saved = await createInvoice('biz-1', 'user-1', {
      customerId: null,
      customerName: 'Walk-in Buyer',
      customerGstin: '',
      customerAddress: '',
      customerPhone: '',
      invoiceDate: '2026-12-13',
      placeOfSupply: 'Maharashtra',
      placeOfSupplyCode: '27',
      initialPaidAmount: 118,
      notes: 'Thank you',
      items: [
        {
          productId: 'prod-1',
          productName: 'LED Bulb',
          hsnSacCode: '8539',
          quantity: 1,
          unit: 'PCS',
          unitPrice: 100,
          discount: 0,
          gstRate: 18,
          taxMode: 'exclusive',
        },
      ],
    });

    expect(saved.invoiceNumber).toBe('INV-0001');
    expect(capturedCalls.length).toBeGreaterThanOrEqual(6);

    const invoiceInsert = capturedCalls.find((c) =>
      /INSERT INTO invoices\b/i.test(c.sql)
    );
    expect(invoiceInsert).toBeDefined();

    const normalized = invoiceInsert!.sql.replace(/\s+/g, ' ').trim();
    const match = normalized.match(
      /^INSERT INTO invoices\s*\(([^)]+)\)\s*VALUES\s*\((.+)\)$/i
    );
    expect(match).not.toBeNull();
    const cols = splitTopLevelCsv(match![1]);
    const vals = splitTopLevelCsv(match![2]);
    expect(cols.length).toBe(45);
    expect(vals.length).toBe(45);
    expect(invoiceInsert!.params.length).toBe(countPlaceholders(normalized));
    expect(invoiceInsert!.params.length).toBe(42);

    for (const call of capturedCalls) {
      assertSqlCountsMatch(call);
    }
  });

  it('matches all placeholders and params in updateInvoiceWithAudit with blank phone and GSTIN', async () => {
    const { updateInvoiceWithAudit } = await import(
      '../src/db/repositories/invoiceRepository'
    );

    await updateInvoiceWithAudit(
      'biz-1',
      'inv-1',
      'user-1',
      {
        customerId: null,
        customerName: 'Updated Buyer',
        customerGstin: '',
        customerAddress: '',
        customerPhone: '',
        invoiceDate: '2026-12-13',
        placeOfSupply: 'Maharashtra',
        placeOfSupplyCode: '27',
        notes: 'Updated note',
        items: [
          {
            productId: 'prod-1',
            productName: 'LED Bulb',
            hsnSacCode: '8539',
            quantity: 2,
            unit: 'PCS',
            unitPrice: 100,
            discount: 0,
            gstRate: 18,
            taxMode: 'exclusive',
          },
        ],
      },
      'Quantity revised'
    );

    expect(capturedCalls.length).toBeGreaterThanOrEqual(4);
    for (const call of capturedCalls) {
      assertSqlCountsMatch(call);
    }
  });
});
