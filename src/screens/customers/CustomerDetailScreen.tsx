import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { AppButton, AppCard, StatusBadge } from '../../components/CommonUI';
import {
  deleteCustomer,
  getCustomerById,
  getCustomerHistory,
} from '../../db/repositories/customerRepository';
import { Customer, Invoice } from '../../types/models';
import { formatINR } from '../../utils/numberToWords';
import { formatDisplayDate } from '../../utils/dateUtils';
import { MainStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<MainStackParamList, 'CustomerDetail'>;

export const CustomerDetailScreen: React.FC<Props> = ({ navigation, route }) => {
  const { theme } = useTheme();
  const { activeBusiness, dataRevision, notifyDataChanged } = useApp();
  const c = theme.colors;
  const { customerId } = route.params;

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [history, setHistory] = useState<{
    invoices: Invoice[];
    totalBilled: number;
    totalPaid: number;
    pendingAmount: number;
  }>({ invoices: [], totalBilled: 0, totalPaid: 0, pendingAmount: 0 });

  useEffect(() => {
    let active = true;
    if (!activeBusiness) return;
    Promise.all([
      getCustomerById(activeBusiness.id, customerId),
      getCustomerHistory(activeBusiness.id, customerId),
    ]).then(([cust, hist]) => {
      if (!active) return;
      setCustomer(cust);
      setHistory(hist);
    });
    return () => {
      active = false;
    };
  }, [activeBusiness, customerId, dataRevision]);

  const handleDelete = () => {
    if (!activeBusiness) return;
    Alert.alert(
      'Delete Customer',
      'Remove this customer from active list? Past invoices will remain safe.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteCustomer(activeBusiness.id, customerId);
            notifyDataChanged();
            navigation.goBack();
          },
        },
      ]
    );
  };

  if (!customer) {
    return (
      <View style={[styles.center, { backgroundColor: c.background }]}>
        <Text style={{ color: c.textMuted }}>Loading customer...</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={styles.scroll}
    >
      <AppCard>
        <Text style={[styles.name, { color: c.text }]}>{customer.name}</Text>
        <Text style={{ color: c.textSecondary, marginTop: 4 }}>
          Phone: {customer.phone}
        </Text>
        {customer.gstin ? (
          <Text style={{ color: c.primary, fontWeight: '700', marginTop: 2 }}>
            GSTIN: {customer.gstin}
          </Text>
        ) : null}
        <Text style={{ color: c.textSecondary, marginTop: 2 }}>
          State: {customer.state} ({customer.stateCode})
        </Text>
        {customer.billingAddress ? (
          <Text style={{ color: c.textMuted, marginTop: 4 }}>
            {customer.billingAddress}
          </Text>
        ) : null}

        <View style={styles.btnRow}>
          <AppButton
            title="New Bill"
            icon="add-circle-outline"
            variant="accent"
            compact
            style={{ flex: 1 }}
            onPress={() =>
              navigation.navigate('CreateInvoice', {
                preselectedCustomerId: customer.id,
              })
            }
          />
          <AppButton
            title="Edit"
            icon="create-outline"
            variant="outline"
            compact
            style={{ flex: 1 }}
            onPress={() =>
              navigation.navigate('CustomerForm', { customerId: customer.id })
            }
          />
          <AppButton
            title="Delete"
            icon="trash-outline"
            variant="danger"
            compact
            onPress={handleDelete}
          />
        </View>
      </AppCard>

      <AppCard style={styles.statsRow}>
        <View style={styles.statBox}>
          <Text style={[styles.statLabel, { color: c.textMuted }]}>
            Total Billed
          </Text>
          <Text style={[styles.statVal, { color: c.text }]}>
            {formatINR(history.totalBilled)}
          </Text>
        </View>
        <View style={styles.statBox}>
          <Text style={[styles.statLabel, { color: c.textMuted }]}>Paid</Text>
          <Text style={[styles.statVal, { color: c.success }]}>
            {formatINR(history.totalPaid)}
          </Text>
        </View>
        <View style={styles.statBox}>
          <Text style={[styles.statLabel, { color: c.textMuted }]}>
            Pending
          </Text>
          <Text
            style={[
              styles.statVal,
              { color: history.pendingAmount > 0 ? c.danger : c.success },
            ]}
          >
            {formatINR(history.pendingAmount)}
          </Text>
        </View>
      </AppCard>

      <Text style={[styles.secTitle, { color: c.text }]}>
        Purchase History ({history.invoices.length})
      </Text>
      {history.invoices.length === 0 ? (
        <AppCard>
          <Text style={{ color: c.textMuted, textAlign: 'center' }}>
            No invoices for this customer yet.
          </Text>
        </AppCard>
      ) : (
        history.invoices.map((inv) => (
          <AppCard
            key={inv.id}
            onPress={() =>
              navigation.navigate('InvoiceDetail', { invoiceId: inv.id })
            }
          >
            <View style={styles.invRow}>
              <View>
                <Text style={{ color: c.primary, fontWeight: '800' }}>
                  {inv.invoiceNumber}
                </Text>
                <Text style={{ color: c.textMuted, fontSize: 12 }}>
                  {formatDisplayDate(inv.invoiceDate)}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={{ color: c.text, fontWeight: '700' }}>
                  {formatINR(inv.finalAmount)}
                </Text>
                <StatusBadge
                  label={
                    inv.balanceDue > 0 && !inv.isCancelled
                      ? `Due ${formatINR(inv.balanceDue)}`
                      : inv.paymentStatus
                  }
                  tone={
                    inv.paymentStatus === 'paid'
                      ? 'success'
                      : inv.paymentStatus === 'cancelled'
                        ? 'neutral'
                        : 'danger'
                  }
                />
              </View>
            </View>
          </AppCard>
        ))
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: 14, paddingBottom: 30 },
  name: { fontSize: 20, fontWeight: '800' },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  statsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  statBox: { flex: 1, alignItems: 'center' },
  statLabel: { fontSize: 11.5, fontWeight: '600' },
  statVal: { fontSize: 15, fontWeight: '800', marginTop: 3 },
  secTitle: { fontSize: 16, fontWeight: '800', marginVertical: 10 },
  invRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
