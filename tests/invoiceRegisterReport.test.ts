import { beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import {
  formatCustomerNameAndAddress,
  formatRegisterDate,
  formatReportAmount,
  summarizeInvoiceRegister,
} from '../src/db/repositories/reportRepository';
import { Business, Invoice } from '../src/types/models';

const mockGetAllAsync = vi.fn();
const mockGetFirstAsync = vi.fn();

vi.mock('../src/db/database', () => ({
  getDatabase: vi.fn(async () => ({
    getAllAsync: mockGetAllAsync,
    getFirstAsync: mockGetFirstAsync,
  })),
}));

const capturedPdfHtml: string[] = [];
const capturedPdfOpts: Array<{ width?: number; height?: number }> = [];
const writtenFiles: Record<string, string> = {};

vi.mock('expo-print', () => ({
  printToFileAsync: vi.fn(async (opts: { html: string; width?: number; height?: number }) => {
    capturedPdfHtml.push(opts.html);
    capturedPdfOpts.push({ width: opts.width, height: opts.height });
    return { uri: 'file:///tmp/mock-report.pdf' };
  }),
}));

vi.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  EncodingType: { Base64: 'base64' },
  copyAsync: vi.fn(async () => {}),
  writeAsStringAsync: vi.fn(async (uri: string, content: string) => {
    writtenFiles[uri] = content;
  }),
}));

vi.mock('expo-sharing', () => ({
  isAvailableAsync: vi.fn(async () => false),
  shareAsync: vi.fn(async () => {}),
}));

const sampleBusiness: Business = {
  id: 'biz-1',
  userId: 'user-1',
  businessName: 'Sri Balaji & <Tiles>',
  ownerName: 'Ramesh',
  gstin: '27ABCDE1234F1Z5',
  address: 'Pune',
  state: 'Maharashtra',
  stateCode: '27',
  phone: '9876543210',
  email: '',
  logoUri: null,
  signatureUri: null,
  invoicePrefix: 'INV',
  nextInvoiceNumber: 3,
  isDefault: true,
  syncId: 'sync-biz',
  syncStatus: 'pending',
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
};

describe('Invoice Register Formatting & Queries', () => {
  beforeEach(() => {
    mockGetAllAsync.mockReset();
    capturedPdfHtml.length = 0;
    capturedPdfOpts.length = 0;
    for (const k of Object.keys(writtenFiles)) delete writtenFiles[k];
  });

  it('formats dates as DD-MMM-YYYY and amounts with Indian commas and 2 decimals', () => {
    expect(formatRegisterDate('2026-11-04')).toBe('04-Nov-2026');
    expect(formatRegisterDate('2026-01-09T10:15:00Z')).toBe('09-Jan-2026');
    expect(formatRegisterDate(null)).toBe('-');

    expect(formatReportAmount(36700)).toBe('36,700.00');
    expect(formatReportAmount(2682)).toBe('2,682.00');
    expect(formatReportAmount(42064)).toBe('42,064.00');

    expect(
      formatCustomerNameAndAddress('Verma Store', '12 MG Road, Pune', 'Maharashtra')
    ).toBe('Verma Store, 12 MG Road, Pune');
    expect(
      formatCustomerNameAndAddress('Walk-in', '', 'Maharashtra')
    ).toBe('Walk-in, Maharashtra');
  });

  it('queries invoices chronologically and aggregates distinct HSN/SAC codes per invoice', async () => {
    mockGetAllAsync
      .mockResolvedValueOnce([
        {
          id: 'inv-1',
          invoice_date: '2026-11-04',
          invoice_number: 'INV-0001',
          taxable_value: 36700,
          cgst_total: 2682,
          sgst_total: 2682,
          igst_total: 0,
          final_amount: 42064,
          customer_name: 'Verma Hardware',
          customer_address: 'Shop 4, Pune',
          place_of_supply: 'Maharashtra',
        },
        {
          id: 'inv-2',
          invoice_date: '2026-11-05',
          invoice_number: 'INV-0002',
          taxable_value: 1000,
          cgst_total: 90,
          sgst_total: 90,
          igst_total: 0,
          final_amount: 1180,
          customer_name: 'Cash Customer',
          customer_address: '',
          place_of_supply: 'Maharashtra',
        },
      ])
      .mockResolvedValueOnce([
        { invoice_id: 'inv-1', hsn_sac_code: '69072100' },
        { invoice_id: 'inv-1', hsn_sac_code: '69072200' },
        { invoice_id: 'inv-1', hsn_sac_code: '69072100' },
        { invoice_id: 'inv-1', hsn_sac_code: '69072300' },
        { invoice_id: 'inv-2', hsn_sac_code: '   ' },
      ]);

    const { getInvoiceRegisterReport } = await import(
      '../src/db/repositories/reportRepository'
    );
    const rows = await getInvoiceRegisterReport('biz-1', '2026-11-01', '2026-11-30');

    expect(mockGetAllAsync.mock.calls[0][0]).toContain(
      'ORDER BY invoice_date ASC, created_at ASC'
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      formattedDate: '04-Nov-2026',
      invoiceNumber: 'INV-0001',
      hsnCodes: '69072100,\n69072200,\n69072300',
      taxableValue: 36700,
      cgstTotal: 2682,
      sgstTotal: 2682,
      igstTotal: 0,
      finalAmount: 42064,
      customerNameAndAddress: 'Verma Hardware, Shop 4, Pune',
    });
    expect(rows[1].hsnCodes).toBe('-');
    expect(rows[1].customerNameAndAddress).toBe('Cash Customer, Maharashtra');

    const totals = summarizeInvoiceRegister(rows);
    expect(totals).toEqual({
      hasIgst: false,
      totalTaxable: 37700,
      totalCgst: 2772,
      totalSgst: 2772,
      totalIgst: 0,
      totalGrand: 43244,
    });
  });
});

