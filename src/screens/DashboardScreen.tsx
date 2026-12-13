import React, { useCallback, useEffect, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme } from '../context/ThemeContext';
import { useApp } from '../context/AppContext';
import { AppButton, AppCard, StatusBadge } from '../components/CommonUI';
import { getDashboardSummary } from '../db/repositories/reportRepository';
import { listInvoices } from '../db/repositories/invoiceRepository';
import { DashboardSummary, Invoice } from '../types/models';
import { formatINR } from '../utils/numberToWords';
import { formatDisplayDate } from '../utils/dateUtils';
import { MainStackParamList } from '../navigation/types';

type Nav = NativeStackNavigationProp<MainStackParamList>;

export const DashboardScreen: React.FC = () => {
  const { theme, colorMode, toggleTheme } = useTheme();
  const {
    activeBusiness,
    isOnline,
    pendingSyncCount,
    triggerSync,
    dataRevision,
  } = useApp();
  const navigation = useNavigation<Nav>();
  const c = theme.colors;

  const [summary, setSummary] = useState<DashboardSummary>({
    todaySales: 0,
    monthSales: 0,
    totalGstCollected: 0,
    totalInvoices: 0,
    pendingInvoicesCount: 0,
    paidInvoicesCount: 0,
    outstandingAmount: 0,
    lowStockCount: 0,
  });
  const [recentInvoices, setRecentInvoices] = useState<Invoice[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    if (!activeBusiness) return;
    const [sum, recent] = await Promise.all([
      getDashboardSummary(activeBusiness.id),
      listInvoices(activeBusiness.id, { limit: 6 }),
    ]);
    setSummary(sum);
    setRecentInvoices(recent);
  }, [activeBusiness]);

  useEffect(() => {
    let active = true;
    if (!activeBusiness) return;
    Promise.all([
      getDashboardSummary(activeBusiness.id),
      listInvoices(activeBusiness.id, { limit: 6 }),
    ]).then(([sum, recent]) => {
      if (!active) return;
      setSummary(sum);
      setRecentInvoices(recent);
    });
    return () => {
      active = false;
    };
  }, [activeBusiness, dataRevision]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await loadData();
      if (isOnline && pendingSyncCount > 0) {
        await triggerSync();
      }
    } finally {
      setRefreshing(false);
    }
  };

  const statusTone = (status: Invoice['paymentStatus']) => {
    switch (status) {
      case 'paid':
        return 'success';
      case 'partial':
        return 'warning';
      case 'cancelled':
        return 'neutral';
      default:
        return 'danger';
    }
  };

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.safe, { backgroundColor: c.background }]}
    >
      {/* Top Bar */}
      <View
        style={[
          styles.topBar,
          { backgroundColor: c.surface, borderBottomColor: c.border },
        ]}
      >
        <TouchableOpacity
          style={{ flex: 1 }}
          onPress={() => navigation.navigate('BusinessProfiles')}
        >
          <View style={styles.bizSwitchRow}>
            <Text
              numberOfLines={1}
              style={[styles.bizName, { color: c.primary }]}
            >
              {activeBusiness?.businessName || 'SmartGST'}
            </Text>
            <Ionicons name="chevron-down" size={16} color={c.primary} />
          </View>
          <Text style={[styles.gstinSub, { color: c.textMuted }]}>
            {activeBusiness?.gstin
              ? `GSTIN: ${activeBusiness.gstin}`
              : `${activeBusiness?.state || 'India'} (${activeBusiness?.stateCode || '--'})`}
          </Text>
        </TouchableOpacity>

        <View style={styles.topActions}>
          <TouchableOpacity
            onPress={() => triggerSync()}
            style={[
              styles.syncPill,
              {
                backgroundColor: isOnline ? c.successBg : c.warningBg,
              },
            ]}
          >
            <Ionicons
              name={isOnline ? 'cloud-done-outline' : 'cloud-offline-outline'}
              size={14}
              color={isOnline ? c.success : c.warning}
            />
            <Text
              style={{
                fontSize: 11,
                fontWeight: '700',
                color: isOnline ? c.success : c.warning,
              }}
            >
              {isOnline
                ? pendingSyncCount > 0
                  ? `${pendingSyncCount} Sync`
                  : 'Online'
                : 'Offline'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={toggleTheme} style={styles.iconBtn}>
            <Ionicons
              name={colorMode === 'dark' ? 'sunny-outline' : 'moon-outline'}
              size={21}
              color={c.text}
            />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => navigation.navigate('Settings')}
            style={styles.iconBtn}
          >
            <Ionicons name="settings-outline" size={21} color={c.text} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {/* Primary CTA */}
        <AppButton
          title="Create New GST Invoice"
          icon="add-circle-outline"
          variant="accent"
          onPress={() => navigation.navigate('CreateInvoice')}
          style={styles.heroBtn}
        />

        {/* Key Business Metrics */}
        <View style={styles.metricsGrid}>
          <View
            style={[
              styles.metricCard,
              { backgroundColor: c.primary, borderColor: c.primary },
            ]}
          >
            <Text style={styles.metricLabelLight}>Sales Today</Text>
            <Text style={styles.metricValLight}>
              {formatINR(summary.todaySales)}
            </Text>
          </View>

          <View
            style={[
              styles.metricCard,
              { backgroundColor: c.card, borderColor: c.border },
            ]}
          >
            <Text style={[styles.metricLabel, { color: c.textSecondary }]}>
              Sales This Month
            </Text>
            <Text style={[styles.metricVal, { color: c.text }]}>
              {formatINR(summary.monthSales)}
            </Text>
          </View>

          <View
            style={[
              styles.metricCard,
              { backgroundColor: c.card, borderColor: c.border },
            ]}
          >
            <Text style={[styles.metricLabel, { color: c.textSecondary }]}>
              Total GST Collected
            </Text>
            <Text style={[styles.metricVal, { color: c.accent }]}>
              {formatINR(summary.totalGstCollected)}
            </Text>
          </View>

          <View
            style={[
              styles.metricCard,
              { backgroundColor: c.card, borderColor: c.border },
            ]}
          >
            <Text style={[styles.metricLabel, { color: c.textSecondary }]}>
              Outstanding Dues
            </Text>
            <Text
              style={[
                styles.metricVal,
                {
                  color:
                    summary.outstandingAmount > 0 ? c.danger : c.accent,
                },
              ]}
            >
              {formatINR(summary.outstandingAmount)}
            </Text>
          </View>
        </View>

        {/* Invoice & Payment Counters */}
        <AppCard style={styles.counterCard}>
          <View style={styles.counterCol}>
            <Text style={[styles.counterNum, { color: c.primary }]}>
              {summary.totalInvoices}
            </Text>
            <Text style={[styles.counterLabel, { color: c.textMuted }]}>
              Total Invoices
            </Text>
          </View>
          <View style={[styles.divider, { backgroundColor: c.border }]} />
          <View style={styles.counterCol}>
            <Text style={[styles.counterNum, { color: c.success }]}>
              {summary.paidInvoicesCount}
            </Text>
            <Text style={[styles.counterLabel, { color: c.textMuted }]}>
              Paid
            </Text>
          </View>
          <View style={[styles.divider, { backgroundColor: c.border }]} />
          <View style={styles.counterCol}>
            <Text style={[styles.counterNum, { color: c.warning }]}>
              {summary.pendingInvoicesCount}
            </Text>
            <Text style={[styles.counterLabel, { color: c.textMuted }]}>
              Pending
            </Text>
          </View>
        </AppCard>

        {summary.lowStockCount > 0 ? (
          <TouchableOpacity
            onPress={() => navigation.navigate('MainTabs', { screen: 'Products' })}
            style={[
              styles.alertStrip,
              { backgroundColor: c.warningBg, borderColor: c.warning },
            ]}
          >
            <Ionicons name="warning-outline" size={18} color={c.warning} />
            <Text style={[styles.alertText, { color: c.warning }]}>
              {summary.lowStockCount} product(s) are low on stock. Tap to review inventory.
            </Text>
          </TouchableOpacity>
        ) : null}

        {/* Quick Actions */}
        <Text style={[styles.sectionTitle, { color: c.text }]}>
          Quick Actions
        </Text>
        <View style={styles.quickGrid}>
          {[
            {
              title: 'Create Invoice',
              icon: 'document-text-outline' as const,
              color: c.accent,
              onPress: () => navigation.navigate('CreateInvoice'),
            },
            {
              title: 'Add Customer',
              icon: 'person-add-outline' as const,
              color: c.primary,
              onPress: () => navigation.navigate('CustomerForm'),
            },
            {
              title: 'Add Product',
              icon: 'cube-outline' as const,
              color: c.primary,
              onPress: () => navigation.navigate('ProductForm'),
            },
            {
              title: 'View Bills',
              icon: 'receipt-outline' as const,
              color: c.primary,
              onPress: () =>
                navigation.navigate('MainTabs', { screen: 'Bills' }),
            },
            {
              title: 'Khata Book',
              icon: 'book-outline' as const,
              color: c.accent,
              onPress: () =>
                navigation.navigate('MainTabs', { screen: 'KhataBook' }),
            },
            {
              title: 'Sales Report',
              icon: 'bar-chart-outline' as const,
              color: c.accent,
              onPress: () =>
                navigation.navigate('MainTabs', { screen: 'Reports' }),
            },
          ].map((item) => (
            <TouchableOpacity
              key={item.title}
              activeOpacity={0.8}
              onPress={item.onPress}
              style={[
                styles.quickTile,
                { backgroundColor: c.card, borderColor: c.border },
              ]}
            >
              <View
                style={[
                  styles.quickIconBox,
                  { backgroundColor: c.primaryLight },
                ]}
              >
                <Ionicons name={item.icon} size={22} color={item.color} />
              </View>
              <Text style={[styles.quickLabel, { color: c.text }]}>
                {item.title}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Recent Invoices */}
        <View style={styles.recentHeader}>
          <Text style={[styles.sectionTitle, { color: c.text, marginBottom: 0 }]}>
            Recent Invoices
          </Text>
          <TouchableOpacity
            onPress={() => navigation.navigate('MainTabs', { screen: 'Bills' })}
          >
            <Text style={{ color: c.primary, fontWeight: '700', fontSize: 13.5 }}>
              View All
            </Text>
          </TouchableOpacity>
        </View>

        {recentInvoices.length === 0 ? (
          <AppCard>
            <Text style={{ color: c.textSecondary, textAlign: 'center', paddingVertical: 14 }}>
              No invoices yet. Tap &quot;Create New GST Invoice&quot; above to create your first bill.
            </Text>
          </AppCard>
        ) : (
          recentInvoices.map((inv) => (
            <AppCard
              key={inv.id}
              onPress={() =>
                navigation.navigate('InvoiceDetail', { invoiceId: inv.id })
              }
            >
              <View style={styles.invRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.invNo, { color: c.primary }]}>
                    {inv.invoiceNumber}
                  </Text>
                  <Text style={[styles.invCust, { color: c.text }]}>
                    {inv.customerName}
                  </Text>
                  <Text style={{ color: c.textMuted, fontSize: 12 }}>
                    {formatDisplayDate(inv.invoiceDate)}
                    {inv.deliveryMode ? ` • ${inv.deliveryMode}` : ''}
                    {inv.vehicleNumber ? ` • ${inv.vehicleNumber}` : ''}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 5 }}>
                  <Text style={[styles.invAmt, { color: c.text }]}>
                    {formatINR(inv.finalAmount)}
                  </Text>
                  {inv.isCancelled ? (
                    <StatusBadge label="Cancelled" tone="danger" />
                  ) : (
                    <StatusBadge
                      label={
                        inv.supplyType === 'intra_state' ? 'CGST+SGST' : 'IGST'
                      }
                      tone="info"
                    />
                  )}
                </View>
              </View>
            </AppCard>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  bizSwitchRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  bizName: { fontSize: 17, fontWeight: '800', maxWidth: '88%' },
  gstinSub: { fontSize: 11.5, marginTop: 1 },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 99,
  },
  iconBtn: { padding: 4 },
  scroll: { padding: 14, paddingBottom: 28 },
  heroBtn: { marginBottom: 14 },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  metricCard: {
    width: '48.5%',
    borderRadius: 14,
    borderWidth: 1,
    padding: 13,
  },
  metricLabelLight: { color: '#CBD5E1', fontSize: 12, fontWeight: '600' },
  metricValLight: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
    marginTop: 4,
  },
  metricLabel: { fontSize: 12, fontWeight: '600' },
  metricVal: { fontSize: 17, fontWeight: '800', marginTop: 4 },
  counterCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 12,
  },
  counterCol: { alignItems: 'center', flex: 1 },
  counterNum: { fontSize: 20, fontWeight: '800' },
  counterLabel: { fontSize: 11.5, marginTop: 2 },
  divider: { width: 1, height: 32 },
  alertStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 14,
  },
  alertText: { fontSize: 12.5, fontWeight: '600', flex: 1 },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 10,
    marginTop: 4,
  },
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 18,
  },
  quickTile: {
    width: '31%',
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  quickIconBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  quickLabel: { fontSize: 12, fontWeight: '700', textAlign: 'center' },
  recentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  invRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  invNo: { fontSize: 14, fontWeight: '800' },
  invCust: { fontSize: 15, fontWeight: '600', marginVertical: 2 },
  invAmt: { fontSize: 15.5, fontWeight: '800' },
});
