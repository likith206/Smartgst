import { getDatabase } from '../database';
import { DashboardSummary, Invoice } from '../../types/models';
import { round2 } from '../../utils/gstCalculator';
import { startOfMonthISO, todayISO } from '../../utils/dateUtils';

export interface SalesReportSummary {
  totalInvoices: number;
  totalSales: number;
  totalTaxable: number;
  totalCgst: number;
  totalSgst: number;
  totalIgst: number;
  totalGst: number;
  totalCollected: number;
  totalOutstanding: number;
  invoices: Invoice[];
}

export interface GstSlabReportRow {
  gstRate: number;
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
}

export interface CustomerSalesRow {
  customerName: string;
  customerGstin: string;
  customerPhone: string;
  invoiceCount: number;
  totalSales: number;
  totalPaid: number;
  balanceDue: number;
}

export interface ProductSalesRow {
  productName: string;
  hsnSacCode: string;
  unit: string;
  totalQuantity: number;
  totalTaxable: number;
  totalGst: number;
  totalSales: number;
}

export interface InvoiceRegisterRow {
  invoiceId: string;
  invoiceDate: string;
  formattedDate: string;
  invoiceNumber: string;
  hsnCodes: string;
  taxableValue: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  finalAmount: number;
  customerName: string;
  customerAddress: string;
  placeOfSupply: string;
  customerNameAndAddress: string;
}

export interface InvoiceRegisterTotals {
  hasIgst: boolean;
  totalTaxable: number;
  totalCgst: number;
  totalSgst: number;
  totalIgst: number;
  totalGrand: number;
}

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function formatRegisterDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '-';
  const clean = isoDate.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return isoDate;
  const [yyyy, mm, dd] = parts;
  const monthIdx = Number(mm) - 1;
  if (!Number.isInteger(monthIdx) || monthIdx < 0 || monthIdx > 11) {
    return isoDate;
  }
  return `${dd.padStart(2, '0')}-${MONTHS_SHORT[monthIdx]}-${yyyy}`;
}

