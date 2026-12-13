-- SmartGST PostgreSQL / Supabase Initial Schema
-- Includes all core tables, relationships, indexes, audit logs, and Row Level Security (RLS)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users profile table (linked to Supabase auth.users)
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  owner_name TEXT NOT NULL,
  phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Businesses (supports multiple businesses per user)
CREATE TABLE IF NOT EXISTS public.businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  business_name TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  gstin TEXT,
  address TEXT NOT NULL,
  state TEXT NOT NULL,
  state_code TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  logo_uri TEXT,
  signature_uri TEXT,
  invoice_prefix TEXT NOT NULL DEFAULT 'INV',
  next_invoice_number INTEGER NOT NULL DEFAULT 1,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  sync_id UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Business settings (bank details, templates, payment terms)
CREATE TABLE IF NOT EXISTS public.business_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL UNIQUE REFERENCES public.businesses(id) ON DELETE CASCADE,
  invoice_template TEXT NOT NULL DEFAULT 'classic',
  bank_name TEXT,
  account_number TEXT,
  ifsc_code TEXT,
  upi_id TEXT,
  default_payment_terms TEXT DEFAULT 'Due on receipt',
  terms_and_conditions TEXT DEFAULT '1. Goods once sold will not be taken back.\n2. Subject to local jurisdiction.',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. GST settings per business
CREATE TABLE IF NOT EXISTS public.gst_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL UNIQUE REFERENCES public.businesses(id) ON DELETE CASCADE,
  enabled_rates JSONB NOT NULL DEFAULT '[0, 5, 12, 18, 28]'::jsonb,
  allow_custom_rates BOOLEAN NOT NULL DEFAULT TRUE,
  max_custom_rate NUMERIC(5,2) NOT NULL DEFAULT 100.00,
  default_tax_mode TEXT NOT NULL DEFAULT 'exclusive' CHECK (default_tax_mode IN ('exclusive', 'inclusive')),
  enable_round_off BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Customers
CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  gstin TEXT,
  billing_address TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL,
  state_code TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  sync_id UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Products & Inventory
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  product_code TEXT,
  hsn_code TEXT NOT NULL DEFAULT '',
  gst_rate NUMERIC(5,2) NOT NULL DEFAULT 18.00,
  purchase_price NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  selling_price NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  stock_quantity NUMERIC(12,3) NOT NULL DEFAULT 0.000,
  low_stock_threshold NUMERIC(12,3) NOT NULL DEFAULT 5.000,
  unit TEXT NOT NULL DEFAULT 'PCS',
  tax_mode TEXT NOT NULL DEFAULT 'exclusive' CHECK (tax_mode IN ('exclusive', 'inclusive')),
  sync_id UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Invoices
CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  invoice_number TEXT NOT NULL,
  invoice_date DATE NOT NULL,
  due_date DATE,
  place_of_supply TEXT NOT NULL,
  place_of_supply_code TEXT NOT NULL,
  supply_type TEXT NOT NULL CHECK (supply_type IN ('intra_state', 'inter_state')),
  customer_name TEXT NOT NULL,
  customer_gstin TEXT,
  customer_pan TEXT NOT NULL DEFAULT '',
  customer_address TEXT,
  customer_phone TEXT,
  consignee_same_as_buyer BOOLEAN NOT NULL DEFAULT TRUE,
  consignee_name TEXT NOT NULL DEFAULT '',
  consignee_address TEXT NOT NULL DEFAULT '',
  consignee_phone TEXT NOT NULL DEFAULT '',
  consignee_gstin TEXT NOT NULL DEFAULT '',
  consignee_state TEXT NOT NULL DEFAULT '',
  consignee_state_code TEXT NOT NULL DEFAULT '',
  delivery_mode TEXT NOT NULL DEFAULT '',
  vehicle_number TEXT NOT NULL DEFAULT '',
  eway_bill_number TEXT NOT NULL DEFAULT '',
  payment_mode TEXT NOT NULL DEFAULT 'Cash',
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('paid', 'partial', 'unpaid', 'cancelled')),
  subtotal NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total_discount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  taxable_value NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  cgst_total NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  sgst_total NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  igst_total NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total_tax NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  grand_total NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  round_off NUMERIC(10,2) NOT NULL DEFAULT 0.00,
  final_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  amount_paid NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  balance_due NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  notes TEXT,
  is_cancelled BOOLEAN NOT NULL DEFAULT FALSE,
  cancel_reason TEXT,
  sync_id UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, invoice_number)
);

-- 8. Invoice Items
CREATE TABLE IF NOT EXISTS public.invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  hsn_sac_code TEXT NOT NULL DEFAULT '',
  quantity NUMERIC(12,3) NOT NULL,
  unit TEXT NOT NULL DEFAULT 'PCS',
  unit_price NUMERIC(12,2) NOT NULL,
  discount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  discount_type TEXT NOT NULL DEFAULT 'amount' CHECK (discount_type IN ('amount', 'percent')),
  tax_mode TEXT NOT NULL DEFAULT 'exclusive' CHECK (tax_mode IN ('exclusive', 'inclusive')),
  gst_rate NUMERIC(5,2) NOT NULL,
  taxable_value NUMERIC(14,2) NOT NULL,
  cgst_rate NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  sgst_rate NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  igst_rate NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  cgst_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  sgst_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  igst_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  line_total NUMERIC(14,2) NOT NULL
);

