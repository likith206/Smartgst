import { describe, expect, it } from 'vitest';
import {
  calculateInvoice,
  DEFAULT_GST_CONFIG,
  determineSupplyType,
  validateGstRate,
} from '../src/utils/gstCalculator';
import { amountInWordsINR } from '../src/utils/numberToWords';
import {
  validateEmail,
  validateGSTIN,
  validateHsnSac,
  validatePhone,
} from '../src/utils/validators';
import { buildXlsxBase64 } from '../src/utils/xlsxBuilder';
import { strFromU8, unzipSync } from 'fflate';

describe('GST Calculation Engine', () => {
  it('determines intra-state vs inter-state accurately', () => {
    expect(determineSupplyType('27', '27')).toBe('intra_state');
    expect(determineSupplyType('27', '29')).toBe('inter_state');
  });

  it('computes intra-state CGST + SGST without charging IGST', () => {
    const res = calculateInvoice(
      [
        {
          productName: 'LED Bulb',
          hsnSacCode: '8539',
          quantity: 10,
          unit: 'PCS',
          unitPrice: 100,
          discount: 0,
          gstRate: 18,
          taxMode: 'exclusive',
        },
      ],
      '27',
      '27',
      DEFAULT_GST_CONFIG
    );

    expect(res.supplyType).toBe('intra_state');
    expect(res.taxableValue).toBe(1000);
    expect(res.cgstTotal).toBe(90);
    expect(res.sgstTotal).toBe(90);
    expect(res.igstTotal).toBe(0);
    expect(res.finalAmount).toBe(1180);
  });

  it('computes inter-state IGST without charging CGST/SGST', () => {
    const res = calculateInvoice(
      [
        {
          productName: 'Paint Bucket',
          hsnSacCode: '3209',
          quantity: 2,
          unit: 'BOX',
          unitPrice: 500,
          discount: 10,
          discountType: 'percent',
          gstRate: 28,
          taxMode: 'exclusive',
        },
      ],
      '27',
      '29',
      DEFAULT_GST_CONFIG
    );

    expect(res.supplyType).toBe('inter_state');
    expect(res.subtotal).toBe(1000);
    expect(res.totalDiscount).toBe(100);
    expect(res.taxableValue).toBe(900);
    expect(res.cgstTotal).toBe(0);
    expect(res.sgstTotal).toBe(0);
    expect(res.igstTotal).toBe(252);
    expect(res.finalAmount).toBe(1152);
  });

  it('handles tax-inclusive pricing and mixed GST rates in one invoice', () => {
    const res = calculateInvoice(
      [
        {
          productName: 'Rice Bag (5%)',
          hsnSacCode: '1006',
          quantity: 1,
          unit: 'BAG',
          unitPrice: 105,
          discount: 0,
          gstRate: 5,
          taxMode: 'inclusive',
        },
        {
          productName: 'Detergent (18%)',
          hsnSacCode: '3402',
          quantity: 1,
          unit: 'PKT',
          unitPrice: 118,
          discount: 0,
          gstRate: 18,
          taxMode: 'inclusive',
        },
        {
          productName: 'Book (0%)',
          hsnSacCode: '4901',
          quantity: 2,
          unit: 'PCS',
          unitPrice: 50,
          discount: 0,
          gstRate: 0,
          taxMode: 'exclusive',
        },
      ],
      '07',
      '07',
      DEFAULT_GST_CONFIG
    );

    expect(res.taxSlabs.length).toBe(3);
    expect(res.taxableValue).toBe(300);
    expect(res.cgstTotal).toBe(11.5);
    expect(res.sgstTotal).toBe(11.5);
    expect(res.igstTotal).toBe(0);
    expect(res.finalAmount).toBe(323);
  });

  it('validates custom GST rates against settings', () => {
    expect(validateGstRate(3, DEFAULT_GST_CONFIG).valid).toBe(true);
    expect(
      validateGstRate(3, { ...DEFAULT_GST_CONFIG, allowCustomRates: false }).valid
    ).toBe(false);
    expect(validateGstRate(-5, DEFAULT_GST_CONFIG).valid).toBe(false);
  });

  it('handles decimal round-off consistently', () => {
    const res = calculateInvoice(
      [
        {
          productName: 'Wire',
          hsnSacCode: '8544',
          quantity: 1,
          unit: 'MTR',
          unitPrice: 99.5,
          discount: 0,
          gstRate: 18,
          taxMode: 'exclusive',
        },
      ],
      '27',
      '29',
      DEFAULT_GST_CONFIG
    );

    expect(res.taxableValue).toBe(99.5);
    expect(res.igstTotal).toBe(17.91);
    expect(res.grandTotal).toBe(117.41);
    expect(res.roundOff).toBe(-0.41);
    expect(res.finalAmount).toBe(117);
  });
});

describe('Indian Validators & Number to Words', () => {
  it('validates Indian GSTIN and extracts state code', () => {
    const ok = validateGSTIN('27ABCDE1234F1Z5', true);
    expect(ok.valid).toBe(true);
    expect(ok.stateCode).toBe('27');

    expect(validateGSTIN('INVALID123', true).valid).toBe(false);
    expect(validateGSTIN('', false).valid).toBe(true);
  });

  it('validates Indian phone, email, and HSN/SAC codes', () => {
    expect(validatePhone('+91 9876543210').valid).toBe(true);
    expect(validatePhone('12345').valid).toBe(false);
    expect(validateEmail('shop@smartgst.in').valid).toBe(true);
    expect(validateHsnSac('8539').valid).toBe(true);
    expect(validateHsnSac('12').valid).toBe(false);
  });

  it('formats INR amounts in Indian words', () => {
    expect(amountInWordsINR(125430.5)).toBe(
      'Indian Rupees One Lakh Twenty Five Thousand Four Hundred Thirty and Fifty Paise Only'
    );
  });
});

describe('Secure XLSX Builder', () => {
  it('generates valid multi-sheet OOXML and neutralizes formula/XML injection', () => {
    const b64 = buildXlsxBase64([
      {
        name: 'Summary/Test*',
        rows: [
          ['Customer', 'Amount'],
          ['=CMD()', 1500.5],
          ['A & B <Traders>', -25],
        ],
      },
    ]);
    const raw = atob(b64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      bytes[i] = raw.charCodeAt(i);
    }
    const files = unzipSync(bytes);
    expect(files['xl/workbook.xml']).toBeDefined();
    expect(files['xl/worksheets/sheet1.xml']).toBeDefined();
    const sheetXml = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(sheetXml).toContain('&apos;=CMD()');
    expect(sheetXml).toContain('A &amp; B &lt;Traders&gt;');
    expect(sheetXml).toContain('<v>1500.5</v>');
  });
});
