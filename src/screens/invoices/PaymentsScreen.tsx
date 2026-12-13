import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { AppButton, AppCard, EmptyState, StatusBadge } from '../../components/CommonUI';
import {
  listAllPayments,
  recordPayment,
} from '../../db/repositories/invoiceRepository';
import { getOutstandingReport } from '../../db/repositories/reportRepository';
import { Invoice, Payment } from '../../types/models';
import { formatDisplayDate, todayISO } from '../../utils/dateUtils';
import { formatINR } from '../../utils/numberToWords';
import { MainStackParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<MainStackParamList>;

export const PaymentsScreen: React.FC = () => {
  const { theme } = useTheme();
  const { user, activeBusiness, dataRevision, notifyDataChanged } = useApp();
  const navigation = useNavigation<Nav>();
  const c = theme.colors;

  const [tab, setTab] = useState<'pending' | 'history'>('pending');
  const [outstanding, setOutstanding] = useState<Invoice[]>([]);
  const [history, setHistory] = useState<
    (Payment & { invoiceNumber: string; customerName: string })[]
  >([]);

  useEffect(() => {
    let active = true;
    if (!activeBusiness) return;
    Promise.all([
      getOutstandingReport(activeBusiness.id),
      listAllPayments(activeBusiness.id),
    ]).then(([out, hist]) => {
      if (!active) return;
      setOutstanding(out);
      setHistory(hist);
    });
    return () => {
      active = false;
    };
  }, [activeBusiness, dataRevision]);

  const markFullPaid = async (inv: Invoice) => {
    if (!activeBusiness) return;
    Alert.alert(
      'Mark Invoice Paid',
      `Confirm receiving ${formatINR(inv.balanceDue)} for ${inv.invoiceNumber}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark Paid (Cash/UPI)',
          onPress: async () => {
            await recordPayment(activeBusiness.id, inv.id, user?.id ?? null, {
              amount: inv.balanceDue,
              paymentMode: 'UPI',
              paymentDate: todayISO(),
            });
            notifyDataChanged();
          },
        },
      ]
    );
  };

  const sendReminder = async (inv: Invoice) => {
    const msg = `Reminder from ${activeBusiness?.businessName}: Invoice ${inv.invoiceNumber} has balance due of ${formatINR(inv.balanceDue)}. Please settle at your convenience.`;
    const phone = (inv.customerPhone || '').replace(/\D/g, '');
    const waUrl =
      phone.length === 10
        ? `whatsapp://send?phone=91${phone}&text=${encodeURIComponent(msg)}`
        : `whatsapp://send?text=${encodeURIComponent(msg)}`;
    if (await Linking.canOpenURL(waUrl)) {
      await Linking.openURL(waUrl);
    } else {
      Alert.alert('Payment Reminder', msg);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <View
        style={[
          styles.tabRow,
          { backgroundColor: c.surface, borderBottomColor: c.border },
        ]}
      >
        <TouchableOpacity
          onPress={() => setTab('pending')}
          style={[
            styles.tabBtn,
            tab === 'pending' && { borderBottomColor: c.primary, borderBottomWidth: 3 },
          ]}
        >
          <Text
            style={{
              color: tab === 'pending' ? c.primary : c.textSecondary,
              fontWeight: '800',
            }}
          >
            Pending Dues ({outstanding.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setTab('history')}
          style={[
            styles.tabBtn,
            tab === 'history' && { borderBottomColor: c.primary, borderBottomWidth: 3 },
          ]}
        >
          <Text
            style={{
              color: tab === 'history' ? c.primary : c.textSecondary,
              fontWeight: '800',
            }}
          >
            Payment History ({history.length})
          </Text>
        </TouchableOpacity>
      </View>

      {tab === 'pending' ? (
        <FlatList
          data={outstanding}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <EmptyState
              icon="checkmark-done-circle-outline"
              title="All Payments Settled"
              subtitle="You have no pending customer dues right now."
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
                  <Text style={{ color: c.primary, fontWeight: '800' }}>
                    {item.invoiceNumber}
                  </Text>
                  <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>
                    {item.customerName}
                  </Text>
                  <Text style={{ color: c.textMuted, fontSize: 12 }}>
                    Date: {formatDisplayDate(item.invoiceDate)}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={{ color: c.danger, fontWeight: '800', fontSize: 15.5 }}>
                    Due {formatINR(item.balanceDue)}
                  </Text>
                  <StatusBadge label={item.paymentStatus} tone="warning" />
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                <AppButton
                  title="Mark Paid"
                  variant="accent"
                  compact
                  style={{ flex: 1 }}
                  onPress={() => markFullPaid(item)}
                />
                <AppButton
                  title="Remind"
                  icon="logo-whatsapp"
                  variant="outline"
                  compact
                  style={{ flex: 1 }}
                  onPress={() => sendReminder(item)}
                />
              </View>
            </AppCard>
          )}
        />
      ) : (
        <FlatList
          data={history}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <EmptyState
              icon="wallet-outline"
              title="No Payments Recorded"
              subtitle="Payments collected against invoices will show up here."
            />
          }
          renderItem={({ item }) => (
            <AppCard
              onPress={() =>
                navigation.navigate('InvoiceDetail', { invoiceId: item.invoiceId })
              }
            >
              <View style={styles.rowBetween}>
                <View>
                  <Text style={{ color: c.primary, fontWeight: '800' }}>
                    {item.invoiceNumber} &bull; {item.paymentMode}
                  </Text>
                  <Text style={{ color: c.text, fontWeight: '600' }}>
                    {item.customerName}
                  </Text>
                  <Text style={{ color: c.textMuted, fontSize: 12 }}>
                    {formatDisplayDate(item.paymentDate)}
                    {item.referenceNumber ? ` • Ref: ${item.referenceNumber}` : ''}
                  </Text>
                </View>
                <Text style={{ color: c.success, fontWeight: '800', fontSize: 16 }}>
                  {formatINR(item.amount)}
                </Text>
              </View>
            </AppCard>
          )}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  tabRow: { flexDirection: 'row', borderBottomWidth: 1 },
  tabBtn: { flex: 1, alignItems: 'center', paddingVertical: 13 },
  list: { padding: 12, paddingBottom: 28 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
