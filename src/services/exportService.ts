import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { z } from 'zod';
import { Business, Invoice } from '../types/models';
import {
  buildFallbackRegisterRows,
  CustomerSalesRow,
  formatReportAmount,
  GstSlabReportRow,
  InvoiceRegisterRow,
  ProductSalesRow,
  SalesReportSummary,
  summarizeInvoiceRegister,
} from '../db/repositories/reportRepository';
import { formatDisplayDate } from '../utils/dateUtils';
import { round2 } from '../utils/gstCalculator';
import { buildXlsxBase64 } from '../utils/xlsxBuilder';
import { getDatabase } from '../db/database';

const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

function escapeHtml(value: string | null | undefined): string {
  return (value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmt(n: number): string {
  return round2(n).toFixed(2);
}

function sanitizeSafeMediaUri(uri: unknown): string | null {
  if (typeof uri !== 'string' || !uri.trim()) return null;
  const clean = uri.trim();
  if (
    /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(clean) ||
    clean.startsWith('file://')
  ) {
    return clean;
  }
  return null;
}

export async function exportReportPdf(params: {
  business: Business;
  title: string;
  startDate: string;
  endDate: string;
  sales: SalesReportSummary;
  slabs: GstSlabReportRow[];
  customers: CustomerSalesRow[];
  products: ProductSalesRow[];
  outstanding: Invoice[];
  registerRows?: InvoiceRegisterRow[];
}): Promise<string> {
  const {
    business,
    title,
    startDate,
    endDate,
    sales,
    slabs,
    customers,
    products,
    outstanding,
    registerRows,
  } = params;

  const register = registerRows ?? buildFallbackRegisterRows(sales.invoices);
  const regTotals = summarizeInvoiceRegister(register);
  const regColCount = regTotals.hasIgst ? 9 : 8;

  const registerRowsHtml =
    register
      .map(
        (r) => `<tr>
          <td class="nowrap">${escapeHtml(r.formattedDate)}</td>
          <td class="nowrap">${escapeHtml(r.invoiceNumber)}</td>
          <td class="nowrap">${escapeHtml(r.hsnCodes).replace(/\n/g, '<br/>')}</td>
          <td class="right nowrap">${formatReportAmount(r.taxableValue)}</td>
          <td class="right nowrap">${formatReportAmount(r.cgstTotal)}</td>
          <td class="right nowrap">${formatReportAmount(r.sgstTotal)}</td>
          ${regTotals.hasIgst ? `<td class="right nowrap">${formatReportAmount(r.igstTotal)}</td>` : ''}
          <td class="right nowrap">${formatReportAmount(r.finalAmount)}</td>
          <td>${escapeHtml(r.customerNameAndAddress || '-')}</td>
        </tr>`
      )
      .join('') ||
    `<tr><td colspan="${regColCount}">No invoices in this period.</td></tr>`;

  const registerTotalsHtml =
    register.length > 0
      ? `<tr class="totals-row">
          <td colspan="3">Total (${register.length} ${register.length === 1 ? 'Invoice' : 'Invoices'})</td>
          <td class="right nowrap">${formatReportAmount(regTotals.totalTaxable)}</td>
          <td class="right nowrap">${formatReportAmount(regTotals.totalCgst)}</td>
          <td class="right nowrap">${formatReportAmount(regTotals.totalSgst)}</td>
          ${regTotals.hasIgst ? `<td class="right nowrap">${formatReportAmount(regTotals.totalIgst)}</td>` : ''}
          <td class="right nowrap">${formatReportAmount(regTotals.totalGrand)}</td>
          <td></td>
        </tr>`
      : '';

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4 landscape; margin: 10mm; }
  body { font-family: Arial, sans-serif; padding: 10px; margin: 0 auto; max-width: 277mm; color: #0F172A; font-size: 10.5px; }
  @media print { body { padding: 0; max-width: 100%; } }
  h1 { margin: 0 0 4px 0; color: #0F294A; font-size: 17px; }
  h2 { margin: 14px 0 6px 0; color: #0F294A; font-size: 12.5px; border-bottom: 1.5px solid #0F294A; padding-bottom: 3px; }
  h2.register-heading { color: #0F766E; border-bottom-color: #0F766E; margin-top: 8px; }
  .meta { color: #475569; margin-bottom: 8px; font-size: 10.5px; }
  .note { background: #FEF3C7; border: 1px solid #F59E0B; padding: 6px 8px; border-radius: 4px; margin-bottom: 10px; font-size: 9.5px; }
  .cards { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
  .card { border: 1px solid #CBD5E1; border-radius: 6px; padding: 8px 12px; min-width: 125px; }
  .card-label { font-size: 9.5px; color: #64748B; text-transform: uppercase; }
  .card-val { font-size: 13.5px; font-weight: 700; color: #0F294A; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  thead { display: table-header-group; }
  tfoot { display: table-row-group; }
  tr { page-break-inside: avoid; }
  th { background: #F1F5F9; color: #0F294A; text-align: left; padding: 6px; border: 1px solid #CBD5E1; font-size: 10px; }
  td { padding: 5px 6px; border: 1px solid #CBD5E1; }
  .register-table th { background: #0F766E; color: #FFFFFF; font-weight: 700; border: 1px solid #CBD5E1; padding: 7px 6px; font-size: 10px; vertical-align: middle; }
  .register-table tbody tr:nth-child(odd) { background: #FFFFFF; }
  .register-table tbody tr:nth-child(even) { background: #F8FAFC; }
  .register-table td { border: 1px solid #CBD5E1; padding: 6px; vertical-align: top; font-size: 10px; }
  .register-table tr.totals-row td { background: #F1F5F9; font-weight: 700; color: #0F172A; border-top: 1.5px solid #94A3B8; }
  .right { text-align: right; }
  .nowrap { white-space: nowrap; }
  .page-break { page-break-before: always; }
</style>
</head>
<body>
  <h1>${escapeHtml(business.businessName)} - ${escapeHtml(title)}</h1>
  <div class="meta">GSTIN: ${escapeHtml(business.gstin || 'Unregistered')} | Period: ${escapeHtml(formatDisplayDate(startDate))} to ${escapeHtml(formatDisplayDate(endDate))}</div>
  <div class="note">For GST record review and transaction reconciliation only. Submit returns via official GST portal or authorized GSP.</div>

  <h2 class="register-heading">Invoice Register</h2>
  <table class="register-table">
    <thead>
      <tr>
        <th class="nowrap">Invoice Date</th>
        <th class="nowrap">Invoice No.</th>
        <th class="nowrap">HSN/SAC Code(s)</th>
        <th class="right nowrap">Total Taxable Amount (&#8377;)</th>
        <th class="right nowrap">Total CGST (&#8377;)</th>
        <th class="right nowrap">Total SGST (&#8377;)</th>
        ${regTotals.hasIgst ? '<th class="right nowrap">Total IGST (&#8377;)</th>' : ''}
        <th class="right nowrap">Grand Total (&#8377;)</th>
        <th>Customer Name &amp; Full Address</th>
      </tr>
    </thead>
    <tbody>
      ${registerRowsHtml}
      ${registerTotalsHtml}
    </tbody>
  </table>

  <div class="${register.length > 0 ? 'page-break' : ''}">
    <h2>Summary Overview</h2>
    <div class="cards">
      <div class="card"><div class="card-label">Invoices</div><div class="card-val">${sales.totalInvoices}</div></div>
      <div class="card"><div class="card-label">Taxable Value</div><div class="card-val">&#8377;${fmt(sales.totalTaxable)}</div></div>
      <div class="card"><div class="card-label">CGST</div><div class="card-val">&#8377;${fmt(sales.totalCgst)}</div></div>
      <div class="card"><div class="card-label">SGST</div><div class="card-val">&#8377;${fmt(sales.totalSgst)}</div></div>
      <div class="card"><div class="card-label">IGST</div><div class="card-val">&#8377;${fmt(sales.totalIgst)}</div></div>
      <div class="card"><div class="card-label">Total Sales</div><div class="card-val">&#8377;${fmt(sales.totalSales)}</div></div>
      <div class="card"><div class="card-label">Outstanding</div><div class="card-val">&#8377;${fmt(sales.totalOutstanding)}</div></div>
    </div>

    <h2>GST Rate-Wise Summary</h2>
    <table>
      <thead><tr><th>GST %</th><th class="right">Taxable</th><th class="right">CGST</th><th class="right">SGST</th><th class="right">IGST</th><th class="right">Total GST</th></tr></thead>
      <tbody>
        ${slabs.map((s) => `<tr><td>${round2(s.gstRate)}%</td><td class="right">&#8377;${fmt(s.taxableValue)}</td><td class="right">&#8377;${fmt(s.cgstAmount)}</td><td class="right">&#8377;${fmt(s.sgstAmount)}</td><td class="right">&#8377;${fmt(s.igstAmount)}</td><td class="right">&#8377;${fmt(s.totalTax)}</td></tr>`).join('') || '<tr><td colspan="6">No GST records in this period.</td></tr>'}
      </tbody>
    </table>

    <h2>Customer-Wise Sales</h2>
    <table>
      <thead><tr><th>Customer</th><th>GSTIN</th><th class="right">Invoices</th><th class="right">Sales</th><th class="right">Paid</th><th class="right">Pending</th></tr></thead>
      <tbody>
        ${customers.map((c) => `<tr><td>${escapeHtml(c.customerName)}</td><td>${escapeHtml(c.customerGstin || '-')}</td><td class="right">${c.invoiceCount}</td><td class="right">&#8377;${fmt(c.totalSales)}</td><td class="right">&#8377;${fmt(c.totalPaid)}</td><td class="right">&#8377;${fmt(c.balanceDue)}</td></tr>`).join('') || '<tr><td colspan="6">No customer sales in this period.</td></tr>'}
      </tbody>
    </table>

    <h2>Product-Wise Sales</h2>
    <table>
      <thead><tr><th>Product</th><th>HSN/SAC</th><th class="right">Qty</th><th class="right">Taxable</th><th class="right">GST</th><th class="right">Total</th></tr></thead>
      <tbody>
        ${products.map((p) => `<tr><td>${escapeHtml(p.productName)}</td><td>${escapeHtml(p.hsnSacCode || '-')}</td><td class="right">${round2(p.totalQuantity)} ${escapeHtml(p.unit)}</td><td class="right">&#8377;${fmt(p.totalTaxable)}</td><td class="right">&#8377;${fmt(p.totalGst)}</td><td class="right">&#8377;${fmt(p.totalSales)}</td></tr>`).join('') || '<tr><td colspan="6">No product sales in this period.</td></tr>'}
      </tbody>
    </table>

    <h2>Outstanding Invoices</h2>
    <table>
      <thead><tr><th>Invoice #</th><th>Date</th><th>Customer</th><th class="right">Total</th><th class="right">Balance Due</th></tr></thead>
      <tbody>
        ${outstanding.map((o) => `<tr><td>${escapeHtml(o.invoiceNumber)}</td><td>${escapeHtml(formatDisplayDate(o.invoiceDate))}</td><td>${escapeHtml(o.customerName)}</td><td class="right">&#8377;${fmt(o.finalAmount)}</td><td class="right">&#8377;${fmt(o.balanceDue)}</td></tr>`).join('') || '<tr><td colspan="5">No pending dues.</td></tr>'}
      </tbody>
    </table>
  </div>
</body>
</html>`;

  const { uri } = await Print.printToFileAsync({
    html,
    width: 842,
    height: 595,
  });
  const safeStart = startDate.replace(/[^0-9-]/g, '');
  const safeEnd = endDate.replace(/[^0-9-]/g, '');
  const dest = `${FileSystem.documentDirectory}SmartGST_Report_${safeStart}_${safeEnd}.pdf`;
  await FileSystem.copyAsync({ from: uri, to: dest });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(dest, {
      mimeType: 'application/pdf',
      dialogTitle: 'Export Sales & GST Report (PDF)',
      UTI: 'com.adobe.pdf',
    });
  }
  return dest;
}

export async function exportReportExcel(params: {
  business: Business;
  startDate: string;
  endDate: string;
  sales: SalesReportSummary;
  slabs: GstSlabReportRow[];
  customers: CustomerSalesRow[];
  products: ProductSalesRow[];
  outstanding: Invoice[];
  registerRows?: InvoiceRegisterRow[];
}): Promise<string> {
  const {
    business,
    startDate,
    endDate,
    sales,
    slabs,
    customers,
    products,
    outstanding,
    registerRows,
  } = params;

  const register = registerRows ?? buildFallbackRegisterRows(sales.invoices);
  const regTotals = summarizeInvoiceRegister(register);
  const registerHeader = [
    'Invoice Date',
    'Invoice No.',
    'HSN/SAC Code(s)',
    'Total Taxable Amount (₹)',
    'Total CGST (₹)',
    'Total SGST (₹)',
    ...(regTotals.hasIgst ? ['Total IGST (₹)'] : []),
    'Grand Total (₹)',
    'Customer Name & Full Address',
  ];
  const registerSheetRows = [
    registerHeader,
    ...register.map((r) => [
      r.formattedDate,
      r.invoiceNumber,
      r.hsnCodes,
      round2(r.taxableValue),
      round2(r.cgstTotal),
      round2(r.sgstTotal),
      ...(regTotals.hasIgst ? [round2(r.igstTotal)] : []),
      round2(r.finalAmount),
      r.customerNameAndAddress || '-',
    ]),
    ...(register.length > 0
      ? [
          [
            `Total (${register.length})`,
            '',
            '',
            round2(regTotals.totalTaxable),
            round2(regTotals.totalCgst),
            round2(regTotals.totalSgst),
            ...(regTotals.hasIgst ? [round2(regTotals.totalIgst)] : []),
            round2(regTotals.totalGrand),
            '',
          ],
        ]
      : []),
  ];

  const base64 = buildXlsxBase64([
    {
      name: 'Invoice Register',
      rows: registerSheetRows,
    },
    {
      name: 'Summary',
      rows: [
        ['SmartGST Sales & GST Reconciliation Report'],
        ['Business', business.businessName],
        ['GSTIN', business.gstin || 'Unregistered'],
        ['Period', `${startDate} to ${endDate}`],
        ['Note', 'For GST record review and reconciliation only'],
        [],
        ['Metric', 'Amount / Count'],
        ['Total Invoices', sales.totalInvoices],
        ['Total Taxable Value', sales.totalTaxable],
        ['Total CGST', sales.totalCgst],
        ['Total SGST', sales.totalSgst],
        ['Total IGST', sales.totalIgst],
        ['Total GST Collected', sales.totalGst],
        ['Total Sales', sales.totalSales],
        ['Total Collected', sales.totalCollected],
        ['Total Outstanding', sales.totalOutstanding],
      ],
    },
    {
      name: 'Invoices',
      rows: [
        [
          'Invoice Number',
          'Date',
          'Customer',
          'Customer GSTIN',
          'Place of Supply',
          'Supply Type',
          'Taxable Value',
          'CGST',
          'SGST',
          'IGST',
          'Total GST',
          'Round Off',
          'Final Amount',
          'Paid',
          'Balance Due',
          'Status',
        ],
        ...sales.invoices.map((i) => [
          i.invoiceNumber,
          i.invoiceDate,
          i.customerName,
          i.customerGstin,
          `${i.placeOfSupply} (${i.placeOfSupplyCode})`,
          i.supplyType,
          i.taxableValue,
          i.cgstTotal,
          i.sgstTotal,
          i.igstTotal,
          i.totalTax,
          i.roundOff,
          i.finalAmount,
          i.amountPaid,
          i.balanceDue,
          i.paymentStatus,
        ]),
      ],
    },
    {
      name: 'GST Slabs',
      rows: [
        ['GST Rate %', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Total Tax'],
        ...slabs.map((s) => [
          s.gstRate,
          s.taxableValue,
          s.cgstAmount,
          s.sgstAmount,
          s.igstAmount,
          s.totalTax,
        ]),
      ],
    },
    {
      name: 'Customer Sales',
      rows: [
        ['Customer Name', 'GSTIN', 'Phone', 'Invoices', 'Total Sales', 'Paid', 'Balance Due'],
        ...customers.map((c) => [
          c.customerName,
          c.customerGstin,
          c.customerPhone,
          c.invoiceCount,
          c.totalSales,
          c.totalPaid,
          c.balanceDue,
        ]),
      ],
    },
    {
      name: 'Product Sales',
      rows: [
        ['Product Name', 'HSN/SAC', 'Unit', 'Quantity', 'Taxable Value', 'GST', 'Total Sales'],
        ...products.map((p) => [
          p.productName,
          p.hsnSacCode,
          p.unit,
          p.totalQuantity,
          p.totalTaxable,
          p.totalGst,
          p.totalSales,
        ]),
      ],
    },
    {
      name: 'Outstanding',
      rows: [
        ['Invoice Number', 'Date', 'Customer', 'Phone', 'Final Amount', 'Paid', 'Balance Due'],
        ...outstanding.map((o) => [
          o.invoiceNumber,
          o.invoiceDate,
          o.customerName,
          o.customerPhone,
          o.finalAmount,
          o.amountPaid,
          o.balanceDue,
        ]),
      ],
    },
  ]);

  const safeStart = startDate.replace(/[^0-9-]/g, '');
  const safeEnd = endDate.replace(/[^0-9-]/g, '');
  const fileUri = `${FileSystem.documentDirectory}SmartGST_Report_${safeStart}_${safeEnd}.xlsx`;
  await FileSystem.writeAsStringAsync(fileUri, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(fileUri, {
      mimeType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      dialogTitle: 'Export Sales & GST Report (Excel)',
    });
  }
  return fileUri;
}

export async function exportFullBackupJson(businessId: string): Promise<string> {
  const db = await getDatabase();
  const business = await db.getFirstAsync<any>('SELECT * FROM businesses WHERE id = ?', [businessId]);
  const settings = await db.getFirstAsync<any>('SELECT * FROM business_settings WHERE business_id = ?', [businessId]);
  const gstSettings = await db.getFirstAsync<any>('SELECT * FROM gst_settings WHERE business_id = ?', [businessId]);
  const customers = await db.getAllAsync<any>('SELECT * FROM customers WHERE business_id = ?', [businessId]);
  const products = await db.getAllAsync<any>('SELECT * FROM products WHERE business_id = ?', [businessId]);
  const invoices = await db.getAllAsync<any>('SELECT * FROM invoices WHERE business_id = ?', [businessId]);
  const invoiceItems = await db.getAllAsync<any>(
    'SELECT ii.* FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id WHERE i.business_id = ?',
    [businessId]
  );
  const payments = await db.getAllAsync<any>('SELECT * FROM payments WHERE business_id = ?', [businessId]);
  const inventoryTransactions = await db.getAllAsync<any>('SELECT * FROM inventory_transactions WHERE business_id = ?', [businessId]);
  const khataEntries = await db.getAllAsync<any>('SELECT * FROM khata_entries WHERE business_id = ?', [businessId]);

  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    business,
    settings,
    gstSettings,
    customers,
    products,
    invoices,
    invoiceItems,
    payments,
    inventoryTransactions,
    khataEntries,
  };

  const safePrefix = String(business?.invoice_prefix || 'BIZ').replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileUri = `${FileSystem.documentDirectory}SmartGST_Backup_${safePrefix}.json`;
  await FileSystem.writeAsStringAsync(fileUri, JSON.stringify(payload, null, 2));

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(fileUri, {
      mimeType: 'application/json',
      dialogTitle: 'Export SmartGST Backup',
    });
  }
  return fileUri;
}

const idSchema = z.string().min(1).max(128);
const strOrEmpty = z.string().max(2000).nullish().transform((v) => v ?? '');
const nonNegNum = z.number().finite().min(0);

const BackupSchema = z.object({
  version: z.literal(1),
  business: z.object({
    id: idSchema,
    business_name: z.string().min(1).max(200),
    owner_name: z.string().min(1).max(200),
    gstin: strOrEmpty,
    address: z.string().max(1000).default(''),
    state: z.string().min(1).max(100),
    state_code: z.string().min(1).max(4),
    phone: z.string().max(30).default(''),
    email: strOrEmpty,
    logo_uri: z.string().max(100000).nullish(),
    signature_uri: z.string().max(100000).nullish(),
    invoice_prefix: z.string().min(1).max(20).default('INV'),
    next_invoice_number: z.number().int().min(1).default(1),
    is_default: z.number().int().min(0).max(1).optional(),
    sync_id: idSchema,
    created_at: z.string().min(1).max(64),
    updated_at: z.string().min(1).max(64),
  }),
  settings: z
    .object({
      id: idSchema,
      invoice_template: z.enum(['classic', 'standard', 'modern', 'compact']).default('classic'),
      bank_name: strOrEmpty,
      account_number: strOrEmpty,
      ifsc_code: strOrEmpty,
      upi_id: strOrEmpty,
      default_payment_terms: strOrEmpty,
      terms_and_conditions: strOrEmpty,
      updated_at: z.string().min(1).max(64),
    })
    .nullish(),
  gstSettings: z
    .object({
      id: idSchema,
      enabled_rates: z.string().min(2).max(200),
      allow_custom_rates: z.number().int().min(0).max(1),
      max_custom_rate: z.number().finite().min(0).max(100),
      default_tax_mode: z.enum(['exclusive', 'inclusive']),
      enable_round_off: z.number().int().min(0).max(1),
      updated_at: z.string().min(1).max(64),
    })
    .nullish(),
  customers: z
    .array(
      z.object({
        id: idSchema,
        name: z.string().min(1).max(200),
        gstin: strOrEmpty,
        billing_address: strOrEmpty,
        state: z.string().min(1).max(100),
        state_code: z.string().min(1).max(4),
        phone: z.string().max(30).default(''),
        email: strOrEmpty,
        sync_id: idSchema,
        deleted_at: z.string().max(64).nullish(),
        created_at: z.string().min(1).max(64),
        updated_at: z.string().min(1).max(64),
      })
    )
    .max(50000)
    .default([]),
  products: z
    .array(
      z.object({
        id: idSchema,
        name: z.string().min(1).max(200),
        product_code: strOrEmpty,
        hsn_code: strOrEmpty,
        gst_rate: z.number().finite().min(0).max(100),
        purchase_price: nonNegNum,
        selling_price: nonNegNum,
        stock_quantity: nonNegNum,
        low_stock_threshold: nonNegNum,
        unit: z.string().min(1).max(32),
        tax_mode: z.enum(['exclusive', 'inclusive']),
        sync_id: idSchema,
        deleted_at: z.string().max(64).nullish(),
        created_at: z.string().min(1).max(64),
        updated_at: z.string().min(1).max(64),
      })
    )
    .max(50000)
    .default([]),
  invoices: z
    .array(
      z.object({
        id: idSchema,
        customer_id: idSchema.nullish(),
        invoice_number: z.string().min(1).max(64),
        invoice_date: z.string().min(1).max(32),
        due_date: z.string().max(32).nullish(),
        place_of_supply: z.string().min(1).max(100),
        place_of_supply_code: z.string().min(1).max(4),
        supply_type: z.enum(['intra_state', 'inter_state']),
        customer_name: z.string().min(1).max(200),
        customer_gstin: strOrEmpty,
        customer_pan: strOrEmpty,
        customer_address: strOrEmpty,
        customer_phone: strOrEmpty,
        consignee_same_as_buyer: z.number().int().min(0).max(1).optional(),
        consignee_name: strOrEmpty,
        consignee_address: strOrEmpty,
        consignee_phone: strOrEmpty,
        consignee_gstin: strOrEmpty,
        consignee_state: strOrEmpty,
        consignee_state_code: strOrEmpty,
        delivery_mode: strOrEmpty,
        vehicle_number: strOrEmpty,
        eway_bill_number: strOrEmpty,
        payment_mode: z.string().max(50).default('Cash'),
        payment_status: z.enum(['paid', 'partial', 'unpaid', 'cancelled']),
        subtotal: nonNegNum,
        total_discount: nonNegNum,
        taxable_value: nonNegNum,
        cgst_total: nonNegNum,
        sgst_total: nonNegNum,
        igst_total: nonNegNum,
        total_tax: nonNegNum,
        grand_total: nonNegNum,
        round_off: z.number().finite(),
        final_amount: nonNegNum,
        amount_paid: nonNegNum,
        balance_due: nonNegNum,
        notes: strOrEmpty,
        is_cancelled: z.number().int().min(0).max(1),
        cancel_reason: z.string().max(500).nullish(),
        sync_id: idSchema,
        created_at: z.string().min(1).max(64),
        updated_at: z.string().min(1).max(64),
      })
    )
    .max(50000)
    .default([]),
  invoiceItems: z
    .array(
      z.object({
        id: idSchema,
        invoice_id: idSchema,
        product_id: idSchema.nullish(),
        product_name: z.string().min(1).max(200),
        hsn_sac_code: strOrEmpty,
        quantity: nonNegNum,
        unit: z.string().min(1).max(32),
        unit_price: nonNegNum,
        discount: nonNegNum,
        discount_type: z.enum(['amount', 'percent']),
        tax_mode: z.enum(['exclusive', 'inclusive']),
        gst_rate: z.number().finite().min(0).max(100),
        taxable_value: nonNegNum,
        cgst_rate: nonNegNum,
        sgst_rate: nonNegNum,
        igst_rate: nonNegNum,
        cgst_amount: nonNegNum,
        sgst_amount: nonNegNum,
        igst_amount: nonNegNum,
        line_total: nonNegNum,
      })
    )
    .max(200000)
    .default([]),
  payments: z
    .array(
      z.object({
        id: idSchema,
        invoice_id: idSchema,
        customer_id: idSchema.nullish(),
        amount: z.number().finite().positive(),
        payment_mode: z.string().min(1).max(50),
        payment_date: z.string().min(1).max(32),
        reference_number: strOrEmpty,
        notes: strOrEmpty,
        sync_id: idSchema,
        created_at: z.string().min(1).max(64),
      })
    )
    .max(100000)
    .default([]),
  khataEntries: z
    .array(
      z.object({
        id: idSchema,
        customer_id: idSchema.nullish(),
        party_name: z.string().min(1).max(200),
        party_phone: strOrEmpty,
        party_address: strOrEmpty,
        entry_type: z.enum(['gave', 'got']),
        product_id: idSchema.nullish(),
        product_name: strOrEmpty,
        quantity: z.number().finite().positive().optional(),
        unit: z.string().max(32).optional(),
        rate: nonNegNum.optional(),
        amount: z.number().finite().positive(),
        entry_date: z.string().min(1).max(32),
        payment_mode: z.string().max(50).optional(),
        notes: strOrEmpty,
        invoice_id: idSchema.nullish(),
        sync_id: idSchema,
        created_at: z.string().min(1).max(64),
        updated_at: z.string().min(1).max(64),
      })
    )
    .max(100000)
    .default([]),
});

export async function restoreBackupFromJson(jsonText: string, userId: string): Promise<void> {
  if (jsonText.length > MAX_BACKUP_BYTES) {
    throw new Error('Backup file exceeds the 10 MB limit.');
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid SmartGST backup JSON file.');
  }

  const parsed = BackupSchema.safeParse(parsedRaw);
  if (!parsed.success) {
    throw new Error('Invalid or incompatible SmartGST backup schema.');
  }
  const data = parsed.data;
  const b = data.business;

  const validInvoiceIds = new Set(data.invoices.map((inv) => inv.id));
  for (const item of data.invoiceItems) {
    if (!validInvoiceIds.has(item.invoice_id)) {
      throw new Error('Backup contains orphan or cross-business invoice items.');
    }
  }
  for (const pay of data.payments) {
    if (!validInvoiceIds.has(pay.invoice_id)) {
      throw new Error('Backup contains orphan or cross-business payment records.');
    }
  }

  const db = await getDatabase();

  await db.withTransactionAsync(async () => {
    const existingBiz = await db.getFirstAsync<{ user_id: string }>(
      'SELECT user_id FROM businesses WHERE id = ? OR sync_id = ?',
      [b.id, b.sync_id]
    );
    if (existingBiz && existingBiz.user_id !== userId) {
      throw new Error('Backup business ID belongs to another user account.');
    }

    await db.runAsync(
      `INSERT OR REPLACE INTO businesses (
        id, user_id, business_name, owner_name, gstin, address, state, state_code,
        phone, email, logo_uri, signature_uri, invoice_prefix, next_invoice_number,
        is_default, sync_id, sync_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      [
        b.id,
        userId,
        b.business_name,
        b.owner_name,
        b.gstin,
        b.address,
        b.state,
        b.state_code,
        b.phone,
        b.email,
        sanitizeSafeMediaUri(b.logo_uri),
        sanitizeSafeMediaUri(b.signature_uri),
        b.invoice_prefix,
        b.next_invoice_number,
        b.is_default ?? 0,
        b.sync_id,
        b.created_at,
        b.updated_at,
      ]
    );

    if (data.settings) {
      const s = data.settings;
      await db.runAsync(
        `INSERT OR REPLACE INTO business_settings (id, business_id, invoice_template, bank_name, account_number, ifsc_code, upi_id, default_payment_terms, terms_and_conditions, sync_status, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        [s.id, b.id, s.invoice_template, s.bank_name, s.account_number, s.ifsc_code, s.upi_id, s.default_payment_terms, s.terms_and_conditions, s.updated_at]
      );
    }

    if (data.gstSettings) {
      const g = data.gstSettings;
      await db.runAsync(
        `INSERT OR REPLACE INTO gst_settings (id, business_id, enabled_rates, allow_custom_rates, max_custom_rate, default_tax_mode, enable_round_off, sync_status, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        [g.id, b.id, g.enabled_rates, g.allow_custom_rates, g.max_custom_rate, g.default_tax_mode, g.enable_round_off, g.updated_at]
      );
    }

    for (const c of data.customers) {
      await db.runAsync(
        `INSERT OR REPLACE INTO customers (id, business_id, name, gstin, billing_address, state, state_code, phone, email, sync_id, sync_status, deleted_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
        [c.id, b.id, c.name, c.gstin, c.billing_address, c.state, c.state_code, c.phone, c.email, c.sync_id, c.deleted_at ?? null, c.created_at, c.updated_at]
      );
    }

    for (const p of data.products) {
      await db.runAsync(
        `INSERT OR REPLACE INTO products (id, business_id, name, product_code, hsn_code, gst_rate, purchase_price, selling_price, stock_quantity, low_stock_threshold, unit, tax_mode, sync_id, sync_status, deleted_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
        [p.id, b.id, p.name, p.product_code, p.hsn_code, p.gst_rate, p.purchase_price, p.selling_price, p.stock_quantity, p.low_stock_threshold, p.unit, p.tax_mode, p.sync_id, p.deleted_at ?? null, p.created_at, p.updated_at]
      );
    }

    for (const inv of data.invoices) {
      await db.runAsync(
        `INSERT OR REPLACE INTO invoices (id, business_id, customer_id, invoice_number, invoice_date, due_date, place_of_supply, place_of_supply_code, supply_type, customer_name, customer_gstin, customer_pan, customer_address, customer_phone, consignee_same_as_buyer, consignee_name, consignee_address, consignee_phone, consignee_gstin, consignee_state, consignee_state_code, delivery_mode, vehicle_number, eway_bill_number, payment_mode, payment_status, subtotal, total_discount, taxable_value, cgst_total, sgst_total, igst_total, total_tax, grand_total, round_off, final_amount, amount_paid, balance_due, notes, is_cancelled, cancel_reason, sync_id, sync_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
        [inv.id, b.id, inv.customer_id ?? null, inv.invoice_number, inv.invoice_date, inv.due_date ?? null, inv.place_of_supply, inv.place_of_supply_code, inv.supply_type, inv.customer_name, inv.customer_gstin, inv.customer_pan, inv.customer_address, inv.customer_phone, inv.consignee_same_as_buyer ?? 1, inv.consignee_name, inv.consignee_address, inv.consignee_phone, inv.consignee_gstin, inv.consignee_state, inv.consignee_state_code, inv.delivery_mode, inv.vehicle_number, inv.eway_bill_number, inv.payment_mode, inv.payment_status, inv.subtotal, inv.total_discount, inv.taxable_value, inv.cgst_total, inv.sgst_total, inv.igst_total, inv.total_tax, inv.grand_total, inv.round_off, inv.final_amount, inv.amount_paid, inv.balance_due, inv.notes, inv.is_cancelled, inv.cancel_reason ?? null, inv.sync_id, inv.created_at, inv.updated_at]
      );
    }

    for (const item of data.invoiceItems) {
      await db.runAsync(
        `INSERT OR REPLACE INTO invoice_items (id, invoice_id, product_id, product_name, hsn_sac_code, quantity, unit, unit_price, discount, discount_type, tax_mode, gst_rate, taxable_value, cgst_rate, sgst_rate, igst_rate, cgst_amount, sgst_amount, igst_amount, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [item.id, item.invoice_id, item.product_id ?? null, item.product_name, item.hsn_sac_code, item.quantity, item.unit, item.unit_price, item.discount, item.discount_type, item.tax_mode, item.gst_rate, item.taxable_value, item.cgst_rate, item.sgst_rate, item.igst_rate, item.cgst_amount, item.sgst_amount, item.igst_amount, item.line_total]
      );
    }

    for (const pay of data.payments) {
      await db.runAsync(
        `INSERT OR REPLACE INTO payments (id, business_id, invoice_id, customer_id, amount, payment_mode, payment_date, reference_number, notes, sync_id, sync_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        [pay.id, b.id, pay.invoice_id, pay.customer_id ?? null, pay.amount, pay.payment_mode, pay.payment_date, pay.reference_number, pay.notes, pay.sync_id, pay.created_at]
      );
    }

    for (const k of data.khataEntries) {
      await db.runAsync(
        `INSERT OR REPLACE INTO khata_entries (id, business_id, customer_id, party_name, party_phone, party_address, entry_type, product_id, product_name, quantity, unit, rate, amount, entry_date, payment_mode, notes, invoice_id, sync_id, sync_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
        [k.id, b.id, k.customer_id ?? null, k.party_name, k.party_phone, k.party_address, k.entry_type, k.product_id ?? null, k.product_name, k.quantity ?? 1, k.unit ?? 'PCS', k.rate ?? 0, k.amount, k.entry_date, k.payment_mode ?? 'Cash', k.notes, k.invoice_id ?? null, k.sync_id, k.created_at, k.updated_at]
      );
    }
  });
}