describe('Report PDF & Excel Exports', () => {
  beforeEach(() => {
    capturedPdfHtml.length = 0;
    capturedPdfOpts.length = 0;
    for (const k of Object.keys(writtenFiles)) delete writtenFiles[k];
  });

  it('exports landscape A4 PDF with Invoice Register first, teal header, escaping, and dynamic IGST', async () => {
    const { exportReportPdf } = await import('../src/services/exportService');

    const registerRows = [
      {
        invoiceId: 'inv-1',
        invoiceDate: '2026-11-04',
        formattedDate: '04-Nov-2026',
        invoiceNumber: 'INV-0001',
        hsnCodes: '69072100,\n69072200',
        taxableValue: 36700,
        cgstTotal: 2682,
        sgstTotal: 2682,
        igstTotal: 0,
        finalAmount: 42064,
        customerName: 'A & B <Corp>',
        customerAddress: 'Plot "7", Nashik',
        placeOfSupply: 'Maharashtra',
        customerNameAndAddress: 'A & B <Corp>, Plot "7", Nashik',
      },
    ];

    await exportReportPdf({
      business: sampleBusiness,
      title: 'MONTHLY Sales & GST Report',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      sales: {
        totalInvoices: 1,
        totalSales: 42064,
        totalTaxable: 36700,
        totalCgst: 2682,
        totalSgst: 2682,
        totalIgst: 0,
        totalGst: 5364,
        totalCollected: 42064,
        totalOutstanding: 0,
        invoices: [] as Invoice[],
      },
      slabs: [],
      customers: [],
      products: [],
      outstanding: [],
      registerRows,
    });

    expect(capturedPdfOpts[0]).toEqual({ width: 842, height: 595 });
    const html = capturedPdfHtml[0];
    expect(html).toContain('@page { size: A4 landscape; margin: 10mm; }');
    expect(html).toContain('background: #0F766E');
    expect(html).toContain('thead { display: table-header-group; }');
    expect(html).toContain('tr { page-break-inside: avoid; }');
    expect(html).toContain('04-Nov-2026');
    expect(html).toContain('69072100,<br/>69072200');
    expect(html).toContain('36,700.00');
    expect(html).toContain('42,064.00');
    expect(html).toContain('Sri Balaji &amp; &lt;Tiles&gt;');
    expect(html).toContain('A &amp; B &lt;Corp&gt;, Plot &quot;7&quot;, Nashik');
    expect(html).not.toContain('Total IGST (&#8377;)');
    expect(html.indexOf('Invoice Register')).toBeLessThan(
      html.indexOf('GST Rate-Wise Summary')
    );

    // Now test with IGST > 0
    await exportReportPdf({
      business: sampleBusiness,
      title: 'Inter-State Report',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      sales: {
        totalInvoices: 1,
        totalSales: 1180,
        totalTaxable: 1000,
        totalCgst: 0,
        totalSgst: 0,
        totalIgst: 180,
        totalGst: 180,
        totalCollected: 1180,
        totalOutstanding: 0,
        invoices: [] as Invoice[],
      },
      slabs: [],
      customers: [],
      products: [],
      outstanding: [],
      registerRows: [{ ...registerRows[0], cgstTotal: 0, sgstTotal: 0, igstTotal: 180, finalAmount: 1180 }],
    });
    expect(capturedPdfHtml[1]).toContain('Total IGST (&#8377;)');
  });

  it('exports Excel with Invoice Register sheet first and existing sheets preserved', async () => {
    const { exportReportExcel } = await import('../src/services/exportService');

    const dest = await exportReportExcel({
      business: sampleBusiness,
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      sales: {
        totalInvoices: 1,
        totalSales: 42064,
        totalTaxable: 36700,
        totalCgst: 2682,
        totalSgst: 2682,
        totalIgst: 0,
        totalGst: 5364,
        totalCollected: 42064,
        totalOutstanding: 0,
        invoices: [],
      },
      slabs: [],
      customers: [],
      products: [],
      outstanding: [],
      registerRows: [
        {
          invoiceId: 'inv-1',
          invoiceDate: '2026-11-04',
          formattedDate: '04-Nov-2026',
          invoiceNumber: 'INV-0001',
          hsnCodes: '69072100,\n69072200',
          taxableValue: 36700,
          cgstTotal: 2682,
          sgstTotal: 2682,
          igstTotal: 0,
          finalAmount: 42064,
          customerName: 'Verma Hardware',
          customerAddress: 'Pune',
          placeOfSupply: 'Maharashtra',
          customerNameAndAddress: 'Verma Hardware, Pune',
        },
      ],
    });

    const b64 = writtenFiles[dest];
    expect(b64).toBeDefined();
    const raw = atob(b64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const files = unzipSync(bytes);

    const workbookXml = strFromU8(files['xl/workbook.xml']);
    expect(workbookXml).toContain('name="Invoice Register" sheetId="1"');
    expect(workbookXml).toContain('name="Summary" sheetId="2"');
    expect(workbookXml).toContain('name="Outstanding"');

    const sheet1 = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(sheet1).toContain('Invoice Date');
    expect(sheet1).toContain('04-Nov-2026');
    expect(sheet1).toContain('69072100,\n69072200');
    expect(sheet1).toContain('36700');
    expect(sheet1).toContain('42064');
    expect(sheet1).toContain('Total (1)');
    expect(sheet1).not.toContain('Total IGST');
  });
});
