import { getDatabase, runInTransaction } from '../database';
import {
  AuditLog,
  Invoice,
  InvoiceItem,
  InvoicePaymentStatus,
  InvoiceWithItems,
  Payment,
} from '../../types/models';
import {
  calculateInvoice,
  GstCalculationConfig,
  InvoiceLineInput,
  round2,
} from '../../utils/gstCalculator';
import { generateId } from '../../utils/id';
import { nowISO, todayISO } from '../../utils/dateUtils';
import { getBusinessById, getGstSettings } from './businessRepository';

function mapInvoice(r: any): Invoice {
  return {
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
  };
}

function mapInvoiceItem(r: any): InvoiceItem {
  return {
    id: r.id,
    invoiceId: r.invoice_id,
    productId: r.product_id,
    productName: r.product_name,
    hsnSacCode: r.hsn_sac_code,
    quantity: r.quantity,
    unit: r.unit,
    unitPrice: r.unit_price,
    discount: r.discount,
    discountType: r.discount_type,
    taxMode: r.tax_mode,
    gstRate: r.gst_rate,
    taxableValue: r.taxable_value,
    cgstRate: r.cgst_rate,
    sgstRate: r.sgst_rate,
    igstRate: r.igst_rate,
    cgstAmount: r.cgst_amount,
    sgstAmount: r.sgst_amount,
    igstAmount: r.igst_amount,
    lineTotal: r.line_total,
  };
}

export async function getNextInvoiceNumber(businessId: string): Promise<string> {
  const db = await getDatabase();
  const biz = await getBusinessById(businessId);
  if (!biz) throw new Error('Business not found.');

  let seq = biz.nextInvoiceNumber || 1;
  const prefix = biz.invoicePrefix || 'INV';

  while (true) {
    const candidate = `${prefix}-${String(seq).padStart(4, '0')}`;
    const existing = await db.getFirstAsync<{ id: string }>(
      'SELECT id FROM invoices WHERE business_id = ? AND invoice_number = ?',
      [businessId, candidate]
    );
    if (!existing) {
      return candidate;
    }
    seq += 1;
  }
}

export interface CreateInvoiceInput {
  customerId: string | null;
  customerName: string;
  customerGstin?: string;
  customerPan?: string;
  customerAddress?: string;
  customerPhone?: string;
  consigneeSameAsBuyer?: boolean;
  consigneeName?: string;
  consigneeAddress?: string;
  consigneePhone?: string;
  consigneeGstin?: string;
  consigneeState?: string;
  consigneeStateCode?: string;
  invoiceNumber?: string;
  invoiceDate: string;
  dueDate?: string | null;
  placeOfSupply: string;
  placeOfSupplyCode: string;
  deliveryMode?: string;
  vehicleNumber?: string;
  ewayBillNumber?: string;
  paymentMode?: string;
  initialPaidAmount?: number;
  notes?: string;
  items: InvoiceLineInput[];
}