export function formatReportAmount(amount: number): string {
  const safe = Number.isFinite(amount) ? round2(amount) : 0;
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatCustomerNameAndAddress(
  customerName: string | null | undefined,
  customerAddress: string | null | undefined,
  placeOfSupply?: string | null
): string {
  const nameClean = (customerName ?? '').trim();
  const addrClean = (customerAddress ?? '').trim();
  const posClean = (placeOfSupply ?? '').trim();
  const locationPart = addrClean || posClean;
  return [nameClean, locationPart].filter(Boolean).join(', ');
}

export function summarizeInvoiceRegister(
  rows: InvoiceRegisterRow[]
): InvoiceRegisterTotals {
  let hasIgst = false;
  let totalTaxable = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  let totalGrand = 0;

  for (const r of rows) {
    if (round2(r.igstTotal) > 0) hasIgst = true;
    totalTaxable = round2(totalTaxable + r.taxableValue);
    totalCgst = round2(totalCgst + r.cgstTotal);
    totalSgst = round2(totalSgst + r.sgstTotal);
    totalIgst = round2(totalIgst + r.igstTotal);
    totalGrand = round2(totalGrand + r.finalAmount);
  }

  return {
    hasIgst,
    totalTaxable,
    totalCgst,
    totalSgst,
    totalIgst,
    totalGrand,
  };
}

export function buildFallbackRegisterRows(
  invoices: Invoice[]
): InvoiceRegisterRow[] {
  const sorted = [...invoices].sort((a, b) => {
    const dateCmp = a.invoiceDate.localeCompare(b.invoiceDate);
    if (dateCmp !== 0) return dateCmp;
    return a.createdAt.localeCompare(b.createdAt);
  });

  return sorted.map((inv) => ({
    invoiceId: inv.id,
    invoiceDate: inv.invoiceDate,
    formattedDate: formatRegisterDate(inv.invoiceDate),
    invoiceNumber: inv.invoiceNumber,
    hsnCodes: '-',
    taxableValue: round2(inv.taxableValue),
    cgstTotal: round2(inv.cgstTotal),
    sgstTotal: round2(inv.sgstTotal),
    igstTotal: round2(inv.igstTotal),
    finalAmount: round2(inv.finalAmount),
    customerName: inv.customerName,
    customerAddress: inv.customerAddress,
    placeOfSupply: inv.placeOfSupply,
    customerNameAndAddress: formatCustomerNameAndAddress(
      inv.customerName,
      inv.customerAddress,
      inv.placeOfSupply
    ),
  }));
}

export async function getInvoiceRegisterReport(
  businessId: string,
  startDate: string,
  endDate: string
): Promise<InvoiceRegisterRow[]> {
  const db = await getDatabase();
  const [invoiceRows, itemRows] = await Promise.all([
    db.getAllAsync<{
      id: string;
      invoice_date: string;
      invoice_number: string;
      taxable_value: number;
      cgst_total: number;
      sgst_total: number;
      igst_total: number;
      final_amount: number;
      customer_name: string;
      customer_address: string | null;
      place_of_supply: string | null;
    }>(
      `SELECT
        id, invoice_date, invoice_number, taxable_value, cgst_total, sgst_total,
        igst_total, final_amount, customer_name, customer_address, place_of_supply
       FROM invoices
       WHERE business_id = ? AND is_cancelled = 0
         AND invoice_date >= ? AND invoice_date <= ?
       ORDER BY invoice_date ASC, created_at ASC`,
      [businessId, startDate, endDate]
    ),
    db.getAllAsync<{ invoice_id: string; hsn_sac_code: string | null }>(
      `SELECT ii.invoice_id, ii.hsn_sac_code
       FROM invoice_items ii
       JOIN invoices i ON i.id = ii.invoice_id
       WHERE i.business_id = ? AND i.is_cancelled = 0
         AND i.invoice_date >= ? AND i.invoice_date <= ?
       ORDER BY ii.rowid ASC`,
      [businessId, startDate, endDate]
    ),
  ]);

  const hsnMap = new Map<string, Set<string>>();
  for (const item of itemRows) {
    const code = (item.hsn_sac_code ?? '').trim();
    if (!code) continue;
    let set = hsnMap.get(item.invoice_id);
    if (!set) {
      set = new Set<string>();
      hsnMap.set(item.invoice_id, set);
    }
    set.add(code);
  }

  return invoiceRows.map((r) => {
    const codes = Array.from(hsnMap.get(r.id) ?? []);
    const customerName = (r.customer_name ?? '').trim();
    const customerAddress = (r.customer_address ?? '').trim();
    const placeOfSupply = (r.place_of_supply ?? '').trim();

    return {
      invoiceId: r.id,
      invoiceDate: r.invoice_date,
      formattedDate: formatRegisterDate(r.invoice_date),
      invoiceNumber: r.invoice_number,
      hsnCodes: codes.length > 0 ? codes.join(',\n') : '-',
      taxableValue: round2(r.taxable_value),
      cgstTotal: round2(r.cgst_total),
      sgstTotal: round2(r.sgst_total),
      igstTotal: round2(r.igst_total),
      finalAmount: round2(r.final_amount),
      customerName,
      customerAddress,
      placeOfSupply,
      customerNameAndAddress: formatCustomerNameAndAddress(
        customerName,
        customerAddress,
        placeOfSupply
      ),
    };
  });
}

export async function getDashboardSummary(
  businessId: string
): Promise<DashboardSummary> {
  const db = await getDatabase();
  const today = todayISO();
  const monthStart = startOfMonthISO();

  const row = await db.getFirstAsync<{
    today_sales: number | null;
    month_sales: number | null;
    total_gst: number | null;
    total_invoices: number | null;
    pending_count: number | null;
    paid_count: number | null;
    outstanding: number | null;
  }>(
    `SELECT
      COALESCE(SUM(CASE WHEN is_cancelled = 0 AND invoice_date = ? THEN final_amount ELSE 0 END), 0) AS today_sales,
      COALESCE(SUM(CASE WHEN is_cancelled = 0 AND invoice_date >= ? THEN final_amount ELSE 0 END), 0) AS month_sales,
      COALESCE(SUM(CASE WHEN is_cancelled = 0 THEN total_tax ELSE 0 END), 0) AS total_gst,
      COUNT(CASE WHEN is_cancelled = 0 THEN 1 END) AS total_invoices,
      COUNT(CASE WHEN is_cancelled = 0 AND payment_status IN ('unpaid', 'partial') THEN 1 END) AS pending_count,
      COUNT(CASE WHEN is_cancelled = 0 AND payment_status = 'paid' THEN 1 END) AS paid_count,
      COALESCE(SUM(CASE WHEN is_cancelled = 0 THEN balance_due ELSE 0 END), 0) AS outstanding
     FROM invoices
     WHERE business_id = ?`,
    [today, monthStart, businessId]
  );

  const stockRow = await db.getFirstAsync<{ low_count: number | null }>(
    `SELECT COUNT(*) AS low_count FROM products
     WHERE business_id = ? AND deleted_at IS NULL AND stock_quantity <= low_stock_threshold`,
    [businessId]
  );

  return {
    todaySales: round2(row?.today_sales ?? 0),
    monthSales: round2(row?.month_sales ?? 0),
    totalGstCollected: round2(row?.total_gst ?? 0),
    totalInvoices: row?.total_invoices ?? 0,
    pendingInvoicesCount: row?.pending_count ?? 0,
    paidInvoicesCount: row?.paid_count ?? 0,
    outstandingAmount: round2(row?.outstanding ?? 0),
    lowStockCount: stockRow?.low_count ?? 0,
  };
}

export async function getSalesReport(
  businessId: string,
  startDate: string,
  endDate: string
): Promise<SalesReportSummary> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT * FROM invoices
     WHERE business_id = ? AND is_cancelled = 0
       AND invoice_date >= ? AND invoice_date <= ?
     ORDER BY invoice_date DESC, created_at DESC`,
    [businessId, startDate, endDate]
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

  let totalSales = 0;
  let totalTaxable = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  let totalGst = 0;
  let totalCollected = 0;
  let totalOutstanding = 0;

  for (const inv of invoices) {
    totalSales = round2(totalSales + inv.finalAmount);
    totalTaxable = round2(totalTaxable + inv.taxableValue);
    totalCgst = round2(totalCgst + inv.cgstTotal);
    totalSgst = round2(totalSgst + inv.sgstTotal);
    totalIgst = round2(totalIgst + inv.igstTotal);
    totalGst = round2(totalGst + inv.totalTax);
    totalCollected = round2(totalCollected + inv.amountPaid);
    totalOutstanding = round2(totalOutstanding + inv.balanceDue);
  }

  return {
    totalInvoices: invoices.length,
    totalSales,
    totalTaxable,
    totalCgst,
    totalSgst,
    totalIgst,
    totalGst,
    totalCollected,
    totalOutstanding,
    invoices,
  };
}

export async function getGstSlabReport(
  businessId: string,
  startDate: string,
  endDate: string
): Promise<GstSlabReportRow[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT
      ii.gst_rate,
      COALESCE(SUM(ii.taxable_value), 0) AS taxable_value,
      COALESCE(SUM(ii.cgst_amount), 0) AS cgst_amount,
      COALESCE(SUM(ii.sgst_amount), 0) AS sgst_amount,
      COALESCE(SUM(ii.igst_amount), 0) AS igst_amount
     FROM invoice_items ii
     JOIN invoices i ON i.id = ii.invoice_id
     WHERE i.business_id = ? AND i.is_cancelled = 0
       AND i.invoice_date >= ? AND i.invoice_date <= ?
     GROUP BY ii.gst_rate
     ORDER BY ii.gst_rate ASC`,
    [businessId, startDate, endDate]
  );

  return rows.map((r) => {
    const cgst = round2(r.cgst_amount);
    const sgst = round2(r.sgst_amount);
    const igst = round2(r.igst_amount);
    return {
      gstRate: r.gst_rate,
      taxableValue: round2(r.taxable_value),
      cgstAmount: cgst,
      sgstAmount: sgst,
      igstAmount: igst,
      totalTax: round2(cgst + sgst + igst),
    };
  });
}

