export type TaxMode = 'exclusive' | 'inclusive';
export type DiscountType = 'amount' | 'percent';
export type SupplyType = 'intra_state' | 'inter_state';

export interface GstCalculationConfig {
  enabledRates: number[];
  allowCustomRates: boolean;
  maxCustomRate: number;
  defaultTaxMode: TaxMode;
  enableRoundOff: boolean;
}

export const DEFAULT_GST_CONFIG: GstCalculationConfig = {
  enabledRates: [0, 5, 12, 18, 28],
  allowCustomRates: true,
  maxCustomRate: 100,
  defaultTaxMode: 'exclusive',
  enableRoundOff: true,
};

export interface InvoiceLineInput {
  id?: string;
  productId?: string | null;
  productName: string;
  hsnSacCode: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discount: number;
  discountType?: DiscountType;
  gstRate: number;
  taxMode?: TaxMode;
}

export interface CalculatedInvoiceLine extends InvoiceLineInput {
  discountType: DiscountType;
  taxMode: TaxMode;
  grossAmount: number;
  discountAmount: number;
  taxableValue: number;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
  lineTotal: number;
}

export interface TaxSlabBreakup {
  gstRate: number;
  taxableValue: number;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
}

export interface InvoiceCalculationResult {
  supplyType: SupplyType;
  lines: CalculatedInvoiceLine[];
  taxSlabs: TaxSlabBreakup[];
  subtotal: number;
  totalDiscount: number;
  taxableValue: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  totalTax: number;
  grandTotal: number;
  roundOff: number;
  finalAmount: number;
}

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function determineSupplyType(
  businessStateCode: string,
  placeOfSupplyCode: string
): SupplyType {
  const bCode = (businessStateCode || '').trim().padStart(2, '0');
  const pCode = (placeOfSupplyCode || '').trim().padStart(2, '0');
  if (!bCode || !pCode) return 'intra_state';
  return bCode === pCode ? 'intra_state' : 'inter_state';
}

export function validateGstRate(
  rate: number,
  config: GstCalculationConfig = DEFAULT_GST_CONFIG
): { valid: boolean; error?: string } {
  if (!Number.isFinite(rate) || rate < 0) {
    return { valid: false, error: 'GST rate cannot be negative.' };
  }
  if (rate > config.maxCustomRate) {
    return {
      valid: false,
      error: `GST rate cannot exceed ${config.maxCustomRate}%.`,
    };
  }
  const rounded = round2(rate);
  if (!config.allowCustomRates && !config.enabledRates.includes(rounded)) {
    return {
      valid: false,
      error: `GST rate ${rounded}% is not enabled in GST settings.`,
    };
  }
  return { valid: true };
}

export function calculateInvoiceLine(
  input: InvoiceLineInput,
  supplyType: SupplyType,
  defaultTaxMode: TaxMode = 'exclusive'
): CalculatedInvoiceLine {
  const qty = Math.max(0, Number(input.quantity) || 0);
  const unitPrice = Math.max(0, Number(input.unitPrice) || 0);
  const gstRate = Math.max(0, round2(Number(input.gstRate) || 0));
  const discountType: DiscountType = input.discountType ?? 'amount';
  const taxMode: TaxMode = input.taxMode ?? defaultTaxMode;

  const grossRaw = round2(qty * unitPrice);
  const rawDiscount = Math.max(0, Number(input.discount) || 0);
  const discountAmount =
    discountType === 'percent'
      ? round2(grossRaw * Math.min(rawDiscount, 100) / 100)
      : round2(Math.min(rawDiscount, grossRaw));

  const netAmountAfterDiscount = round2(Math.max(0, grossRaw - discountAmount));

  let taxableValue = 0;
  let grossAmount = grossRaw;

  if (taxMode === 'inclusive' && gstRate > 0) {
    taxableValue = round2(netAmountAfterDiscount / (1 + gstRate / 100));
    grossAmount = round2(taxableValue + discountAmount);
  } else {
    taxableValue = netAmountAfterDiscount;
  }

  let cgstRate = 0;
  let sgstRate = 0;
  let igstRate = 0;
  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;

  // Never charge CGST/SGST and IGST simultaneously for the same taxable supply.
  if (supplyType === 'intra_state') {
    cgstRate = round2(gstRate / 2);
    sgstRate = round2(gstRate / 2);
    cgstAmount = round2((taxableValue * cgstRate) / 100);
    sgstAmount = round2((taxableValue * sgstRate) / 100);
    igstRate = 0;
    igstAmount = 0;
  } else {
    cgstRate = 0;
    sgstRate = 0;
    cgstAmount = 0;
    sgstAmount = 0;
    igstRate = gstRate;
    igstAmount = round2((taxableValue * igstRate) / 100);
  }

  const totalTax = round2(cgstAmount + sgstAmount + igstAmount);
  const lineTotal = round2(taxableValue + totalTax);

  return {
    ...input,
    quantity: qty,
    unitPrice,
    gstRate,
    discountType,
    taxMode,
    grossAmount,
    discountAmount,
    taxableValue,
    cgstRate,
    sgstRate,
    igstRate,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalTax,
    lineTotal,
  };
}