export async function createInvoice(
  businessId: string,
  userId: string | null,
  input: CreateInvoiceInput
): Promise<InvoiceWithItems> {
  if (!input.items || input.items.length === 0) {
    throw new Error('Add at least one product or service to generate an invoice.');
  }

  const business = await getBusinessById(businessId);
  if (!business) throw new Error('Active business profile not found.');
  const gstSettings = await getGstSettings(businessId);

  const gstConfig: GstCalculationConfig = {
    enabledRates: gstSettings.enabledRates,
    allowCustomRates: gstSettings.allowCustomRates,
    maxCustomRate: gstSettings.maxCustomRate,
    defaultTaxMode: gstSettings.defaultTaxMode,
    enableRoundOff: gstSettings.enableRoundOff,
  };

  const calc = calculateInvoice(
    input.items,
    business.stateCode,
    input.placeOfSupplyCode,
    gstConfig
  );

  const invoiceNumber =
    (input.invoiceNumber || '').trim() || (await getNextInvoiceNumber(businessId));

  const paidRaw = Math.max(0, round2(Number(input.initialPaidAmount ?? 0)));
  const amountPaid = Math.min(paidRaw, calc.finalAmount);
  const balanceDue = round2(Math.max(0, calc.finalAmount - amountPaid));

  let paymentStatus: InvoicePaymentStatus = 'unpaid';
  if (calc.finalAmount === 0 || balanceDue === 0) {
    paymentStatus = 'paid';
  } else if (amountPaid > 0) {
    paymentStatus = 'partial';
  }

  const invoiceId = generateId();
  const invoiceSyncId = generateId();
  const now = nowISO();

  return runInTransaction(async (db) => {
    const duplicate = await db.getFirstAsync<{ id: string }>(
      'SELECT id FROM invoices WHERE business_id = ? AND invoice_number = ?',
      [businessId, invoiceNumber]
    );
    if (duplicate) {
      throw new Error(
        `Invoice number "${invoiceNumber}" already exists for this business.`
      );
    }

    await db.runAsync(
      `INSERT INTO invoices (
        id, business_id, customer_id, invoice_number, invoice_date, due_date,
        place_of_supply, place_of_supply_code, supply_type,
        customer_name, customer_gstin, customer_pan, customer_address, customer_phone,
        consignee_same_as_buyer, consignee_name, consignee_address, consignee_phone,
        consignee_gstin, consignee_state, consignee_state_code,
        delivery_mode, vehicle_number, eway_bill_number,
        payment_mode, payment_status,
        subtotal, total_discount, taxable_value, cgst_total, sgst_total, igst_total,
        total_tax, grand_total, round_off, final_amount, amount_paid, balance_due,
        notes, is_cancelled, cancel_reason, sync_id, sync_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, 'pending', ?, ?)`,
      [
        invoiceId,
        businessId,
        input.customerId,
        invoiceNumber,
        input.invoiceDate,
        input.dueDate ?? null,
        input.placeOfSupply,
        input.placeOfSupplyCode.padStart(2, '0'),
        calc.supplyType,
        input.customerName.trim(),
        (input.customerGstin ?? '').trim().toUpperCase(),
        (input.customerPan ?? '').trim().toUpperCase(),
        (input.customerAddress ?? '').trim(),
        (input.customerPhone ?? '').trim(),
        input.consigneeSameAsBuyer === false ? 0 : 1,
        (input.consigneeName ?? '').trim(),
        (input.consigneeAddress ?? '').trim(),
        (input.consigneePhone ?? '').trim(),
        (input.consigneeGstin ?? '').trim().toUpperCase(),
        (input.consigneeState ?? '').trim(),
        (input.consigneeStateCode ?? '').trim(),
        (input.deliveryMode ?? '').trim(),
        (input.vehicleNumber ?? '').trim().toUpperCase(),
        (input.ewayBillNumber ?? '').trim().toUpperCase(),
        input.paymentMode || 'Cash',
        paymentStatus,
        calc.subtotal,
        calc.totalDiscount,
        calc.taxableValue,
        calc.cgstTotal,
        calc.sgstTotal,
        calc.igstTotal,
        calc.totalTax,
        calc.grandTotal,
        calc.roundOff,
        calc.finalAmount,
        amountPaid,
        balanceDue,
        (input.notes ?? '').trim(),
        invoiceSyncId,
        now,
        now,
      ]
    );

    const savedItems: InvoiceItem[] = [];

    for (const line of calc.lines) {
      const itemId = generateId();
      await db.runAsync(
        `INSERT INTO invoice_items (
          id, invoice_id, product_id, product_name, hsn_sac_code, quantity, unit,
          unit_price, discount, discount_type, tax_mode, gst_rate, taxable_value,
          cgst_rate, sgst_rate, igst_rate, cgst_amount, sgst_amount, igst_amount, line_total
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          itemId,
          invoiceId,
          line.productId ?? null,
          line.productName.trim(),
          (line.hsnSacCode ?? '').trim(),
          line.quantity,
          line.unit || 'PCS',
          line.unitPrice,
          line.discount,
          line.discountType,
          line.taxMode,
          line.gstRate,
          line.taxableValue,
          line.cgstRate,
          line.sgstRate,
          line.igstRate,
          line.cgstAmount,
          line.sgstAmount,
          line.igstAmount,
          line.lineTotal,
        ]
      );

      savedItems.push({
        id: itemId,
        invoiceId,
        productId: line.productId ?? null,
        productName: line.productName.trim(),
        hsnSacCode: (line.hsnSacCode ?? '').trim(),
        quantity: line.quantity,
        unit: line.unit || 'PCS',
        unitPrice: line.unitPrice,
        discount: line.discount,
        discountType: line.discountType,
        taxMode: line.taxMode,
        gstRate: line.gstRate,
        taxableValue: line.taxableValue,
        cgstRate: line.cgstRate,
        sgstRate: line.sgstRate,
        igstRate: line.igstRate,
        cgstAmount: line.cgstAmount,
        sgstAmount: line.sgstAmount,
        igstAmount: line.igstAmount,
        lineTotal: line.lineTotal,
      });

      if (line.productId) {
        const prod = await db.getFirstAsync<{ stock_quantity: number }>(
          'SELECT stock_quantity FROM products WHERE id = ? AND business_id = ?',
          [line.productId, businessId]
        );
        if (prod) {
          const nextStock = Math.max(0, prod.stock_quantity - line.quantity);
          await db.runAsync(
            "UPDATE products SET stock_quantity = ?, sync_status = 'pending', updated_at = ? WHERE id = ? AND business_id = ?",
            [nextStock, now, line.productId, businessId]
          );
          await db.runAsync(
            `INSERT INTO inventory_transactions (
              id, business_id, product_id, invoice_id, transaction_type,
              quantity_change, balance_after, notes, sync_id, sync_status, created_at
            ) VALUES (?, ?, ?, ?, 'sale', ?, ?, ?, ?, 'pending', ?)`,
            [
              generateId(),
              businessId,
              line.productId,
              invoiceId,
              -line.quantity,
              nextStock,
              `Sold via ${invoiceNumber}`,
              generateId(),
              now,
            ]
          );
        }
      }
    }

    if (amountPaid > 0) {
      await db.runAsync(
        `INSERT INTO payments (
          id, business_id, invoice_id, customer_id, amount, payment_mode,
          payment_date, reference_number, notes, sync_id, sync_status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, 'pending', ?)`,
        [
          generateId(),
          businessId,
          invoiceId,
          input.customerId,
          amountPaid,
          input.paymentMode || 'Cash',
          input.invoiceDate,
          `Initial payment for ${invoiceNumber}`,
          generateId(),
          now,
        ]
      );
    }

    await db.runAsync(
      "UPDATE businesses SET next_invoice_number = next_invoice_number + 1, sync_status = 'pending', updated_at = ? WHERE id = ?",
      [now, businessId]
    );

    await db.runAsync(
      `INSERT INTO audit_logs (
        id, business_id, entity_type, entity_id, action, previous_data, new_data, performed_by, created_at
      ) VALUES (?, ?, 'invoice', ?, 'CREATE', NULL, ?, ?, ?)`,
      [
        generateId(),
        businessId,
        invoiceId,
        JSON.stringify({
          invoiceNumber,
          finalAmount: calc.finalAmount,
          paymentStatus,
          itemCount: savedItems.length,
        }),
        userId,
        now,
      ]
    );

    const invRow = await db.getFirstAsync<any>(
      'SELECT * FROM invoices WHERE id = ?',
      [invoiceId]
    );

    return {
      ...mapInvoice(invRow),
      items: savedItems,
    };
  });
}

export async function updateInvoiceWithAudit(
  businessId: string,
  invoiceId: string,
  userId: string | null,
  input: Omit<CreateInvoiceInput, 'invoiceNumber' | 'initialPaidAmount'>,
  editReason: string
): Promise<InvoiceWithItems> {
  if (!input.items || input.items.length === 0) {
    throw new Error('Invoice must have at least one item.');
  }

  const existingFull = await getInvoiceWithItems(businessId, invoiceId);
  if (!existingFull) throw new Error('Invoice not found.');
  if (existingFull.isCancelled) {
    throw new Error('Cancelled invoices cannot be edited. Create a duplicate instead.');
  }

  const business = await getBusinessById(existingFull.businessId);
  if (!business) throw new Error('Business not found.');
  const gstSettings = await getGstSettings(existingFull.businessId);

  const calc = calculateInvoice(
    input.items,
    business.stateCode,
    input.placeOfSupplyCode,
    {
      enabledRates: gstSettings.enabledRates,
      allowCustomRates: gstSettings.allowCustomRates,
      maxCustomRate: gstSettings.maxCustomRate,
      defaultTaxMode: gstSettings.defaultTaxMode,
      enableRoundOff: gstSettings.enableRoundOff,
    }
  );

  const now = nowISO();
  const amountPaid = Math.min(existingFull.amountPaid, calc.finalAmount);
  const balanceDue = round2(Math.max(0, calc.finalAmount - amountPaid));
  let paymentStatus: InvoicePaymentStatus = 'unpaid';
  if (calc.finalAmount === 0 || balanceDue === 0) {
    paymentStatus = 'paid';
  } else if (amountPaid > 0) {
    paymentStatus = 'partial';
  }

  return runInTransaction(async (db) => {
    // Restore previous item stock before applying revised item quantities
    for (const oldItem of existingFull.items) {
      if (oldItem.productId) {
        const prod = await db.getFirstAsync<{ stock_quantity: number }>(
          'SELECT stock_quantity FROM products WHERE id = ? AND business_id = ?',
          [oldItem.productId, existingFull.businessId]
        );
        if (prod) {
          const restored = prod.stock_quantity + oldItem.quantity;
          await db.runAsync(
            "UPDATE products SET stock_quantity = ?, sync_status = 'pending', updated_at = ? WHERE id = ? AND business_id = ?",
            [restored, now, oldItem.productId, existingFull.businessId]
          );
          await db.runAsync(
            `INSERT INTO inventory_transactions (
              id, business_id, product_id, invoice_id, transaction_type,
              quantity_change, balance_after, notes, sync_id, sync_status, created_at
            ) VALUES (?, ?, ?, ?, 'adjustment', ?, ?, ?, ?, 'pending', ?)`,
            [
              generateId(),
              existingFull.businessId,
              oldItem.productId,
              invoiceId,
              oldItem.quantity,
              restored,
              `Revision restore for ${existingFull.invoiceNumber}`,
              generateId(),
              now,
            ]
          );
        }
      }
    }

    await db.runAsync('DELETE FROM invoice_items WHERE invoice_id = ?', [invoiceId]);

    await db.runAsync(
      `UPDATE invoices SET
        customer_id = ?,
        invoice_date = ?,
        due_date = ?,
        place_of_supply = ?,
        place_of_supply_code = ?,
        supply_type = ?,
        customer_name = ?,
        customer_gstin = ?,
        customer_pan = ?,
        customer_address = ?,
        customer_phone = ?,
        consignee_same_as_buyer = ?,
        consignee_name = ?,
        consignee_address = ?,
        consignee_phone = ?,
        consignee_gstin = ?,
        consignee_state = ?,
        consignee_state_code = ?,
        delivery_mode = ?,
        vehicle_number = ?,
        eway_bill_number = ?,
        payment_mode = ?,
        payment_status = ?,
        subtotal = ?,
        total_discount = ?,
        taxable_value = ?,
        cgst_total = ?,
        sgst_total = ?,
        igst_total = ?,
        total_tax = ?,
        grand_total = ?,
        round_off = ?,
        final_amount = ?,
        amount_paid = ?,
        balance_due = ?,
        notes = ?,
        sync_status = 'pending',
        updated_at = ?
      WHERE id = ? AND business_id = ?`,
      [
        input.customerId,
        input.invoiceDate,
        input.dueDate ?? null,
        input.placeOfSupply,
        input.placeOfSupplyCode.padStart(2, '0'),
        calc.supplyType,
        input.customerName.trim(),
        (input.customerGstin ?? '').trim().toUpperCase(),
        (input.customerPan ?? '').trim().toUpperCase(),
        (input.customerAddress ?? '').trim(),
        (input.customerPhone ?? '').trim(),
        input.consigneeSameAsBuyer === false ? 0 : 1,
        (input.consigneeName ?? '').trim(),
        (input.consigneeAddress ?? '').trim(),
        (input.consigneePhone ?? '').trim(),
        (input.consigneeGstin ?? '').trim().toUpperCase(),
        (input.consigneeState ?? '').trim(),
        (input.consigneeStateCode ?? '').trim(),
        (input.deliveryMode ?? '').trim(),
        (input.vehicleNumber ?? '').trim().toUpperCase(),
        (input.ewayBillNumber ?? '').trim().toUpperCase(),
        input.paymentMode || existingFull.paymentMode || 'Cash',
        paymentStatus,
        calc.subtotal,
        calc.totalDiscount,
        calc.taxableValue,
        calc.cgstTotal,
        calc.sgstTotal,
        calc.igstTotal,
        calc.totalTax,
        calc.grandTotal,
        calc.roundOff,
        calc.finalAmount,
        amountPaid,
        balanceDue,
        (input.notes ?? '').trim(),
        now,
        invoiceId,
        businessId,
      ]
    );

    const savedItems: InvoiceItem[] = [];
    for (const line of calc.lines) {
      const itemId = generateId();
      await db.runAsync(
        `INSERT INTO invoice_items (
          id, invoice_id, product_id, product_name, hsn_sac_code, quantity, unit,
          unit_price, discount, discount_type, tax_mode, gst_rate, taxable_value,
          cgst_rate, sgst_rate, igst_rate, cgst_amount, sgst_amount, igst_amount, line_total
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          itemId,
          invoiceId,
          line.productId ?? null,
          line.productName.trim(),
          (line.hsnSacCode ?? '').trim(),
          line.quantity,
          line.unit || 'PCS',
          line.unitPrice,
          line.discount,
          line.discountType,
          line.taxMode,
          line.gstRate,
          line.taxableValue,
          line.cgstRate,
          line.sgstRate,
          line.igstRate,
          line.cgstAmount,
          line.sgstAmount,
          line.igstAmount,
          line.lineTotal,
        ]
      );
      savedItems.push({
        id: itemId,
        invoiceId,
        productId: line.productId ?? null,
        productName: line.productName.trim(),
        hsnSacCode: (line.hsnSacCode ?? '').trim(),
        quantity: line.quantity,
        unit: line.unit || 'PCS',
        unitPrice: line.unitPrice,
        discount: line.discount,
        discountType: line.discountType,
        taxMode: line.taxMode,
        gstRate: line.gstRate,
        taxableValue: line.taxableValue,
        cgstRate: line.cgstRate,
        sgstRate: line.sgstRate,
        igstRate: line.igstRate,
        cgstAmount: line.cgstAmount,
        sgstAmount: line.sgstAmount,
        igstAmount: line.igstAmount,
        lineTotal: line.lineTotal,
      });

      if (line.productId) {
        const prod = await db.getFirstAsync<{ stock_quantity: number }>(
          'SELECT stock_quantity FROM products WHERE id = ? AND business_id = ?',
          [line.productId, existingFull.businessId]
        );
        if (prod) {
          const nextStock = Math.max(0, prod.stock_quantity - line.quantity);
          await db.runAsync(
            "UPDATE products SET stock_quantity = ?, sync_status = 'pending', updated_at = ? WHERE id = ? AND business_id = ?",
            [nextStock, now, line.productId, existingFull.businessId]
          );
          await db.runAsync(
            `INSERT INTO inventory_transactions (
              id, business_id, product_id, invoice_id, transaction_type,
              quantity_change, balance_after, notes, sync_id, sync_status, created_at
            ) VALUES (?, ?, ?, ?, 'sale', ?, ?, ?, ?, 'pending', ?)`,
            [
              generateId(),
              existingFull.businessId,
              line.productId,
              invoiceId,
              -line.quantity,
              nextStock,
              `Revised sale ${existingFull.invoiceNumber}`,
              generateId(),
              now,
            ]
          );
        }
      }
    }

    await db.runAsync(
      `INSERT INTO audit_logs (
        id, business_id, entity_type, entity_id, action, previous_data, new_data, performed_by, created_at
      ) VALUES (?, ?, 'invoice', ?, 'EDIT_AUDITED', ?, ?, ?, ?)`,
      [
        generateId(),
        existingFull.businessId,
        invoiceId,
        JSON.stringify(existingFull),
        JSON.stringify({ reason: editReason, finalAmount: calc.finalAmount, items: savedItems }),
        userId,
        now,
      ]
    );

    const invRow = await db.getFirstAsync<any>(
      'SELECT * FROM invoices WHERE id = ?',
      [invoiceId]
    );
    return { ...mapInvoice(invRow), items: savedItems };
  });
}

