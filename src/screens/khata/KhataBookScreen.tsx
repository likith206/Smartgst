import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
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
import {
  AppButton,
  AppCard,
  AppInput,
  EmptyState,
} from '../../components/CommonUI';
import {
  createKhataEntry,
  createKhataPurchaseBatch,
  listKhataParties,
} from '../../db/repositories/khataRepository';
import { listCustomers } from '../../db/repositories/customerRepository';
import { listProducts } from '../../db/repositories/productRepository';
import { Customer, KhataPartySummary, Product } from '../../types/models';
import { PAYMENT_MODES } from '../../constants/indianStates';
import { formatDisplayDate, todayISO } from '../../utils/dateUtils';
import { round2 } from '../../utils/gstCalculator';
import { formatINR } from '../../utils/numberToWords';
import { MainStackParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<MainStackParamList>;

interface DraftKhataProduct {
  productId: string | null;
  productName: string;
  quantity: string;
  unit: string;
  rate: string;
  amount: string;
}

interface CustomerDirectoryItem {
  partyKey: string;
  customerId: string | null;
  partyName: string;
  partyPhone: string;
  partyAddress: string;
  totalGave: number;
  totalGot: number;
  netBalance: number;
  lastEntryDate: string;
  entryCount: number;
}

export const KhataBookScreen: React.FC = () => {
  const { theme } = useTheme();
  const { activeBusiness, dataRevision, notifyDataChanged } = useApp();
  const navigation = useNavigation<Nav>();
  const c = theme.colors;

  const [search, setSearch] = useState('');
  const [summary, setSummary] = useState<{
    totalYouWillGet: number;
    totalYouWillGive: number;
    parties: KhataPartySummary[];
  }>({ totalYouWillGet: 0, totalYouWillGive: 0, parties: [] });

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  // 2-step Modal: step 'select_customer' -> step 'enter_details'
  const [modalMode, setModalMode] = useState<'purchase' | 'payment' | null>(
    null
  );
  const [modalStep, setModalStep] = useState<
    'select_customer' | 'new_customer' | 'enter_details'
  >('select_customer');
  const [custPickerQuery, setCustPickerQuery] = useState('');

  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    null
  );
  const [partyName, setPartyName] = useState('');
  const [partyPhone, setPartyPhone] = useState('');
  const [partyAddress, setPartyAddress] = useState('');
  const [entryDate, setEntryDate] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Purchase batch items
  const [draftItems, setDraftItems] = useState<DraftKhataProduct[]>([
    {
      productId: null,
      productName: '',
      quantity: '1',
      unit: 'PCS',
      rate: '',
      amount: '',
    },
  ]);
  const [catalogModalIdx, setCatalogModalIdx] = useState<number | null>(null);
  const [catalogQuery, setCatalogQuery] = useState('');

  // Payment entry fields
  const [payAmount, setPayAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');

  useEffect(() => {
    let active = true;
    if (!activeBusiness) return;
    Promise.all([
      listKhataParties(activeBusiness.id, ''),
      listCustomers(activeBusiness.id),
      listProducts(activeBusiness.id),
    ]).then(([res, custs, prods]) => {
      if (!active) return;
      setSummary(res);
      setCustomers(custs);
      setProducts(prods);
    });
    return () => {
      active = false;
    };
  }, [activeBusiness, dataRevision]);

  // Combine Khata parties + saved Customers so the Khata book is always organized by customer
  const allCustomerRows = useMemo<CustomerDirectoryItem[]>(() => {
    const map = new Map<string, CustomerDirectoryItem>();

    for (const p of summary.parties) {
      map.set(p.partyKey, { ...p });
    }

    for (const cu of customers) {
      const custKey = `cust:${cu.id}`;
      if (!map.has(custKey)) {
        map.set(custKey, {
          partyKey: custKey,
          customerId: cu.id,
          partyName: cu.name,
          partyPhone: cu.phone,
          partyAddress: cu.billingAddress || `${cu.state} (${cu.stateCode})`,
          totalGave: 0,
          totalGot: 0,
          netBalance: 0,
          lastEntryDate: '',
          entryCount: 0,
        });
      }
    }

    const q = search.trim().toLowerCase();
    return Array.from(map.values())
      .filter(
        (item) =>
          !q ||
          item.partyName.toLowerCase().includes(q) ||
          item.partyPhone.toLowerCase().includes(q) ||
          item.partyAddress.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        if (a.entryCount > 0 && b.entryCount === 0) return -1;
        if (a.entryCount === 0 && b.entryCount > 0) return 1;
        if (a.lastEntryDate && b.lastEntryDate) {
          return b.lastEntryDate.localeCompare(a.lastEntryDate);
        }
        return a.partyName.localeCompare(b.partyName);
      });
  }, [summary.parties, customers, search]);

  const pickerFilteredCustomers = useMemo(() => {
    const map = new Map<string, CustomerDirectoryItem>();
    for (const row of allCustomerRows) {
      map.set(row.partyKey, row);
    }
    const q = custPickerQuery.trim().toLowerCase();
    return Array.from(map.values()).filter(
      (item) =>
        !q ||
        item.partyName.toLowerCase().includes(q) ||
        item.partyPhone.toLowerCase().includes(q)
    );
  }, [allCustomerRows, custPickerQuery]);

  const openFlow = (mode: 'purchase' | 'payment') => {
    setSelectedCustomerId(null);
    setPartyName('');
    setPartyPhone('');
    setPartyAddress('');
    setCustPickerQuery('');
    setEntryDate(todayISO());
    setNotes('');
    setPayAmount('');
    setPaymentMode('Cash');
    setDraftItems([
      {
        productId: null,
        productName: '',
        quantity: '1',
        unit: 'PCS',
        rate: '',
        amount: '',
      },
    ]);
    setModalMode(mode);
    setModalStep('select_customer');
  };

  const handleSelectBuyer = (item: CustomerDirectoryItem) => {
    setSelectedCustomerId(item.customerId);
    setPartyName(item.partyName);
    setPartyPhone(item.partyPhone);
    setPartyAddress(item.partyAddress);
    setModalStep('enter_details');
  };

  const handleConfirmNewCustomer = () => {
    if (!partyName.trim()) {
      Alert.alert('Validation', 'Please enter customer name.');
      return;
    }
    setSelectedCustomerId(null);
    setModalStep('enter_details');
  };

  const updateDraftItem = (
    idx: number,
    patch: Partial<DraftKhataProduct>,
    recomputeAmount = false
  ) => {
    setDraftItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const next = { ...item, ...patch };
        if (recomputeAmount) {
          const q = Number(next.quantity) || 0;
          const r = Number(next.rate) || 0;
          if (q > 0 && r > 0) {
            next.amount = String(round2(q * r));
          }
        }
        return next;
      })
    );
  };

  const pickCatalogProduct = (prod: Product) => {
    if (catalogModalIdx === null) return;
    const qty = Number(draftItems[catalogModalIdx]?.quantity) || 1;
    const rate = prod.sellingPrice;
    updateDraftItem(catalogModalIdx, {
      productId: prod.id,
      productName: prod.name,
      unit: prod.unit,
      rate: String(rate),
      amount: String(round2(qty * rate)),
    });
    setCatalogModalIdx(null);
    setCatalogQuery('');
  };

  const draftBatchTotal = useMemo(() => {
    return draftItems.reduce((sum, it) => sum + (Number(it.amount) || 0), 0);
  }, [draftItems]);

  const handleSavePurchase = async () => {
    if (!activeBusiness) return;
    if (!partyName.trim()) {
      Alert.alert('Validation', 'Select who purchased first.');
      return;
    }
    const validItems = draftItems
      .filter((it) => it.productName.trim() && (Number(it.amount) || 0) > 0)
      .map((it) => ({
        productId: it.productId,
        productName: it.productName.trim(),
        quantity: Number(it.quantity) || 1,
        unit: it.unit || 'PCS',
        rate: Number(it.rate) || Number(it.amount) || 0,
        amount: Number(it.amount) || 0,
      }));

    if (validItems.length === 0) {
      Alert.alert(
        'Add Product',
        'Enter at least one product name and amount greater than 0.'
      );
      return;
    }

    setSaving(true);
    try {
      await createKhataPurchaseBatch(
        activeBusiness.id,
        {
          customerId: selectedCustomerId,
          partyName,
          partyPhone,
          partyAddress,
          entryDate,
          notes,
        },
        validItems
      );
      setModalMode(null);
      notifyDataChanged();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save Khata purchase.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePayment = async () => {
    if (!activeBusiness) return;
    if (!partyName.trim()) {
      Alert.alert('Validation', 'Select a customer first.');
      return;
    }
    const amt = Number(payAmount);
    if (!amt || amt <= 0) {
      Alert.alert('Validation', 'Enter a valid payment amount.');
      return;
    }

    setSaving(true);
    try {
      await createKhataEntry(activeBusiness.id, {
        customerId: selectedCustomerId,
        partyName,
        partyPhone,
        partyAddress,
        entryType: 'got',
        amount: amt,
        entryDate,
        paymentMode,
        notes: notes || `Payment received (${paymentMode})`,
      });
      setModalMode(null);
      notifyDataChanged();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save payment.');
    } finally {
      setSaving(false);
    }
  };

  const filteredProducts = products.filter((p) => {
    const q = catalogQuery.trim().toLowerCase();
    return !q || p.name.toLowerCase().includes(q) || p.hsnCode.includes(q);
  });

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
        <View>
          <Text style={[styles.title, { color: c.text }]}>Khata Book</Text>
          <Text style={{ color: c.textMuted, fontSize: 11.5 }}>
            Customer-wise Khata & Daily Purchases
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => openFlow('purchase')}
          style={[styles.addBtn, { backgroundColor: c.primary }]}
        >
          <Ionicons name="cart-outline" size={18} color="#FFFFFF" />
          <Text style={styles.addBtnText}>Today&apos;s Purchase</Text>
        </TouchableOpacity>
      </View>

      {/* Summary Banner */}
      <View style={styles.summaryRow}>
        <View
          style={[
            styles.sumCard,
            { backgroundColor: c.dangerBg, borderColor: c.danger },
          ]}
        >
          <Text style={{ color: c.danger, fontSize: 11, fontWeight: '700' }}>
            TOTAL TO COLLECT (UDHAR)
          </Text>
          <Text
            style={{
              color: c.danger,
              fontSize: 18,
              fontWeight: '800',
              marginTop: 3,
            }}
          >
            {formatINR(summary.totalYouWillGet)}
          </Text>
        </View>
        <View
          style={[
            styles.sumCard,
            { backgroundColor: c.successBg, borderColor: c.success },
          ]}
        >
          <Text style={{ color: c.success, fontSize: 11, fontWeight: '700' }}>
            ADVANCE / PAYABLE
          </Text>
          <Text
            style={{
              color: c.success,
              fontSize: 18,
              fontWeight: '800',
              marginTop: 3,
            }}
          >
            {formatINR(summary.totalYouWillGive)}
          </Text>
        </View>
      </View>

      {/* Search Customers */}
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
            placeholder="Search customer by name, phone, or address..."
            placeholderTextColor={c.textMuted}
            style={[styles.searchInput, { color: c.text }]}
          />
        </View>
      </View>

      {/* Customer-wise Khata List */}
      <FlatList
        data={allCustomerRows}
        keyExtractor={(item) => item.partyKey}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <EmptyState
            icon="book-outline"
            title="No Customers in Khata Yet"
            subtitle="Tap Today's Purchase below to select or add a customer and record what they bought today."
            actionTitle="Add Today's Purchase"
            onAction={() => openFlow('purchase')}
          />
        }
        renderItem={({ item }) => {
          const isReceivable = item.netBalance > 0;
          const isPayable = item.netBalance < 0;
          return (
            <AppCard
              onPress={() =>
                navigation.navigate('KhataParty', {
                  partyKey: item.partyKey,
                  partyName: item.partyName,
                  partyPhone: item.partyPhone,
                  partyAddress: item.partyAddress,
                  customerId: item.customerId,
                })
              }
            >
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.partyName, { color: c.text }]}>
                    {item.partyName}
                  </Text>
                  <Text style={{ color: c.textSecondary, fontSize: 12 }}>
                    {item.partyPhone ? `Ph: ${item.partyPhone}` : 'No phone'}
                    {item.partyAddress ? ` • ${item.partyAddress}` : ''}
                  </Text>
                  <Text
                    style={{
                      color: c.textMuted,
                      fontSize: 11.5,
                      marginTop: 2,
                    }}
                  >
                    {item.entryCount > 0
                      ? `Purchased: ${formatINR(item.totalGave)} • Paid: ${formatINR(item.totalGot)} • ${formatDisplayDate(item.lastEntryDate)}`
                      : 'Tap to open customer Khata & add purchases'}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text
                    style={{
                      fontSize: 16.5,
                      fontWeight: '800',
                      color: isReceivable
                        ? c.danger
                        : isPayable
                          ? c.success
                          : c.textMuted,
                    }}
                  >
                    {formatINR(Math.abs(item.netBalance))}
                  </Text>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: isReceivable
                        ? c.danger
                        : isPayable
                          ? c.success
                          : c.textMuted,
                    }}
                  >
                    {isReceivable
                      ? 'Balance Due'
                      : isPayable
                        ? 'Advance'
                        : 'Settled'}
                  </Text>
                </View>
              </View>
            </AppCard>
          );
        }}
      />

      {/* Bottom Action Bar */}
      <View
        style={[
          styles.bottomBar,
          { backgroundColor: c.surface, borderTopColor: c.border },
        ]}
      >
        <AppButton
          title="Today's Purchase"
          icon="cart-outline"
          variant="primary"
          compact
          style={{ flex: 1.2 }}
          onPress={() => openFlow('purchase')}
        />
        <AppButton
          title="Payment Got"
          icon="cash-outline"
          variant="accent"
          compact
          style={{ flex: 1 }}
          onPress={() => openFlow('payment')}
        />
      </View>

      {/* 2-Step Modal: 1) Select Customer -> 2) Enter Purchase/Payment Details */}
      <Modal visible={modalMode !== null} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: c.text }]}>
                  {modalStep === 'select_customer'
                    ? 'Step 1: Select Customer'
                    : modalStep === 'new_customer'
                      ? 'Add New Customer'
                      : modalMode === 'purchase'
                        ? "Step 2: Today's Purchase"
                        : 'Step 2: Payment Received'}
                </Text>
                <Text style={{ color: c.textMuted, fontSize: 11.5 }}>
                  {modalStep === 'select_customer'
                    ? modalMode === 'purchase'
                      ? 'Choose who purchased today'
                      : 'Choose who paid today'
                    : modalStep === 'enter_details'
                      ? `Customer: ${partyName}`
                      : 'Enter new customer details'}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setModalMode(null)}>
                <Ionicons name="close" size={24} color={c.text} />
              </TouchableOpacity>
            </View>

            {/* STEP 1: Select Who Purchased */}
            {modalStep === 'select_customer' ? (
              <View style={{ flex: 1, marginTop: 10 }}>
                <TextInput
                  value={custPickerQuery}
                  onChangeText={setCustPickerQuery}
                  placeholder="Search customer name or phone..."
                  placeholderTextColor={c.textMuted}
                  style={[
                    styles.modalSearch,
                    {
                      backgroundColor: c.inputBg,
                      color: c.text,
                      borderColor: c.border,
                    },
                  ]}
                />

                <TouchableOpacity
                  onPress={() => {
                    setPartyName(custPickerQuery.trim());
                    setPartyPhone('');
                    setPartyAddress('');
                    setModalStep('new_customer');
                  }}
                  style={[
                    styles.newCustBanner,
                    {
                      backgroundColor: c.accentLight,
                      borderColor: c.accent,
                    },
                  ]}
                >
                  <Ionicons
                    name="person-add-outline"
                    size={18}
                    color={c.accent}
                  />
                  <Text
                    style={{
                      color: c.accent,
                      fontWeight: '800',
                      fontSize: 13.5,
                      flex: 1,
                    }}
                  >
                    + New Customer (Not in list)
                  </Text>
                  <Ionicons name="chevron-forward" size={18} color={c.accent} />
                </TouchableOpacity>

                <FlatList
                  data={pickerFilteredCustomers}
                  keyExtractor={(it) => it.partyKey}
                  keyboardShouldPersistTaps="handled"
                  ListEmptyComponent={
                    <Text
                      style={{
                        color: c.textMuted,
                        textAlign: 'center',
                        paddingVertical: 24,
                      }}
                    >
                      No matching customers. Tap &quot;+ New Customer&quot; above.
                    </Text>
                  }
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      onPress={() => handleSelectBuyer(item)}
                      style={[
                        styles.pickCustRow,
                        { borderBottomColor: c.border },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            color: c.text,
                            fontWeight: '700',
                            fontSize: 15,
                          }}
                        >
                          {item.partyName}
                        </Text>
                        <Text style={{ color: c.textMuted, fontSize: 12 }}>
                          {item.partyPhone || 'No phone'}
                          {item.partyAddress ? ` • ${item.partyAddress}` : ''}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        {item.netBalance !== 0 ? (
                          <Text
                            style={{
                              fontSize: 12.5,
                              fontWeight: '800',
                              color:
                                item.netBalance > 0 ? c.danger : c.success,
                            }}
                          >
                            {item.netBalance > 0 ? 'Due ' : 'Adv '}
                            {formatINR(Math.abs(item.netBalance))}
                          </Text>
                        ) : null}
                        <Ionicons
                          name="chevron-forward"
                          size={18}
                          color={c.textMuted}
                        />
                      </View>
                    </TouchableOpacity>
                  )}
                />
              </View>
            ) : null}

            {/* STEP 1B: New Customer Form */}
            {modalStep === 'new_customer' ? (
              <ScrollView
                style={{ marginTop: 10 }}
                keyboardShouldPersistTaps="handled"
              >
                <AppInput
                  label="Customer Name"
                  required
                  value={partyName}
                  onChangeText={setPartyName}
                  placeholder="e.g. Suresh Verma"
                />
                <AppInput
                  label="Phone Number"
                  value={partyPhone}
                  onChangeText={setPartyPhone}
                  keyboardType="phone-pad"
                  placeholder="10-digit mobile"
                />
                <AppInput
                  label="Address / Village / Shop"
                  value={partyAddress}
                  onChangeText={setPartyAddress}
                  placeholder="Optional address"
                />
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
                  <AppButton
                    title="Back"
                    variant="outline"
                    style={{ flex: 1 }}
                    onPress={() => setModalStep('select_customer')}
                  />
                  <AppButton
                    title="Next: Enter Details"
                    variant="primary"
                    style={{ flex: 1.5 }}
                    onPress={handleConfirmNewCustomer}
                  />
                </View>
              </ScrollView>
            ) : null}

            {/* STEP 2: Enter Purchase or Payment Details */}
            {modalStep === 'enter_details' ? (
              <ScrollView
                style={{ marginTop: 10 }}
                keyboardShouldPersistTaps="handled"
              >
                {/* Selected Customer Header Card */}
                <View
                  style={[
                    styles.selectedBuyerBox,
                    {
                      backgroundColor: c.primaryLight,
                      borderColor: c.primary,
                    },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        color: c.primary,
                        fontWeight: '800',
                        fontSize: 15,
                      }}
                    >
                      {partyName}
                    </Text>
                    <Text style={{ color: c.textSecondary, fontSize: 12 }}>
                      {partyPhone ? `Ph: ${partyPhone}` : ''}
                      {partyAddress ? ` • ${partyAddress}` : ''}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setModalStep('select_customer')}
                  >
                    <Text
                      style={{
                        color: c.primary,
                        fontWeight: '800',
                        fontSize: 12.5,
                      }}
                    >
                      Change
                    </Text>
                  </TouchableOpacity>
                </View>

                <AppInput
                  label="Date"
                  value={entryDate}
                  onChangeText={setEntryDate}
                  placeholder="YYYY-MM-DD"
                />

                {modalMode === 'purchase' ? (
                  <>
                    <View style={[styles.rowBetween, { marginBottom: 8 }]}>
                      <Text
                        style={{
                          color: c.primary,
                          fontWeight: '800',
                          fontSize: 14.5,
                        }}
                      >
                        Products Purchased
                      </Text>
                      <TouchableOpacity
                        onPress={() =>
                          setDraftItems((prev) => [
                            ...prev,
                            {
                              productId: null,
                              productName: '',
                              quantity: '1',
                              unit: 'PCS',
                              rate: '',
                              amount: '',
                            },
                          ])
                        }
                        style={[
                          styles.miniAddBtn,
                          { backgroundColor: c.accentLight },
                        ]}
                      >
                        <Ionicons name="add" size={16} color={c.accent} />
                        <Text
                          style={{
                            color: c.accent,
                            fontWeight: '700',
                            fontSize: 12,
                          }}
                        >
                          Add Another Item
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {draftItems.map((it, idx) => (
                      <View
                        key={idx}
                        style={[
                          styles.draftItemCard,
                          {
                            borderColor: c.border,
                            backgroundColor: c.surfaceAlt,
                          },
                        ]}
                      >
                        <View style={[styles.rowBetween, { marginBottom: 6 }]}>
                          <Text
                            style={{
                              color: c.textSecondary,
                              fontWeight: '700',
                              fontSize: 12,
                            }}
                          >
                            Item #{idx + 1}
                          </Text>
                          <View
                            style={{
                              flexDirection: 'row',
                              gap: 10,
                              alignItems: 'center',
                            }}
                          >
                            {products.length > 0 ? (
                              <TouchableOpacity
                                onPress={() => setCatalogModalIdx(idx)}
                                style={[
                                  styles.pickProdBtn,
                                  { backgroundColor: c.primaryLight },
                                ]}
                              >
                                <Text
                                  style={{
                                    color: c.primary,
                                    fontWeight: '700',
                                    fontSize: 11.5,
                                  }}
                                >
                                  Pick from Stock
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                            {draftItems.length > 1 ? (
                              <TouchableOpacity
                                onPress={() =>
                                  setDraftItems((prev) =>
                                    prev.filter((_, i) => i !== idx)
                                  )
                                }
                              >
                                <Ionicons
                                  name="trash-outline"
                                  size={18}
                                  color={c.danger}
                                />
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        </View>

                        <AppInput
                          label="Product Name"
                          required
                          value={it.productName}
                          onChangeText={(t) =>
                            updateDraftItem(idx, {
                              productName: t,
                              productId: null,
                            })
                          }
                          placeholder="e.g. Cement Bag / Sugar 5kg"
                        />

                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <AppInput
                            label="Qty"
                            value={it.quantity}
                            onChangeText={(t) =>
                              updateDraftItem(idx, { quantity: t }, true)
                            }
                            keyboardType="decimal-pad"
                            containerStyle={{ flex: 0.8 }}
                          />
                          <AppInput
                            label="Unit"
                            value={it.unit}
                            onChangeText={(t) =>
                              updateDraftItem(idx, { unit: t.toUpperCase() })
                            }
                            containerStyle={{ flex: 0.8 }}
                          />
                          <AppInput
                            label="Rate (Rs.)"
                            value={it.rate}
                            onChangeText={(t) =>
                              updateDraftItem(idx, { rate: t }, true)
                            }
                            keyboardType="decimal-pad"
                            containerStyle={{ flex: 1 }}
                          />
                          <AppInput
                            label="Amount (Rs.)"
                            required
                            value={it.amount}
                            onChangeText={(t) =>
                              updateDraftItem(idx, { amount: t }, false)
                            }
                            keyboardType="decimal-pad"
                            containerStyle={{ flex: 1.1 }}
                          />
                        </View>
                      </View>
                    ))}

                    <View
                      style={[
                        styles.totalStrip,
                        { backgroundColor: c.primaryLight },
                      ]}
                    >
                      <Text style={{ color: c.primary, fontWeight: '700' }}>
                        Today&apos;s Purchase Total
                      </Text>
                      <Text
                        style={{
                          color: c.primary,
                          fontWeight: '800',
                          fontSize: 17,
                        }}
                      >
                        {formatINR(draftBatchTotal)}
                      </Text>
                    </View>

                    <AppInput
                      label="Notes (Optional)"
                      value={notes}
                      onChangeText={setNotes}
                      placeholder="e.g. Taken by son / evening delivery"
                    />

                    <AppButton
                      title="Save Purchase to Customer Khata"
                      variant="primary"
                      loading={saving}
                      onPress={handleSavePurchase}
                    />
                  </>
                ) : (
                  <>
                    <AppInput
                      label="Amount Received (Rs.)"
                      required
                      value={payAmount}
                      onChangeText={setPayAmount}
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                    />
                    <Text
                      style={{
                        color: c.textSecondary,
                        fontWeight: '600',
                        marginBottom: 6,
                      }}
                    >
                      Received Via
                    </Text>
                    <View style={styles.chipsWrap}>
                      {PAYMENT_MODES.slice(0, 4).map((m) => (
                        <TouchableOpacity
                          key={m}
                          onPress={() => setPaymentMode(m)}
                          style={[
                            styles.modeChip,
                            {
                              backgroundColor:
                                paymentMode === m ? c.accent : c.surfaceAlt,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color: paymentMode === m ? '#FFFFFF' : c.text,
                              fontWeight: '700',
                              fontSize: 12,
                            }}
                          >
                            {m}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <AppInput
                      label="Notes (Optional)"
                      value={notes}
                      onChangeText={setNotes}
                      placeholder="e.g. Cash / UPI settlement"
                    />
                    <AppButton
                      title="Save Payment"
                      variant="accent"
                      loading={saving}
                      onPress={handleSavePayment}
                    />
                  </>
                )}
                <View style={{ height: 24 }} />
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Catalog Product Picker */}
      <Modal
        visible={catalogModalIdx !== null}
        animationType="slide"
        transparent
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[styles.modalCard, { backgroundColor: c.surface, height: '75%' }]}
          >
            <View style={styles.rowBetween}>
              <Text style={[styles.modalTitle, { color: c.text }]}>
                Pick Product
              </Text>
              <TouchableOpacity onPress={() => setCatalogModalIdx(null)}>
                <Ionicons name="close" size={24} color={c.text} />
              </TouchableOpacity>
            </View>
            <TextInput
              value={catalogQuery}
              onChangeText={setCatalogQuery}
              placeholder="Search products..."
              placeholderTextColor={c.textMuted}
              style={[
                styles.modalSearch,
                {
                  backgroundColor: c.inputBg,
                  color: c.text,
                  borderColor: c.border,
                },
              ]}
            />
            <FlatList
              data={filteredProducts}
              keyExtractor={(p) => p.id}
              renderItem={({ item: p }) => (
                <TouchableOpacity
                  onPress={() => pickCatalogProduct(p)}
                  style={[styles.pickRow, { borderBottomColor: c.border }]}
                >
                  <View style={styles.rowBetween}>
                    <Text
                      style={{
                        color: c.text,
                        fontWeight: '700',
                        fontSize: 15,
                      }}
                    >
                      {p.name}
                    </Text>
                    <Text style={{ color: c.primary, fontWeight: '800' }}>
                      {formatINR(p.sellingPrice)}/{p.unit}
                    </Text>
                  </View>
                  <Text style={{ color: c.textMuted, fontSize: 12 }}>
                    Stock: {p.stockQuantity} {p.unit}
                  </Text>
                </TouchableOpacity>
              )}
            />
          </View>
        </View>
      </Modal>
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
    paddingVertical: 11,
    borderBottomWidth: 1,
  },
  title: { fontSize: 20, fontWeight: '800' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  addBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12.5 },
  summaryRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 12,
    paddingTop: 12,
  },
  sumCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
  },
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
  list: { padding: 12, paddingBottom: 20 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  partyName: { fontSize: 16, fontWeight: '700', marginBottom: 2 },
  bottomBar: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    borderTopWidth: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
    height: '86%',
  },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  modalSearch: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
    marginBottom: 10,
  },
  newCustBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 8,
  },
  pickCustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  selectedBuyerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  miniAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  draftItemCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
  },
  pickProdBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  totalStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    marginBottom: 10,
  },
  chipsWrap: { flexDirection: 'row', gap: 6, marginBottom: 10 },
  modeChip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 8 },
  pickRow: {
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
