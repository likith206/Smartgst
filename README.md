# SmartGST – GST Billing & Invoice Management Mobile App

SmartGST is a production-ready, offline-first Indian GST billing and invoice management mobile application built with **React Native (Expo)**, **TypeScript**, **SQLite (`expo-sqlite`)**, and **Supabase**.

## Key Features

1. **Authentication & Multi-Business Profiles**
   - Login, Registration, Forgot Password, and User Profile management.
   - Full business setup: Business name, Owner name, GSTIN (auto-detects state & code), Address, State & State Code, Phone, Email, Logo upload (Camera/Gallery), and Default Invoice Prefix.
   - Switch between or manage multiple business profiles.

2. **Home Dashboard**
   - Real-time metrics: Sales Today, Sales This Month, Total GST Collected, Total Invoices, Paid & Pending counts, and Outstanding Dues.
   - Low-stock inventory alerts, online/offline sync indicator, light/dark theme toggle, and large quick-action buttons.

3. **GST Billing Engine (`src/utils/gstCalculator.ts`)**
   - Automatic intra-state (`CGST + SGST`) vs inter-state (`IGST`) determination from Business State and Place of Supply (never charging both simultaneously).
   - Supports `0%`, `5%`, `12%`, `18%`, `28%`, and configurable custom GST rates.
   - Supports both **tax-exclusive** and **tax-inclusive** prices, per-item discounts (`₹` or `%`), mixed GST rates on the same invoice, 2-decimal precision, and configurable round-off.

4. **Professional PDF Invoices (`src/services/pdfService.ts`)**
   - Three invoice templates: **Classic Navy**, **Modern Green**, and **Compact Bill**.
   - Includes Business Logo, GSTIN, Customer & Place of Supply, HSN/SAC codes, CGST/SGST/IGST slab breakup, Amount in Indian Words, Bank/UPI details, Terms & Conditions, and Authorized Signature.
   - Preview before saving, Download PDF, Print, Share via WhatsApp, and Share via Email.

5. **Customers, Products & Inventory**
   - Full Customer CRUD, search, GSTIN validation, purchase history, and pending payment tracking.
   - Product catalog with HSN/SAC, purchase/selling price, GST rate, unit of measurement, low-stock alerts, automatic stock deduction on billing, stock restoration on cancellation, and sales returns ledger.

6. **Payments, Bill History & Audit Logs**
   - Supports Cash, UPI, Bank Transfer, Card, Credit, and Other payment modes; partial and full payments; WhatsApp/SMS payment reminders.
   - Bill History search & filters, Duplicate Invoice, Audited Edit, and Cancel Invoice with full `audit_logs` history.

7. **Sales & GST Reports (`src/screens/reports/ReportsScreen.tsx`)**
   - Daily, Weekly, Monthly, Yearly, and Custom Date Range filters.
   - GST Slab breakup (CGST, SGST, IGST), Customer-wise sales, Product-wise sales, and Outstanding reports.
   - Export reports to **PDF** and **Excel (`.xlsx`)**.

8. **Offline Mode & Supabase Sync**
   - Works 100% offline using local SQLite (`smartgst.db`) and automatically syncs pending records to Supabase with idempotent `sync_id` keys when connectivity returns.

## Setup & Running

```bash
# 1. Install dependencies
npm install

# 2. (Optional) Configure Supabase for cloud sync
cp .env.example .env
# Fill in EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY
# Apply supabase/migrations/001_initial_schema.sql in your Supabase SQL Editor

# 3. Start Expo
npx expo start

# 4. Run TypeScript check and unit tests
npm run typecheck
npm test
```