-- 9. Payments
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  payment_mode TEXT NOT NULL,
  payment_date DATE NOT NULL,
  reference_number TEXT,
  notes TEXT,
  sync_id UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Inventory Transactions
CREATE TABLE IF NOT EXISTS public.inventory_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN ('sale', 'cancel_restore', 'return', 'adjustment', 'opening')),
  quantity_change NUMERIC(12,3) NOT NULL,
  balance_after NUMERIC(12,3) NOT NULL,
  notes TEXT,
  sync_id UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Audit Logs (never silently overwrite finalized invoices)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  action TEXT NOT NULL,
  previous_data JSONB,
  new_data JSONB,
  performed_by UUID REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Khata Book Entries (Udhar / Jama Party Ledger)
CREATE TABLE IF NOT EXISTS public.khata_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  party_name TEXT NOT NULL,
  party_phone TEXT NOT NULL DEFAULT '',
  party_address TEXT NOT NULL DEFAULT '',
  entry_type TEXT NOT NULL CHECK (entry_type IN ('gave', 'got')),
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL DEFAULT '',
  quantity NUMERIC(12,3) NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT 'PCS',
  rate NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  entry_date DATE NOT NULL,
  payment_mode TEXT NOT NULL DEFAULT 'Cash',
  notes TEXT NOT NULL DEFAULT '',
  invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  sync_id UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_businesses_user ON public.businesses(user_id);
CREATE INDEX IF NOT EXISTS idx_customers_business ON public.customers(business_id);
CREATE INDEX IF NOT EXISTS idx_products_business ON public.products(business_id);
CREATE INDEX IF NOT EXISTS idx_invoices_business_date ON public.invoices(business_id, invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_customer ON public.invoices(customer_id);
CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON public.invoice_items(invoice_id);
CREATE INDEX IF NOT EXISTS idx_payments_invoice ON public.payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_inventory_tx_product ON public.inventory_transactions(product_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(business_id, entity_type, entity_id);

-- Row Level Security (RLS)
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gst_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own profile" ON public.users
  FOR ALL USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

CREATE POLICY "Users manage own businesses" ON public.businesses
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Business settings owner access" ON public.business_settings
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  );

CREATE POLICY "GST settings owner access" ON public.gst_settings
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  );

CREATE POLICY "Customers owner access" ON public.customers
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  );

CREATE POLICY "Products owner access" ON public.products
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  );

CREATE POLICY "Invoices owner access" ON public.invoices
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  );

CREATE POLICY "Invoice items owner access" ON public.invoice_items
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.invoices i
      JOIN public.businesses b ON b.id = i.business_id
      WHERE i.id = invoice_id AND b.user_id = auth.uid()
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.invoices i
      JOIN public.businesses b ON b.id = i.business_id
      WHERE i.id = invoice_id AND b.user_id = auth.uid()
    )
  );

CREATE POLICY "Payments owner access" ON public.payments
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  );

CREATE POLICY "Inventory tx owner access" ON public.inventory_transactions
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  );

CREATE POLICY "Audit logs owner read" ON public.audit_logs
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  );

CREATE POLICY "Audit logs owner insert" ON public.audit_logs
  FOR INSERT WITH CHECK (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  );

CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are immutable and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

CREATE OR REPLACE FUNCTION public.validate_invoice_financials()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.subtotal < 0 OR NEW.total_discount < 0 OR NEW.taxable_value < 0
     OR NEW.cgst_total < 0 OR NEW.sgst_total < 0 OR NEW.igst_total < 0
     OR NEW.final_amount < 0 OR NEW.amount_paid < 0 THEN
    RAISE EXCEPTION 'Invoice financial totals cannot be negative.';
  END IF;

  IF NEW.supply_type = 'intra_state' AND NEW.igst_total <> 0 THEN
    RAISE EXCEPTION 'IGST cannot be applied on intra-state supplies.';
  END IF;
  IF NEW.supply_type = 'inter_state' AND (NEW.cgst_total <> 0 OR NEW.sgst_total <> 0) THEN
    RAISE EXCEPTION 'CGST/SGST cannot be applied on inter-state supplies.';
  END IF;

  NEW.total_tax := ROUND(NEW.cgst_total + NEW.sgst_total + NEW.igst_total, 2);
  IF NEW.is_cancelled THEN
    NEW.balance_due := 0.00;
    NEW.payment_status := 'cancelled';
  ELSE
    NEW.balance_due := GREATEST(0.00, ROUND(NEW.final_amount - NEW.amount_paid, 2));
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_validate_invoice_financials ON public.invoices;
CREATE TRIGGER trg_validate_invoice_financials
  BEFORE INSERT OR UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.validate_invoice_financials();

ALTER TABLE public.khata_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Khata entries owner access" ON public.khata_entries
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_id AND b.user_id = auth.uid())
  );
