export type SyncStatus = 'pending' | 'synced' | 'error';
export type InvoicePaymentStatus = 'paid' | 'partial' | 'unpaid' | 'cancelled';
export type InvoiceTemplateType = 'classic' | 'standard' | 'modern' | 'compact';
export type TaxMode = 'exclusive' | 'inclusive';
export type DiscountType = 'amount' | 'percent';
export type SupplyType = 'intra_state' | 'inter_state';

export interface UserProfile {
  id: string;
  email: string;
  ownerName: string;
  phone: string;
  passwordHash?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Business {
  id: string;
  userId: string;
  businessName: string;
  ownerName: string;
  gstin: string;
  address: string;
  state: string;
  stateCode: string;
  phone: string;
  email: string;
  logoUri: string | null;
  signatureUri: string | null;
  invoicePrefix: string;
  nextInvoiceNumber: number;
  isDefault: boolean;
  syncId: string;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessSettings {
  id: string;
  businessId: string;
  invoiceTemplate: InvoiceTemplateType;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  upiId: string;
  defaultPaymentTerms: string;
  termsAndConditions: string;
  syncStatus: SyncStatus;
  updatedAt: string;
}

export interface GstSettings {
  id: string;
  businessId: string;
  enabledRates: number[];
  allowCustomRates: boolean;
  maxCustomRate: number;
  defaultTaxMode: TaxMode;
  enableRoundOff: boolean;
  syncStatus: SyncStatus;
  updatedAt: string;
}

export interface Customer {
  id: string;
  businessId: string;
  name: string;
  gstin: string;
  billingAddress: string;
  state: string;
  stateCode: string;
  phone: string;
  email: string;
  syncId: string;
  syncStatus: SyncStatus;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  businessId: string;
  name: string;
  productCode: string;
  hsnCode: string;
  gstRate: number;
  purchasePrice: number;
  sellingPrice: number;
  stockQuantity: number;
  lowStockThreshold: number;
  unit: string;
  taxMode: TaxMode;
  syncId: string;
  syncStatus: SyncStatus;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Invoice {
  id: string;
  businessId: string;
  customerId: string | null;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string | null;
  placeOfSupply: string;
  placeOfSupplyCode: string;
  supplyType: SupplyType;
  customerName: string;
  customerGstin: string;
  customerPan: string;
  customerAddress: string;
  customerPhone: string;
  consigneeSameAsBuyer: boolean;
  consigneeName: string;
  consigneeAddress: string;
  consigneePhone: string;
  consigneeGstin: string;
  consigneeState: string;
  consigneeStateCode: string;
  deliveryMode: string;
  vehicleNumber: string;
  ewayBillNumber: string;
  paymentMode: string;
  paymentStatus: InvoicePaymentStatus;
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
  amountPaid: number;
  balanceDue: number;
  notes: string;
  isCancelled: boolean;
  cancelReason: string | null;
  syncId: string;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceItem {
  id: string;
  invoiceId: string;
  productId: string | null;
  productName: string;
  hsnSacCode: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discount: number;
  discountType: DiscountType;
  taxMode: TaxMode;
  gstRate: number;
  taxableValue: number;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
}

export interface InvoiceWithItems extends Invoice {
  items: InvoiceItem[];
}

export interface Payment {
  id: string;
  businessId: string;
  invoiceId: string;
  customerId: string | null;
  amount: number;
  paymentMode: string;
  paymentDate: string;
  referenceNumber: string;
  notes: string;
  syncId: string;
  syncStatus: SyncStatus;
  createdAt: string;
}

export interface InventoryTransaction {
  id: string;
  businessId: string;
  productId: string;
  invoiceId: string | null;
  transactionType: 'sale' | 'cancel_restore' | 'return' | 'adjustment' | 'opening';
  quantityChange: number;
  balanceAfter: number;
  notes: string;
  syncId: string;
  syncStatus: SyncStatus;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  businessId: string;
  entityType: string;
  entityId: string;
  action: string;
  previousData: string | null;
  newData: string | null;
  performedBy: string | null;
  createdAt: string;
}

export interface DashboardSummary {
  todaySales: number;
  monthSales: number;
  totalGstCollected: number;
  totalInvoices: number;
  pendingInvoicesCount: number;
  paidInvoicesCount: number;
  outstandingAmount: number;
  lowStockCount: number;
}

export type KhataEntryType = 'gave' | 'got';

export interface KhataEntry {
  id: string;
  businessId: string;
  customerId: string | null;
  partyName: string;
  partyPhone: string;
  partyAddress: string;
  entryType: KhataEntryType;
  productId: string | null;
  productName: string;
  quantity: number;
  unit: string;
  rate: number;
  amount: number;
  entryDate: string;
  paymentMode: string;
  notes: string;
  invoiceId: string | null;
  syncId: string;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

export interface KhataPartySummary {
  partyKey: string;
  customerId: string | null;
  partyName: string;
  partyPhone: string;
  partyAddress: string;
  totalGave: number;
  totalGot: number;
  netBalance: number; // positive = You will get (receivable), negative = You will give (advance/payable)
  lastEntryDate: string;
  entryCount: number;
}
