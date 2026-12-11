export interface IndianState {
  code: string;
  name: string;
  shortName: string;
}

export const INDIAN_STATES: IndianState[] = [
  { code: '01', name: 'Jammu and Kashmir', shortName: 'JK' },
  { code: '02', name: 'Himachal Pradesh', shortName: 'HP' },
  { code: '03', name: 'Punjab', shortName: 'PB' },
  { code: '04', name: 'Chandigarh', shortName: 'CH' },
  { code: '05', name: 'Uttarakhand', shortName: 'UK' },
  { code: '06', name: 'Haryana', shortName: 'HR' },
  { code: '07', name: 'Delhi', shortName: 'DL' },
  { code: '08', name: 'Rajasthan', shortName: 'RJ' },
  { code: '09', name: 'Uttar Pradesh', shortName: 'UP' },
  { code: '10', name: 'Bihar', shortName: 'BR' },
  { code: '11', name: 'Sikkim', shortName: 'SK' },
  { code: '12', name: 'Arunachal Pradesh', shortName: 'AR' },
  { code: '13', name: 'Nagaland', shortName: 'NL' },
  { code: '14', name: 'Manipur', shortName: 'MN' },
  { code: '15', name: 'Mizoram', shortName: 'MZ' },
  { code: '16', name: 'Tripura', shortName: 'TR' },
  { code: '17', name: 'Meghalaya', shortName: 'ML' },
  { code: '18', name: 'Assam', shortName: 'AS' },
  { code: '19', name: 'West Bengal', shortName: 'WB' },
  { code: '20', name: 'Jharkhand', shortName: 'JH' },
  { code: '21', name: 'Odisha', shortName: 'OD' },
  { code: '22', name: 'Chhattisgarh', shortName: 'CG' },
  { code: '23', name: 'Madhya Pradesh', shortName: 'MP' },
  { code: '24', name: 'Gujarat', shortName: 'GJ' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu', shortName: 'DN' },
  { code: '27', name: 'Maharashtra', shortName: 'MH' },
  { code: '29', name: 'Karnataka', shortName: 'KA' },
  { code: '30', name: 'Goa', shortName: 'GA' },
  { code: '31', name: 'Lakshadweep', shortName: 'LD' },
  { code: '32', name: 'Kerala', shortName: 'KL' },
  { code: '33', name: 'Tamil Nadu', shortName: 'TN' },
  { code: '34', name: 'Puducherry', shortName: 'PY' },
  { code: '35', name: 'Andaman and Nicobar Islands', shortName: 'AN' },
  { code: '36', name: 'Telangana', shortName: 'TS' },
  { code: '37', name: 'Andhra Pradesh', shortName: 'AP' },
  { code: '38', name: 'Ladakh', shortName: 'LA' },
  { code: '97', name: 'Other Territory', shortName: 'OT' },
];

export const DEFAULT_GST_RATES: number[] = [0, 5, 12, 18, 28];

export const PRODUCT_UNITS: string[] = [
  'PCS',
  'NOS',
  'KGS',
  'GMS',
  'LTR',
  'ML',
  'MTR',
  'BOX',
  'BAG',
  'PKT',
  'SET',
  'DOZ',
  'HRS',
  'SQF',
  'BTL',
  'QTL',
  'TON',
];

export const PAYMENT_MODES = [
  'Cash',
  'UPI',
  'Bank Transfer',
  'Card',
  'Credit',
  'Other',
] as const;

export type PaymentMode = (typeof PAYMENT_MODES)[number];

export function findStateByCode(code: string): IndianState | undefined {
  return INDIAN_STATES.find((s) => s.code === code.trim());
}

export function findStateByName(name: string): IndianState | undefined {
  const normalized = name.trim().toLowerCase();
  return INDIAN_STATES.find((s) => s.name.toLowerCase() === normalized);
}
