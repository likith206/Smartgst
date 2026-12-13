import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { AppButton, AppCard, AppInput } from '../../components/CommonUI';
import {
  CustomerSalesRow,
  formatReportAmount,
  getCustomerSalesReport,
  getGstSlabReport,
  getInvoiceRegisterReport,
  getOutstandingReport,
  getProductSalesReport,
  getSalesReport,
  GstSlabReportRow,
  InvoiceRegisterRow,
  ProductSalesRow,
  SalesReportSummary,
  summarizeInvoiceRegister,
} from '../../db/repositories/reportRepository';
import { exportReportExcel, exportReportPdf } from '../../services/exportService';
import { Invoice } from '../../types/models';
import {
  formatDisplayDate,
  startOfMonthISO,
  startOfWeekISO,
  startOfYearISO,
  todayISO,
} from '../../utils/dateUtils';
import { formatINR } from '../../utils/numberToWords';

type PeriodKey = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';
type ReportTab = 'register' | 'gst' | 'customers' | 'products' | 'outstanding';

export const ReportsScreen: React.FC = () => {
  const { theme } = useTheme();
  const { activeBusiness, dataRevision } = useApp();
  const c = theme.colors;

  const [period, setPeriod] = useState<PeriodKey>('monthly');
  const [startDate, setStartDate] = useState(startOfMonthISO());
  const [endDate, setEndDate] = useState(todayISO());
  const [tab, setTab] = useState<ReportTab>('register');
  const [exporting, setExporting] = useState(false);

  const [sales, setSales] = useState<SalesReportSummary>({
    totalInvoices: 0,
    totalSales: 0,
    totalTaxable: 0,
    totalCgst: 0,
    totalSgst: 0,
    totalIgst: 0,
    totalGst: 0,
    totalCollected: 0,
    totalOutstanding: 0,
    invoices: [],
  });
  const [slabs, setSlabs] = useState<GstSlabReportRow[]>([]);
  const [customers, setCustomers] = useState<CustomerSalesRow[]>([]);
  const [products, setProducts] = useState<ProductSalesRow[]>([]);
  const [outstanding, setOutstanding] = useState<Invoice[]>([]);
  const [registerRows, setRegisterRows] = useState<InvoiceRegisterRow[]>([]);

  const applyPeriod = (p: PeriodKey) => {
    setPeriod(p);
    const today = todayISO();
    if (p === 'daily') {
      setStartDate(today);
      setEndDate(today);
    } else if (p === 'weekly') {
      setStartDate(startOfWeekISO());
      setEndDate(today);
    } else if (p === 'monthly') {
      setStartDate(startOfMonthISO());
      setEndDate(today);
    } else if (p === 'yearly') {
      setStartDate(startOfYearISO());
      setEndDate(today);
    }
  };

  useEffect(() => {
    let active = true;
    if (!activeBusiness) return;
    Promise.all([
      getSalesReport(activeBusiness.id, startDate, endDate),
      getGstSlabReport(activeBusiness.id, startDate, endDate),
      getCustomerSalesReport(activeBusiness.id, startDate, endDate),
      getProductSalesReport(activeBusiness.id, startDate, endDate),
      getOutstandingReport(activeBusiness.id),
      getInvoiceRegisterReport(activeBusiness.id, startDate, endDate),
    ]).then(([s, sl, cu, pr, ou, reg]) => {
      if (!active) return;
      setSales(s);
      setSlabs(sl);
      setCustomers(cu);
      setProducts(pr);
      setOutstanding(ou);
      setRegisterRows(reg);
    });
    return () => {
      active = false;
    };
  }, [activeBusiness, startDate, endDate, dataRevision]);

  const handleExport = async (kind: 'pdf' | 'excel') => {
    if (!activeBusiness) return;
    setExporting(true);
    try {
      if (kind === 'pdf') {
        await exportReportPdf({
          business: activeBusiness,
          title: `${period.toUpperCase()} Sales & GST Report`,
          startDate,
          endDate,
          sales,
          slabs,
          customers,
          products,
          outstanding,
          registerRows,
        });
      } else {
        await exportReportExcel({
          business: activeBusiness,
          startDate,
          endDate,
          sales,
          slabs,
          customers,
          products,
          outstanding,
          registerRows,
        });
      }
    } catch (err: any) {
      Alert.alert('Export Error', err?.message || 'Could not export report.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.safe, { backgroundColor: c.background }]}
    >
      <View
        style={[
          styles.header,
          { backgroundColor: c.surface, borderBottomColor: c.border },
        ]}
      >
        <Text style={[styles.title, { color: c.text }]}>
          Sales & GST Reports
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Period Filter */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginBottom: 10 }}
        >
          <View style={styles.rowGap}>
            {(
              [
                { key: 'daily', label: 'Daily' },
                { key: 'weekly', label: 'Weekly' },
                { key: 'monthly', label: 'Monthly' },
                { key: 'yearly', label: 'Yearly' },
                { key: 'custom', label: 'Custom Dates' },
              ] as const
            ).map((p) => (
              <TouchableOpacity
                key={p.key}
                onPress={() => applyPeriod(p.key)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: period === p.key ? c.primary : c.surface,
                    borderColor: c.border,
                  },
                ]}
              >
                <Text
                  style={{
                    color: period === p.key ? '#FFFFFF' : c.textSecondary,
                    fontWeight: '700',
                    fontSize: 12.5,
                  }}
                >
                  {p.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>

        {period === 'custom' ? (
          <AppCard>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <AppInput
                label="From (YYYY-MM-DD)"
                value={startDate}
                onChangeText={setStartDate}
                containerStyle={{ flex: 1, marginBottom: 0 }}
              />
              <AppInput
                label="To (YYYY-MM-DD)"
                value={endDate}
                onChangeText={setEndDate}
                containerStyle={{ flex: 1, marginBottom: 0 }}
              />
            </View>
          </AppCard>
        ) : (
          <Text style={{ color: c.textMuted, fontSize: 12, marginBottom: 10 }}>
            Showing {formatDisplayDate(startDate)} to {formatDisplayDate(endDate)}
          </Text>
        )}

        {/* Export Actions */}
        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
          <AppButton
            title="Export PDF"
            icon="document-outline"
            variant="primary"
            compact
            loading={exporting}
            style={{ flex: 1 }}
            onPress={() => handleExport('pdf')}
          />
          <AppButton
            title="Export Excel"
            icon="grid-outline"
            variant="accent"
            compact
            loading={exporting}
            style={{ flex: 1 }}
            onPress={() => handleExport('excel')}
          />
        </View>

        {/* Summary KPI Card */}
        <AppCard>
          <View style={styles.kpiGrid}>
            <View style={styles.kpiItem}>
              <Text style={[styles.kpiLabel, { color: c.textMuted }]}>
                Total Sales
              </Text>
              <Text style={[styles.kpiVal, { color: c.primary }]}>
                {formatINR(sales.totalSales)}
              </Text>
            </View>
            <View style={styles.kpiItem}>
              <Text style={[styles.kpiLabel, { color: c.textMuted }]}>
                Taxable Value
              </Text>
              <Text style={[styles.kpiVal, { color: c.text }]}>
                {formatINR(sales.totalTaxable)}
              </Text>
            </View>
            <View style={styles.kpiItem}>
              <Text style={[styles.kpiLabel, { color: c.textMuted }]}>
                Total GST
              </Text>
              <Text style={[styles.kpiVal, { color: c.accent }]}>
                {formatINR(sales.totalGst)}
              </Text>
            </View>
            <View style={styles.kpiItem}>
              <Text style={[styles.kpiLabel, { color: c.textMuted }]}>
                Invoices
              </Text>
              <Text style={[styles.kpiVal, { color: c.text }]}>
                {sales.totalInvoices}
              </Text>
            </View>
          </View>

          <View style={[styles.taxSplit, { borderTopColor: c.border }]}>
            <View style={styles.splitCol}>
              <Text style={{ color: c.textMuted, fontSize: 11.5 }}>CGST</Text>
              <Text style={{ color: c.text, fontWeight: '700' }}>
                {formatINR(sales.totalCgst)}
              </Text>
            </View>
            <View style={styles.splitCol}>
              <Text style={{ color: c.textMuted, fontSize: 11.5 }}>SGST</Text>
              <Text style={{ color: c.text, fontWeight: '700' }}>
                {formatINR(sales.totalSgst)}
              </Text>
            </View>
            <View style={styles.splitCol}>
              <Text style={{ color: c.textMuted, fontSize: 11.5 }}>IGST</Text>
              <Text style={{ color: c.text, fontWeight: '700' }}>
                {formatINR(sales.totalIgst)}
              </Text>
            </View>
          </View>
        </AppCard>

        {/* Compliance Note */}
        <View
          style={[
            styles.noteBox,
            { backgroundColor: c.infoBg, borderColor: c.info },
          ]}
        >
          <Ionicons name="information-circle-outline" size={16} color={c.info} />
          <Text style={{ color: c.info, fontSize: 11.5, flex: 1 }}>
            Reports are formatted for GST record review and transaction reconciliation. File returns directly on the official GST portal.
          </Text>
        </View>

        {/* Report Section Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginBottom: 10 }}
        >
          <View style={styles.rowGap}>
            {(
              [
                { key: 'register', label: 'Invoice Register' },
                { key: 'gst', label: 'GST Breakup' },
                { key: 'customers', label: 'Customer-wise' },
                { key: 'products', label: 'Product-wise' },
                { key: 'outstanding', label: `Outstanding (${outstanding.length})` },
              ] as const
            ).map((t) => (
              <TouchableOpacity
                key={t.key}
                onPress={() => setTab(t.key)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: tab === t.key ? c.accent : c.surface,
                    borderColor: c.border,
                  },
                ]}
              >
                <Text
                  style={{
                    color: tab === t.key ? '#FFFFFF' : c.textSecondary,
                    fontWeight: '700',
                    fontSize: 12.5,
                  }}
                >
                  {t.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>

        {tab === 'register' ? (
          registerRows.length === 0 ? (
            <AppCard>
              <Text style={{ color: c.textMuted, textAlign: 'center' }}>
                No invoices in selected date range.
              </Text>
            </AppCard>
          ) : (
            (() => {
              const regTotals = summarizeInvoiceRegister(registerRows);
              return (
                <AppCard style={{ padding: 0, overflow: 'hidden' }}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator
                    nestedScrollEnabled
                  >
                    <View>
                      <View style={styles.regHeaderRow}>
                        <Text style={[styles.regHeaderCell, { width: 102 }]}>
                          Invoice Date
                        </Text>
                        <Text style={[styles.regHeaderCell, { width: 112 }]}>
                          Invoice No.
                        </Text>
                        <Text style={[styles.regHeaderCell, { width: 120 }]}>
                          HSN/SAC Code(s)
                        </Text>
                        <Text
                          style={[
                            styles.regHeaderCell,
                            styles.regRight,
                            { width: 132 },
                          ]}
                        >
                          Total Taxable Amount (₹)
                        </Text>
                        <Text
                          style={[
                            styles.regHeaderCell,
                            styles.regRight,
                            { width: 108 },
                          ]}
                        >
                          Total CGST (₹)
                        </Text>
                        <Text
                          style={[
                            styles.regHeaderCell,
                            styles.regRight,
                            { width: 108 },
                          ]}
                        >
                          Total SGST (₹)
                        </Text>
                        {regTotals.hasIgst ? (
                          <Text
                            style={[
                              styles.regHeaderCell,
                              styles.regRight,
                              { width: 108 },
                            ]}
                          >
                            Total IGST (₹)
                          </Text>
                        ) : null}
                        <Text
                          style={[
                            styles.regHeaderCell,
                            styles.regRight,
                            { width: 118 },
                          ]}
                        >
                          Grand Total (₹)
                        </Text>
                        <Text
                          style={[
                            styles.regHeaderCell,
                            styles.regLastCell,
                            { width: 240 },
                          ]}
                        >
                          Customer Name & Full Address
                        </Text>
                      </View>

                      {registerRows.map((row, idx) => (
                        <View
                          key={row.invoiceId}
                          style={[
                            styles.regBodyRow,
                            {
                              backgroundColor:
                                idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC',
                            },
                          ]}
                        >
                          <Text style={[styles.regBodyCell, { width: 102 }]}>
                            {row.formattedDate}
                          </Text>
                          <Text
                            style={[
                              styles.regBodyCell,
                              { width: 112, fontWeight: '700' },
                            ]}
                          >
                            {row.invoiceNumber}
                          </Text>
                          <Text style={[styles.regBodyCell, { width: 120 }]}>
                            {row.hsnCodes}
                          </Text>
                          <Text
                            style={[
                              styles.regBodyCell,
                              styles.regRight,
                              { width: 132 },
                            ]}
                          >
                            {formatReportAmount(row.taxableValue)}
                          </Text>
                          <Text
                            style={[
                              styles.regBodyCell,
                              styles.regRight,
                              { width: 108 },
                            ]}
                          >
                            {formatReportAmount(row.cgstTotal)}
                          </Text>
                          <Text
                            style={[
                              styles.regBodyCell,
                              styles.regRight,
                              { width: 108 },
                            ]}
                          >
                            {formatReportAmount(row.sgstTotal)}
                          </Text>
                          {regTotals.hasIgst ? (
                            <Text
                              style={[
                                styles.regBodyCell,
                                styles.regRight,
                                { width: 108 },
                              ]}
                            >
                              {formatReportAmount(row.igstTotal)}
                            </Text>
                          ) : null}
                          <Text
                            style={[
                              styles.regBodyCell,
                              styles.regRight,
                              { width: 118, fontWeight: '700' },
                            ]}
                          >
                            {formatReportAmount(row.finalAmount)}
                          </Text>
                          <Text
                            style={[
                              styles.regBodyCell,
                              styles.regLastCell,
                              { width: 240 },
                            ]}
                          >
                            {row.customerNameAndAddress || '-'}
                          </Text>
                        </View>
                      ))}

                      <View style={styles.regTotalsRow}>
                        <Text
                          style={[
                            styles.regTotalsCell,
                            { width: 334 },
                          ]}
                        >
                          Total ({registerRows.length}{' '}
                          {registerRows.length === 1 ? 'Invoice' : 'Invoices'})
                        </Text>
                        <Text
                          style={[
                            styles.regTotalsCell,
                            styles.regRight,
                            { width: 132 },
                          ]}
                        >
                          {formatReportAmount(regTotals.totalTaxable)}
                        </Text>
                        <Text
                          style={[
                            styles.regTotalsCell,
                            styles.regRight,
                            { width: 108 },
                          ]}
                        >
                          {formatReportAmount(regTotals.totalCgst)}
                        </Text>
                        <Text
                          style={[
                            styles.regTotalsCell,
                            styles.regRight,
                            { width: 108 },
                          ]}
                        >
                          {formatReportAmount(regTotals.totalSgst)}
                        </Text>
                        {regTotals.hasIgst ? (
                          <Text
                            style={[
                              styles.regTotalsCell,
                              styles.regRight,
                              { width: 108 },
                            ]}
                          >
                            {formatReportAmount(regTotals.totalIgst)}
                          </Text>
                        ) : null}
                        <Text
                          style={[
                            styles.regTotalsCell,
                            styles.regRight,
                            { width: 118 },
                          ]}
                        >
                          {formatReportAmount(regTotals.totalGrand)}
                        </Text>
                        <Text
                          style={[
                            styles.regTotalsCell,
                            styles.regLastCell,
                            { width: 240 },
                          ]}
                        />
                      </View>
                    </View>
                  </ScrollView>
                </AppCard>
              );
            })()
          )
        ) : null}

        {tab === 'gst' ? (
          slabs.length === 0 ? (
            <AppCard>
              <Text style={{ color: c.textMuted, textAlign: 'center' }}>
                No GST transactions in selected date range.
              </Text>
            </AppCard>
          ) : (
            slabs.map((s) => (
              <AppCard key={s.gstRate}>
                <View style={styles.rowBetween}>
                  <Text style={{ color: c.primary, fontWeight: '800', fontSize: 15 }}>
                    {s.gstRate}% GST Slab
                  </Text>
                  <Text style={{ color: c.accent, fontWeight: '800', fontSize: 15 }}>
                    Tax: {formatINR(s.totalTax)}
                  </Text>
                </View>
                <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 4 }}>
                  Taxable: {formatINR(s.taxableValue)}
                </Text>
                <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 2 }}>
                  CGST: {formatINR(s.cgstAmount)} &bull; SGST: {formatINR(s.sgstAmount)} &bull; IGST: {formatINR(s.igstAmount)}
                </Text>
              </AppCard>
            ))
          )
        ) : null}

        {tab === 'customers' ? (
          customers.length === 0 ? (
            <AppCard>
              <Text style={{ color: c.textMuted, textAlign: 'center' }}>
                No customer sales in selected date range.
              </Text>
            </AppCard>
          ) : (
            customers.map((cu, idx) => (
              <AppCard key={`${cu.customerName}-${idx}`}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>
                      {cu.customerName}
                    </Text>
                    <Text style={{ color: c.textMuted, fontSize: 12 }}>
                      {cu.invoiceCount} invoice(s){cu.customerGstin ? ` • ${cu.customerGstin}` : ''}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ color: c.primary, fontWeight: '800' }}>
                      {formatINR(cu.totalSales)}
                    </Text>
                    {cu.balanceDue > 0 ? (
                      <Text style={{ color: c.danger, fontSize: 11.5, fontWeight: '700' }}>
                        Due {formatINR(cu.balanceDue)}
                      </Text>
                    ) : null}
                  </View>
                </View>
              </AppCard>
            ))
          )
        ) : null}

        {tab === 'products' ? (
          products.length === 0 ? (
            <AppCard>
              <Text style={{ color: c.textMuted, textAlign: 'center' }}>
                No product sales in selected date range.
              </Text>
            </AppCard>
          ) : (
            products.map((pr, idx) => (
              <AppCard key={`${pr.productName}-${idx}`}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>
                      {pr.productName}
                    </Text>
                    <Text style={{ color: c.textMuted, fontSize: 12 }}>
                      Qty: {pr.totalQuantity} {pr.unit} &bull; HSN: {pr.hsnSacCode || '-'}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ color: c.primary, fontWeight: '800' }}>
                      {formatINR(pr.totalSales)}
                    </Text>
                    <Text style={{ color: c.textSecondary, fontSize: 11.5 }}>
                      GST: {formatINR(pr.totalGst)}
                    </Text>
                  </View>
                </View>
              </AppCard>
            ))
          )
        ) : null}

        {tab === 'outstanding' ? (
          outstanding.length === 0 ? (
            <AppCard>
              <Text style={{ color: c.success, textAlign: 'center', fontWeight: '700' }}>
                All invoices are fully paid!
              </Text>
            </AppCard>
          ) : (
            outstanding.map((inv) => (
              <AppCard key={inv.id}>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={{ color: c.primary, fontWeight: '800' }}>
                      {inv.invoiceNumber}
                    </Text>
                    <Text style={{ color: c.text, fontWeight: '600' }}>
                      {inv.customerName}
                    </Text>
                    <Text style={{ color: c.textMuted, fontSize: 12 }}>
                      {formatDisplayDate(inv.invoiceDate)}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ color: c.danger, fontWeight: '800', fontSize: 15 }}>
                      Due {formatINR(inv.balanceDue)}
                    </Text>
                    <Text style={{ color: c.textMuted, fontSize: 11.5 }}>
                      of {formatINR(inv.finalAmount)}
                    </Text>
                  </View>
                </View>
              </AppCard>
            ))
          )
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
  },
  title: { fontSize: 20, fontWeight: '800' },
  scroll: { padding: 14, paddingBottom: 30 },
  rowGap: { flexDirection: 'row', gap: 7 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: 1,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiItem: { width: '47%' },
  kpiLabel: { fontSize: 11.5, fontWeight: '600' },
  kpiVal: { fontSize: 16.5, fontWeight: '800', marginTop: 2 },
  taxSplit: {
    flexDirection: 'row',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  splitCol: { flex: 1, alignItems: 'center' },
  noteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  regHeaderRow: {
    flexDirection: 'row',
    backgroundColor: '#0F766E',
    borderBottomWidth: 1,
    borderBottomColor: '#CBD5E1',
  },
  regHeaderCell: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 11.5,
    paddingHorizontal: 8,
    paddingVertical: 9,
    borderRightWidth: 1,
    borderRightColor: '#CBD5E1',
  },
  regBodyRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#CBD5E1',
  },
  regBodyCell: {
    color: '#0F172A',
    fontSize: 11.5,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRightWidth: 1,
    borderRightColor: '#CBD5E1',
  },
  regTotalsRow: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderTopWidth: 1,
    borderTopColor: '#94A3B8',
  },
  regTotalsCell: {
    color: '#0F172A',
    fontWeight: '800',
    fontSize: 11.5,
    paddingHorizontal: 8,
    paddingVertical: 9,
    borderRightWidth: 1,
    borderRightColor: '#CBD5E1',
  },
  regLastCell: {
    borderRightWidth: 0,
  },
  regRight: {
    textAlign: 'right',
  },
});