export function calculateInvoice(
  items: InvoiceLineInput[],
  businessStateCode: string,
  placeOfSupplyCode: string,
  config: GstCalculationConfig = DEFAULT_GST_CONFIG
): InvoiceCalculationResult {
  const supplyType = determineSupplyType(businessStateCode, placeOfSupplyCode);
  const lines = items.map((item) =>
    calculateInvoiceLine(item, supplyType, config.defaultTaxMode)
  );

  const slabMap = new Map<number, TaxSlabBreakup>();
  let subtotal = 0;
  let totalDiscount = 0;
  let taxableValue = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let igstTotal = 0;

  for (const line of lines) {
    subtotal = round2(subtotal + line.grossAmount);
    totalDiscount = round2(totalDiscount + line.discountAmount);
    taxableValue = round2(taxableValue + line.taxableValue);
    cgstTotal = round2(cgstTotal + line.cgstAmount);
    sgstTotal = round2(sgstTotal + line.sgstAmount);
    igstTotal = round2(igstTotal + line.igstAmount);

    const existing = slabMap.get(line.gstRate);
    if (existing) {
      existing.taxableValue = round2(existing.taxableValue + line.taxableValue);
      existing.cgstAmount = round2(existing.cgstAmount + line.cgstAmount);
      existing.sgstAmount = round2(existing.sgstAmount + line.sgstAmount);
      existing.igstAmount = round2(existing.igstAmount + line.igstAmount);
      existing.totalTax = round2(existing.totalTax + line.totalTax);
    } else {
      slabMap.set(line.gstRate, {
        gstRate: line.gstRate,
        taxableValue: line.taxableValue,
        cgstRate: line.cgstRate,
        sgstRate: line.sgstRate,
        igstRate: line.igstRate,
        cgstAmount: line.cgstAmount,
        sgstAmount: line.sgstAmount,
        igstAmount: line.igstAmount,
        totalTax: line.totalTax,
      });
    }
  }

  const totalTax = round2(cgstTotal + sgstTotal + igstTotal);
  const grandTotal = round2(taxableValue + totalTax);
  const roundedFinal = config.enableRoundOff ? Math.round(grandTotal) : grandTotal;
  const roundOff = config.enableRoundOff ? round2(roundedFinal - grandTotal) : 0;
  const finalAmount = round2(grandTotal + roundOff);

  const taxSlabs = Array.from(slabMap.values()).sort(
    (a, b) => a.gstRate - b.gstRate
  );

  return {
    supplyType,
    lines,
    taxSlabs,
    subtotal,
    totalDiscount,
    taxableValue,
    cgstTotal,
    sgstTotal,
    igstTotal,
    totalTax,
    grandTotal,
    roundOff,
    finalAmount,
  };
}
