import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { AppCard, EmptyState, StatusBadge } from '../../components/CommonUI';
import {
  getInvoiceWithItems,
  listInvoices,
} from '../../db/repositories/invoiceRepository';
import {
  generateInvoicePdfFile,
  printInvoicePdf,
  shareInvoicePdf,
} from '../../services/pdfService';
import { Invoice, InvoicePaymentStatus } from '../../types/models';
import {
  formatDisplayDate,
  startOfMonthISO,
  todayISO,
} from '../../utils/dateUtils';
import { formatINR } from '../../utils/numberToWords';
import { MainStackParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<MainStackParamList>;

export const BillHistoryScreen: React.FC = () => {
  const { theme } = useTheme();
  const { activeBusiness, businessSettings, dataRevision } = useApp();
  const navigation = useNavigation<Nav>();
  const c = theme.colors;

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | InvoicePaymentStatus>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'month'>('all');
  const [invoices, setInvoices] = useState<Invoice[]>([]);

  useEffect(() => {
    let active = true;
    if (!activeBusiness) return;
    let startDate = '';
    let endDate = '';
    if (dateFilter === 'today') {
      startDate = todayISO();
      endDate = todayISO();
    } else if (dateFilter === 'month') {
      startDate = startOfMonthISO();
      endDate = todayISO();
    }
    listInvoices(activeBusiness.id, {
      search,
      status,
      startDate,
      endDate,
    }).then((rows) => {
      if (active) setInvoices(rows);
    });
    return () => {
      active = false;
    };
  }, [activeBusiness, search, status, dateFilter, dataRevision]);

  const handleQuickPdf = async (
    invoiceId: string,
    mode: 'download' | 'share' | 'print'
  ) => {
    if (!activeBusiness || !businessSettings) return;
    try {
      const full = await getInvoiceWithItems(activeBusiness.id, invoiceId);
      if (!full) return;
      if (mode === 'print') {
        await printInvoicePdf(full, activeBusiness, businessSettings);
        return;
      }
      const uri = await generateInvoicePdfFile(
        full,
        activeBusiness,
        businessSettings
      );
      if (mode === 'share') {
        await shareInvoicePdf(uri, full.invoiceNumber);
      } else {
        Alert.alert('PDF Ready', `Saved as ${full.invoiceNumber}.pdf`, [
          { text: 'Share / Save', onPress: () => shareInvoicePdf(uri, full.invoiceNumber) },
          { text: 'OK' },
        ]);
      }
    } catch (err: any) {
      Alert.alert('PDF Error', err?.message || 'Could not process PDF.');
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
        <Text style={[styles.title, { color: c.text }]}>Bill History</Text>
        <TouchableOpacity
          onPress={() => navigation.navigate('CreateInvoice')}
          style={[styles.addBtn, { backgroundColor: c.accent }]}
        >
          <Ionicons name="add" size={20} color="#FFFFFF" />
          <Text style={styles.addBtnText}>New Bill</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.controls}>
        <View
          style={[
            styles.searchBox,
            { backgroundColor: c.surface, borderColor: c.border },
          ]}
        >
          <Ionicons name="search-outline" size={18} color={c.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search invoice # or customer name..."
            placeholderTextColor={c.textMuted}
            style={[styles.searchInput, { color: c.text }]}
          />
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.chipsRow}>
            {(
              [
                { key: 'all', label: 'All Dates' },
                { key: 'today', label: 'Today' },
                { key: 'month', label: 'This Month' },
              ] as const
            ).map((d) => (
              <TouchableOpacity
                key={d.key}
                onPress={() => setDateFilter(d.key)}
                style={[
                  styles.chip,
                  {
                    backgroundColor:
                      dateFilter === d.key ? c.primary : c.surface,
                    borderColor: c.border,
                  },
                ]}
              >
                <Text
                  style={{
                    color: dateFilter === d.key ? '#FFFFFF' : c.textSecondary,
                    fontWeight: '700',
                    fontSize: 12,
                  }}
                >
                  {d.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>
      </View>

      <FlatList
        data={invoices}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <EmptyState
            icon="receipt-outline"
            title="No Invoices Found"
            subtitle="Generated GST bills will appear here for instant download and sharing."
            actionTitle="Create Invoice"
            onAction={() => navigation.navigate('CreateInvoice')}
          />
        }
        renderItem={({ item }) => (
          <AppCard
            onPress={() =>
              navigation.navigate('InvoiceDetail', { invoiceId: item.id })
            }
          >
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.invNo, { color: c.primary }]}>
                  {item.invoiceNumber}
                </Text>
                <Text style={[styles.cust, { color: c.text }]}>
                  {item.customerName}
                </Text>
                <Text style={{ color: c.textMuted, fontSize: 12 }}>
                  {formatDisplayDate(item.invoiceDate)}
                  {item.deliveryMode ? ` • ${item.deliveryMode}` : ''}
                  {item.vehicleNumber ? ` • ${item.vehicleNumber}` : ''}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={[styles.amt, { color: c.text }]}>
                  {formatINR(item.finalAmount)}
                </Text>
                {item.isCancelled ? (
                  <StatusBadge label="Cancelled" tone="danger" />
                ) : (
                  <StatusBadge
                    label={
                      item.supplyType === 'intra_state' ? 'CGST+SGST' : 'IGST'
                    }
                    tone="info"
                  />
                )}
              </View>
            </View>

            <View style={[styles.cardActions, { borderTopColor: c.border }]}>
              <TouchableOpacity
                style={styles.miniAction}
                onPress={() =>
                  navigation.navigate('InvoicePreview', { invoiceId: item.id })
                }
              >
                <Ionicons name="eye-outline" size={16} color={c.primary} />
                <Text style={{ color: c.primary, fontWeight: '700', fontSize: 12 }}>
                  Preview
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.miniAction}
                onPress={() => handleQuickPdf(item.id, 'print')}
              >
                <Ionicons name="print-outline" size={16} color={c.primary} />
                <Text style={{ color: c.primary, fontWeight: '700', fontSize: 12 }}>
                  Print
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.miniAction}
                onPress={() => handleQuickPdf(item.id, 'download')}
              >
                <Ionicons name="download-outline" size={16} color={c.primary} />
                <Text style={{ color: c.primary, fontWeight: '700', fontSize: 12 }}>
                  PDF
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.miniAction}
                onPress={() => handleQuickPdf(item.id, 'share')}
              >
                <Ionicons name="share-social-outline" size={16} color={c.accent} />
                <Text style={{ color: c.accent, fontWeight: '700', fontSize: 12 }}>
                  Share
                </Text>
              </TouchableOpacity>
            </View>
          </AppCard>
        )}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  title: { fontSize: 20, fontWeight: '800' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  addBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13.5 },
  controls: { padding: 12, paddingBottom: 4, gap: 8 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 44,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14.5 },
  chipsRow: { flexDirection: 'row', gap: 6, paddingBottom: 4 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 99,
    borderWidth: 1,
  },
  list: { padding: 12, paddingBottom: 28 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  invNo: { fontSize: 14, fontWeight: '800' },
  cust: { fontSize: 15.5, fontWeight: '600', marginVertical: 2 },
  amt: { fontSize: 16, fontWeight: '800' },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  miniAction: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 2 },
});
