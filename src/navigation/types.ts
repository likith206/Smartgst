import { NavigatorScreenParams } from '@react-navigation/native';
import { InvoiceTemplateType } from '../types/models';

export type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
  ForgotPassword: undefined;
};

export type MainTabParamList = {
  Dashboard: undefined;
  Bills: undefined;
  KhataBook: undefined;
  Customers: undefined;
  Products: undefined;
  Reports: undefined;
};

export type MainStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList>;
  KhataParty: {
    partyKey: string;
    partyName: string;
    partyPhone: string;
    partyAddress?: string;
    customerId: string | null;
  };
  CreateInvoice:
    | {
        editInvoiceId?: string;
        duplicateFromId?: string;
        preselectedCustomerId?: string;
      }
    | undefined;
  InvoiceDetail: { invoiceId: string };
  InvoicePreview: { invoiceId: string; template?: InvoiceTemplateType };
  CustomerForm: { customerId?: string } | undefined;
  CustomerDetail: { customerId: string };
  ProductForm: { productId?: string } | undefined;
  ProductDetail: { productId: string };
  Payments: undefined;
  Settings: undefined;
  BusinessProfiles: undefined;
  BusinessForm: { businessId?: string } | undefined;
  GstSettings: undefined;
  InvoiceSettings: undefined;
};
