import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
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
import { listCustomers } from '../../db/repositories/customerRepository';
import { Customer } from '../../types/models';
import { formatINR } from '../../utils/numberToWords';
import { MainStackParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<MainStackParamList>;

export const CustomersScreen: React.FC = () => {
  const { theme } = useTheme();
  const { activeBusiness, dataRevision } = useApp();
  const navigation = useNavigation<Nav>();
  const c = theme.colors;

  const [search, setSearch] = useState('');
  const [customers, setCustomers] = useState<
    (Customer & { pendingAmount: number; totalBilled: number })[]
  >([]);

  useEffect(() => {
    let active = true;
    if (!activeBusiness) return;
    listCustomers(activeBusiness.id, search).then((rows) => {
      if (active) setCustomers(rows);
    });
    return () => {
      active = false;
    };
  }, [activeBusiness, search, dataRevision]);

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
        <Text style={[styles.title, { color: c.text }]}>Customers</Text>
        <TouchableOpacity
          onPress={() => navigation.navigate('CustomerForm')}
          style={[styles.addBtn, { backgroundColor: c.accent }]}
        >
          <Ionicons name="add" size={20} color="#FFFFFF" />
          <Text style={styles.addBtnText}>Add</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.searchWrap}>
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
            placeholder="Search by customer name, phone, or GSTIN..."
            placeholderTextColor={c.textMuted}
            style={[styles.searchInput, { color: c.text }]}
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={18} color={c.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <FlatList
        data={customers}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <EmptyState
            icon="people-outline"
            title="No Customers Found"
            subtitle="Add your regular buyers and B2B clients to create GST invoices faster."
            actionTitle="Add Customer"
            onAction={() => navigation.navigate('CustomerForm')}
          />
        }
        renderItem={({ item }) => (
          <AppCard
            onPress={() =>
              navigation.navigate('CustomerDetail', { customerId: item.id })
            }
          >
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, { color: c.text }]}>
                  {item.name}
                </Text>
                <Text style={{ color: c.textSecondary, fontSize: 13 }}>
                  Ph: {item.phone} &bull; {item.state} ({item.stateCode})
                </Text>
                {item.gstin ? (
                  <Text style={{ color: c.primary, fontSize: 12, fontWeight: '600', marginTop: 2 }}>
                    GSTIN: {item.gstin}
                  </Text>
                ) : null}
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={{ color: c.textMuted, fontSize: 11 }}>
                  Billed: {formatINR(item.totalBilled)}
                </Text>
                {item.pendingAmount > 0 ? (
                  <StatusBadge
                    label={`Due ${formatINR(item.pendingAmount)}`}
                    tone="danger"
                  />
                ) : (
                  <StatusBadge label="Settled" tone="success" />
                )}
              </View>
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
  searchWrap: { padding: 12, paddingBottom: 4 },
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
  list: { padding: 12, paddingBottom: 28 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  name: { fontSize: 16, fontWeight: '700', marginBottom: 2 },
});