export async function getCustomerSalesReport(
  businessId: string,
  startDate: string,
  endDate: string
): Promise<CustomerSalesRow[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT
      customer_name,
      MAX(customer_gstin) AS customer_gstin,
      MAX(customer_phone) AS customer_phone,
      COUNT(*) AS invoice_count,
      COALESCE(SUM(final_amount), 0) AS total_sales,
      COALESCE(SUM(amount_paid), 0) AS total_paid,
      COALESCE(SUM(balance_due), 0) AS balance_due
     FROM invoices
     WHERE business_id = ? AND is_cancelled = 0
       AND invoice_date >= ? AND invoice_date <= ?
     GROUP BY LOWER(customer_name)
     ORDER BY total_sales DESC`,
    [businessId, startDate, endDate]
  );

  return rows.map((r) => ({
    customerName: r.customer_name,
    customerGstin: r.customer_gstin || '',
    customerPhone: r.customer_phone || '',
    invoiceCount: r.invoice_count,
    totalSales: round2(r.total_sales),
    totalPaid: round2(r.total_paid),
    balanceDue: round2(r.balance_due),
  }));
}

export async function getProductSalesReport(
  businessId: string,
  startDate: string,
  endDate: string
): Promise<ProductSalesRow[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT
      ii.product_name,
      MAX(ii.hsn_sac_code) AS hsn_sac_code,
      MAX(ii.unit) AS unit,
      COALESCE(SUM(ii.quantity), 0) AS total_quantity,
      COALESCE(SUM(ii.taxable_value), 0) AS total_taxable,
      COALESCE(SUM(ii.cgst_amount + ii.sgst_amount + ii.igst_amount), 0) AS total_gst,
      COALESCE(SUM(ii.line_total), 0) AS total_sales
     FROM invoice_items ii
     JOIN invoices i ON i.id = ii.invoice_id
     WHERE i.business_id = ? AND i.is_cancelled = 0
       AND i.invoice_date >= ? AND i.invoice_date <= ?
     GROUP BY LOWER(ii.product_name)
     ORDER BY total_sales DESC`,
    [businessId, startDate, endDate]
  );

  return rows.map((r) => ({
    productName: r.product_name,
    hsnSacCode: r.hsn_sac_code || '',
    unit: r.unit || 'PCS',
    totalQuantity: round2(r.total_quantity),
    totalTaxable: round2(r.total_taxable),
    totalGst: round2(r.total_gst),
    totalSales: round2(r.total_sales),
  }));
}

export async function getOutstandingReport(businessId: string): Promise<Invoice[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT * FROM invoices
     WHERE business_id = ? AND is_cancelled = 0 AND balance_due > 0.01
     ORDER BY invoice_date ASC`,
    [businessId]
  );

  return rows.map((r) => ({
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
}