export async function listInvoices(
  businessId: string,
  filters?: {
    search?: string;
    status?: 'all' | InvoicePaymentStatus;
    startDate?: string;
    endDate?: string;
    limit?: number;
  }
): Promise<Invoice[]> {
  const db = await getDatabase();
  const q = (filters?.search ?? '').trim().toLowerCase();
  const status = filters?.status ?? 'all';
  const startDate = filters?.startDate ?? '';
  const endDate = filters?.endDate ?? '';
  const limit = filters?.limit ?? 500;

  const rows = await db.getAllAsync<any>(
    `SELECT * FROM invoices
     WHERE business_id = ?
       AND (? = '' OR LOWER(invoice_number) LIKE ? OR LOWER(customer_name) LIKE ?)
       AND (? = 'all' OR payment_status = ?)
       AND (? = '' OR invoice_date >= ?)
       AND (? = '' OR invoice_date <= ?)
     ORDER BY invoice_date DESC, created_at DESC
     LIMIT ?`,
    [
      businessId,
      q,
      `%${q}%`,
      `%${q}%`,
      status,
      status,
      startDate,
      startDate,
      endDate,
      endDate,
      limit,
    ]
  );

  return rows.map(mapInvoice);
}

export async function getInvoiceWithItems(
  businessId: string,
  invoiceId: string
): Promise<InvoiceWithItems | null> {
  const db = await getDatabase();
  const invRow = await db.getFirstAsync<any>(
    'SELECT * FROM invoices WHERE id = ? AND business_id = ?',
    [invoiceId, businessId]
  );
  if (!invRow) return null;

  const itemRows = await db.getAllAsync<any>(
    'SELECT * FROM invoice_items WHERE invoice_id = ?',
    [invoiceId]
  );

  return {
    ...mapInvoice(invRow),
    items: itemRows.map(mapInvoiceItem),
  };
}

export async function cancelInvoice(
  businessId: string,
  invoiceId: string,
  userId: string | null,
  reason: string
): Promise<InvoiceWithItems> {
  const existing = await getInvoiceWithItems(businessId, invoiceId);
  if (!existing) throw new Error('Invoice not found.');
  if (existing.isCancelled) throw new Error('Invoice is already cancelled.');

  const now = nowISO();

  return runInTransaction(async (db) => {
    await db.runAsync(
      `UPDATE invoices SET
        is_cancelled = 1,
        payment_status = 'cancelled',
        cancel_reason = ?,
        balance_due = 0,
        sync_status = 'pending',
        updated_at = ?
      WHERE id = ? AND business_id = ?`,
      [reason.trim() || 'Cancelled by user', now, invoiceId, businessId]
    );

    for (const item of existing.items) {
      if (item.productId) {
        const prod = await db.getFirstAsync<{ stock_quantity: number }>(
          'SELECT stock_quantity FROM products WHERE id = ? AND business_id = ?',
          [item.productId, existing.businessId]
        );
        if (prod) {
          const restored = prod.stock_quantity + item.quantity;
          await db.runAsync(
            "UPDATE products SET stock_quantity = ?, sync_status = 'pending', updated_at = ? WHERE id = ? AND business_id = ?",
            [restored, now, item.productId, existing.businessId]
          );
          await db.runAsync(
            `INSERT INTO inventory_transactions (
              id, business_id, product_id, invoice_id, transaction_type,
              quantity_change, balance_after, notes, sync_id, sync_status, created_at
            ) VALUES (?, ?, ?, ?, 'cancel_restore', ?, ?, ?, ?, 'pending', ?)`,
            [
              generateId(),
              existing.businessId,
              item.productId,
              invoiceId,
              item.quantity,
              restored,
              `Stock restored on cancellation of ${existing.invoiceNumber}`,
              generateId(),
              now,
            ]
          );
        }
      }
    }

    await db.runAsync(
      `INSERT INTO audit_logs (
        id, business_id, entity_type, entity_id, action, previous_data, new_data, performed_by, created_at
      ) VALUES (?, ?, 'invoice', ?, 'CANCEL', ?, ?, ?, ?)`,
      [
        generateId(),
        existing.businessId,
        invoiceId,
        JSON.stringify({ paymentStatus: existing.paymentStatus, balanceDue: existing.balanceDue }),
        JSON.stringify({ paymentStatus: 'cancelled', reason: reason.trim() }),
        userId,
        now,
      ]
    );

    return (await getInvoiceWithItems(businessId, invoiceId))!;
  });
}

export async function recordPayment(
  businessId: string,
  invoiceId: string,
  userId: string | null,
  input: {
    amount: number;
    paymentMode: string;
    paymentDate?: string;
    referenceNumber?: string;
    notes?: string;
  }
): Promise<Invoice> {
  const amount = round2(Number(input.amount) || 0);
  if (amount <= 0) throw new Error('Payment amount must be greater than zero.');

  const now = nowISO();
  const paymentDate = input.paymentDate || todayISO();

  return runInTransaction(async (db) => {
    const invRow = await db.getFirstAsync<any>(
      'SELECT * FROM invoices WHERE id = ? AND business_id = ?',
      [invoiceId, businessId]
    );
    if (!invRow) throw new Error('Invoice not found.');
    if (invRow.is_cancelled === 1) {
      throw new Error('Cannot record payment for a cancelled invoice.');
    }
    if (amount > round2(invRow.balance_due + 0.01)) {
      throw new Error(
        `Payment exceeds balance due (${round2(invRow.balance_due).toFixed(2)}).`
      );
    }

    const nextPaid = round2(Math.min(invRow.final_amount, invRow.amount_paid + amount));
    const nextBalance = round2(Math.max(0, invRow.final_amount - nextPaid));
    const nextStatus: InvoicePaymentStatus =
      nextBalance <= 0.01 ? 'paid' : 'partial';

    await db.runAsync(
      `INSERT INTO payments (
        id, business_id, invoice_id, customer_id, amount, payment_mode,
        payment_date, reference_number, notes, sync_id, sync_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [
        generateId(),
        businessId,
        invoiceId,
        invRow.customer_id,
        amount,
        input.paymentMode || 'Cash',
        paymentDate,
        (input.referenceNumber ?? '').trim(),
        (input.notes ?? '').trim(),
        generateId(),
        now,
      ]
    );

    await db.runAsync(
      `UPDATE invoices SET
        amount_paid = ?,
        balance_due = ?,
        payment_status = ?,
        sync_status = 'pending',
        updated_at = ?
      WHERE id = ?`,
      [nextPaid, nextBalance, nextStatus, now, invoiceId]
    );

    await db.runAsync(
      `INSERT INTO audit_logs (
        id, business_id, entity_type, entity_id, action, previous_data, new_data, performed_by, created_at
      ) VALUES (?, ?, 'invoice', ?, 'PAYMENT', ?, ?, ?, ?)`,
      [
        generateId(),
        businessId,
        invoiceId,
        JSON.stringify({ amountPaid: invRow.amount_paid, balanceDue: invRow.balance_due }),
        JSON.stringify({ addedPayment: amount, paymentMode: input.paymentMode, amountPaid: nextPaid, balanceDue: nextBalance }),
        userId,
        now,
      ]
    );

    const updated = await db.getFirstAsync<any>(
      'SELECT * FROM invoices WHERE id = ?',
      [invoiceId]
    );
    return mapInvoice(updated);
  });
}

export async function getPaymentsForInvoice(
  businessId: string,
  invoiceId: string
): Promise<Payment[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    'SELECT * FROM payments WHERE invoice_id = ? AND business_id = ? ORDER BY payment_date DESC, created_at DESC',
    [invoiceId, businessId]
  );
  return rows.map((r) => ({
    id: r.id,
    businessId: r.business_id,
    invoiceId: r.invoice_id,
    customerId: r.customer_id,
    amount: r.amount,
    paymentMode: r.payment_mode,
    paymentDate: r.payment_date,
    referenceNumber: r.reference_number,
    notes: r.notes,
    syncId: r.sync_id,
    syncStatus: r.sync_status,
    createdAt: r.created_at,
  }));
}

export async function listAllPayments(
  businessId: string
): Promise<(Payment & { invoiceNumber: string; customerName: string })[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT p.*, i.invoice_number, i.customer_name
     FROM payments p
     JOIN invoices i ON i.id = p.invoice_id
     WHERE p.business_id = ?
     ORDER BY p.payment_date DESC, p.created_at DESC
     LIMIT 200`,
    [businessId]
  );
  return rows.map((r) => ({
    id: r.id,
    businessId: r.business_id,
    invoiceId: r.invoice_id,
    customerId: r.customer_id,
    amount: r.amount,
    paymentMode: r.payment_mode,
    paymentDate: r.payment_date,
    referenceNumber: r.reference_number,
    notes: r.notes,
    syncId: r.sync_id,
    syncStatus: r.sync_status,
    createdAt: r.created_at,
    invoiceNumber: r.invoice_number,
    customerName: r.customer_name,
  }));
}

export async function getAuditLogsForInvoice(
  businessId: string,
  invoiceId: string
): Promise<AuditLog[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT * FROM audit_logs
     WHERE business_id = ? AND entity_type = 'invoice' AND entity_id = ?
     ORDER BY created_at DESC`,
    [businessId, invoiceId]
  );
  return rows.map((r) => ({
    id: r.id,
    businessId: r.business_id,
    entityType: r.entity_type,
    entityId: r.entity_id,
    action: r.action,
    previousData: r.previous_data,
    newData: r.new_data,
    performedBy: r.performed_by,
    createdAt: r.created_at,
  }));
}
