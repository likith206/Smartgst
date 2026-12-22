import React, { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { WebAlert as Alert } from '../../utils/webAlert';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { AppButton, AppCard, AppInput } from '../../components/CommonUI';
import {
  createKhataEntry,
  createKhataPurchaseBatch,
  deleteKhataEntry,
  getPartyKhataEntries,
} from '../../db/repositories/khataRepository';
import { listProducts } from '../../db/repositories/productRepository';
import { generateAndShareKhataPdf } from '../../services/pdfService';
import { KhataEntry, Product } from '../../types/models';
import { PAYMENT_MODES } from '../../constants/indianStates';
import { formatDisplayDate, todayISO } from '../../utils/dateUtils';
import { round2 } from '../../utils/gstCalculator';
import { formatINR } from '../../utils/numberToWords';
import { MainStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<MainStackParamList, 'KhataParty'>;

interface DraftItem {
  productId: string | null;
  productName: string;
  quantity: string;
  unit: string;
  rate: string;
  amount: string;
}

export const KhataPartyScreen: React.FC<Props> = ({ navigation, route }) => {
  const { theme } = useTheme();
  const { activeBusiness, dataRevision, notifyDataChanged } = useApp();
  const c = theme.colors;
  const { partyKey, partyName, partyPhone, partyAddress, customerId } =
    route.params;

  const [entries, setEntries] = useState<KhataEntry[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [modalMode, setModalMode] = useState<'purchase' | 'payment' | null>(null);

  // Purchase batch
  const [entryDate, setEntryDate] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [draftItems, setDraftItems] = useState<DraftItem[]>([
    { productId: null, productName: '', quantity: '1', unit: 'PCS', rate: '', amount: '' },
  ]);
  const [catalogIdx, setCatalogIdx] = useState<number | null>(null);
  const [catalogQuery, setCatalogQuery] = useState('');

  // Payment
  const [payAmount, setPayAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');

  useEffect(() => {
    navigation.setOptions({ title: `${partyName} - Khata` });
  }, [partyName, navigation]);

  useEffect(() => {
    let active = true;
    if (!activeBusiness) return;
    Promise.all([
      getPartyKhataEntries(activeBusiness.id, partyKey),
      listProducts(activeBusiness.id),
    ]).then(([rows, prods]) => {
      if (!active) return;
      setEntries(rows);
      setProducts(prods);
    });
    return () => {
      active = false;
    };
  }, [activeBusiness, partyKey, dataRevision]);

  // Compute running balance chronologically, then display newest-first for quick shop viewing
  const { entriesWithBalance, totalGave, totalGot, netBalance } = useMemo(() => {
    let running = 0;
    let gave = 0;
    let got = 0;
    const computed: (KhataEntry & { runningBalance: number })[] = [];
    for (const e of entries) {
      if (e.entryType === 'gave') {
        gave = round2(gave + e.amount);
        running = round2(running + e.amount);
      } else {
        got = round2(got + e.amount);
        running = round2(running - e.amount);
      }
      computed.push({ ...e, runningBalance: running });
    }
    return {
      entriesWithBalance: computed.slice().reverse(),
      totalGave: gave,
      totalGot: got,
      netBalance: round2(gave - got),
    };
  }, [entries]);

  const openPurchaseModal = () => {
    setEntryDate(todayISO());
    setNotes('');
    setDraftItems([
      { productId: null, productName: '', quantity: '1', unit: 'PCS', rate: '', amount: '' },
    ]);
    setModalMode('purchase');
  };

  const openPaymentModal = () => {
    setEntryDate(todayISO());
    setPayAmount(netBalance > 0 ? String(netBalance) : '');
    setPaymentMode('Cash');
    setNotes('');
    setModalMode('payment');
  };

  const updateItem = (
    idx: number,
    patch: Partial<DraftItem>,
    recompute = false
  ) => {
    setDraftItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const next = { ...it, ...patch };
        if (recompute) {
          const q = Number(next.quantity) || 0;
          const r = Number(next.rate) || 0;
          if (q > 0 && r > 0) next.amount = String(round2(q * r));
        }
        return next;
      })
    );
  };

  const pickProduct = (prod: Product) => {
    if (catalogIdx === null) return;
    const qty = Number(draftItems[catalogIdx]?.quantity) || 1;
    updateItem(catalogIdx, {
      productId: prod.id,
      productName: prod.name,
      unit: prod.unit,
      rate: String(prod.sellingPrice),
      amount: String(round2(qty * prod.sellingPrice)),
    });
    setCatalogIdx(null);
    setCatalogQuery('');
  };

  const batchTotal = useMemo(
    () => draftItems.reduce((s, it) => s + (Number(it.amount) || 0), 0),
    [draftItems]
  );

  const handleSavePurchase = async () => {
    if (!activeBusiness) return;
    const valid = draftItems
      .filter((it) => it.productName.trim() && (Number(it.amount) || 0) > 0)
      .map((it) => ({
        productId: it.productId,
        productName: it.productName.trim(),
        quantity: Number(it.quantity) || 1,
        unit: it.unit || 'PCS',
        rate: Number(it.rate) || Number(it.amount) || 0,
        amount: Number(it.amount) || 0,
      }));
    if (valid.length === 0) {
      Alert.alert('Validation', 'Enter at least one product name and amount.');
      return;
    }
    await createKhataPurchaseBatch(
      activeBusiness.id,
      {
        customerId,
        partyName,
        partyPhone,
        partyAddress,
        entryDate,
        notes,
      },
      valid
    );
    setModalMode(null);
    notifyDataChanged();
  };

  const handleSavePayment = async () => {
    if (!activeBusiness) return;
    const amt = Number(payAmount);
    if (!amt || amt <= 0) {
      Alert.alert('Validation', 'Enter a valid payment amount.');
      return;
    }
    await createKhataEntry(activeBusiness.id, {
      customerId,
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
  };

  const handleDelete = (entry: KhataEntry) => {
    Alert.alert('Delete Entry', 'Remove this item from the Khata page?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (!activeBusiness) return;
          await deleteKhataEntry(activeBusiness.id, entry.id);
          notifyDataChanged();
        },
      },
    ]);
  };

  const handleExport = async (printDirectly: boolean) => {
    if (!activeBusiness) return;
    await generateAndShareKhataPdf({
      business: activeBusiness,
      partyName,
      partyPhone,
      partyAddress,
      entries,
      totalGave,
      totalGot,
      netBalance,
      printDirectly,
    });
  };

  const handleWhatsAppRemind = async () => {
    if (!activeBusiness) return;
    const absBal = formatINR(Math.abs(netBalance));
    const msg =
      netBalance > 0
        ? `Hi ${partyName}, Khata Book update from ${activeBusiness.businessName}: Total Purchased ${formatINR(totalGave)}, Paid ${formatINR(totalGot)}, Balance Due: ${absBal}. Thank you!`
        : `Hi ${partyName}, Khata update from ${activeBusiness.businessName}: Net balance is ${absBal}.`;
    const digits = (partyPhone || '').replace(/\D/g, '');
    const waUrl =
      digits.length === 10
        ? `whatsapp://send?phone=91${digits}&text=${encodeURIComponent(msg)}`
        : `whatsapp://send?text=${encodeURIComponent(msg)}`;
    if (await Linking.canOpenURL(waUrl)) {
      await Linking.openURL(waUrl);
    } else {
      Alert.alert('Khata Summary', msg);
    }
  };

  const filteredProducts = products.filter((p) => {
    const q = catalogQuery.trim().toLowerCase();
    return !q || p.name.toLowerCase().includes(q) || p.hsnCode.includes(q);
  });

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      {/* Customer Notebook Header */}
      <AppCard style={{ margin: 12, marginBottom: 6 }}>
        <Text style={{ color: c.text, fontSize: 17.5, fontWeight: '800' }}>
          {partyName}
        </Text>
        <Text style={{ color: c.textSecondary, fontSize: 12.5, marginTop: 2 }}>
          {partyPhone ? `Ph: ${partyPhone}` : 'No phone'}
          {partyAddress ? ` • ${partyAddress}` : ''}
        </Text>

        <View style={[styles.totalsBox, { borderTopColor: c.border }]}>
          <View style={styles.totCol}>
            <Text style={{ color: c.textMuted, fontSize: 11 }}>Total Purchased</Text>
            <Text style={{ color: c.danger, fontWeight: '800', fontSize: 14.5 }}>
              {formatINR(totalGave)}
            </Text>
          </View>
          <View style={styles.totCol}>
            <Text style={{ color: c.textMuted, fontSize: 11 }}>Total Paid</Text>
            <Text style={{ color: c.success, fontWeight: '800', fontSize: 14.5 }}>
              {formatINR(totalGot)}
            </Text>
          </View>
          <View style={styles.totCol}>
            <Text style={{ color: c.textMuted, fontSize: 11 }}>
              {netBalance >= 0 ? 'Balance Due' : 'Advance'}
            </Text>
            <Text
              style={{
                fontWeight: '800',
                fontSize: 15.5,
                color: netBalance > 0 ? c.danger : netBalance < 0 ? c.success : c.text,
              }}
            >
              {formatINR(Math.abs(netBalance))}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          <AppButton
            title="Print"
            icon="print-outline"
            variant="outline"
            compact
            style={{ flex: 1 }}
            onPress={() => handleExport(true)}
          />
          <AppButton
            title="PDF"
            icon="document-text-outline"
            variant="outline"
            compact
            style={{ flex: 1 }}
            onPress={() => handleExport(false)}
          />
          <AppButton
            title="WhatsApp"
            icon="logo-whatsapp"
            variant="accent"
            compact
            style={{ flex: 1.2 }}
            onPress={handleWhatsAppRemind}
          />
        </View>
      </AppCard>

      {/* Khata Notebook Entries */}
      <FlatList
        data={entriesWithBalance}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 12, paddingBottom: 24 }}
        renderItem={({ item }) => {
          const isPurchase = item.entryType === 'gave';
          return (
            <AppCard>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={{ color: c.textMuted, fontSize: 11.5, fontWeight: '600' }}>
                    {formatDisplayDate(item.entryDate)}
                  </Text>
                  <Text style={{ color: c.text, fontWeight: '700', fontSize: 15, marginTop: 2 }}>
                    {isPurchase
                      ? item.productName || 'Purchase Entry'
                      : `Payment Received (${item.paymentMode})`}
                  </Text>
                  {isPurchase && item.productName ? (
                    <Text style={{ color: c.textSecondary, fontSize: 12.5 }}>
                      Qty: {item.quantity} {item.unit}
                      {item.rate > 0 ? ` × ${formatINR(item.rate)}` : ''}
                    </Text>
                  ) : null}
                  {item.notes ? (
                    <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 2 }}>
                      {item.notes}
                    </Text>
                  ) : null}
                </View>

                <View style={{ alignItems: 'flex-end', gap: 3 }}>
                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: '800',
                      color: isPurchase ? c.danger : c.success,
                    }}
                  >
                    {isPurchase ? '+' : '-'} {formatINR(item.amount)}
                  </Text>
                  <Text style={{ color: c.primary, fontSize: 11.5, fontWeight: '700' }}>
                    Bal: {formatINR(Math.abs(item.runningBalance))}{' '}
                    {item.runningBalance >= 0 ? 'Due' : 'Adv'}
                  </Text>
                  <TouchableOpacity onPress={() => handleDelete(item)}>
                    <Ionicons name="trash-outline" size={16} color={c.textMuted} />
                  </TouchableOpacity>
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
          title="+ Add Today's Purchase"
          icon="cart-outline"
          variant="primary"
          compact
          style={{ flex: 1.2 }}
          onPress={openPurchaseModal}
        />
        <AppButton
          title="+ Payment Got"
          icon="cash-outline"
          variant="accent"
          compact
          style={{ flex: 1 }}
          onPress={openPaymentModal}
        />
      </View>

      {/* Modal */}
      <Modal visible={modalMode !== null} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.modalTitle, { color: c.text }]}>
                {modalMode === 'purchase'
                  ? `Add Purchase - ${partyName}`
                  : `Payment Received - ${partyName}`}
              </Text>
              <TouchableOpacity onPress={() => setModalMode(null)}>
                <Ionicons name="close" size={24} color={c.text} />
              </TouchableOpacity>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled">
              <AppInput
                label="Date"
                value={entryDate}
                onChangeText={setEntryDate}
                placeholder="YYYY-MM-DD"
              />

              {modalMode === 'purchase' ? (
                <>
                  <View style={[styles.rowBetween, { marginBottom: 8 }]}>
                    <Text style={{ color: c.primary, fontWeight: '800' }}>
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
                      style={[styles.miniAddBtn, { backgroundColor: c.accentLight }]}
                    >
                      <Ionicons name="add" size={16} color={c.accent} />
                      <Text style={{ color: c.accent, fontWeight: '700', fontSize: 12 }}>
                        Add Another Item
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {draftItems.map((it, idx) => (
                    <View
                      key={idx}
                      style={[
                        styles.draftItemCard,
                        { borderColor: c.border, backgroundColor: c.surfaceAlt },
                      ]}
                    >
                      <View style={[styles.rowBetween, { marginBottom: 6 }]}>
                        <Text style={{ color: c.textSecondary, fontWeight: '700', fontSize: 12 }}>
                          Item #{idx + 1}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 10 }}>
                          {products.length > 0 ? (
                            <TouchableOpacity
                              onPress={() => setCatalogIdx(idx)}
                              style={[
                                styles.pickProdBtn,
                                { backgroundColor: c.primaryLight },
                              ]}
                            >
                              <Text style={{ color: c.primary, fontWeight: '700', fontSize: 11.5 }}>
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
                              <Ionicons name="trash-outline" size={18} color={c.danger} />
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      </View>

                      <AppInput
                        label="Product Name"
                        required
                        value={it.productName}
                        onChangeText={(t) =>
                          updateItem(idx, { productName: t, productId: null })
                        }
                        placeholder="e.g. Rice Bag / Cement"
                      />
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <AppInput
                          label="Qty"
                          value={it.quantity}
                          onChangeText={(t) => updateItem(idx, { quantity: t }, true)}
                          keyboardType="decimal-pad"
                          containerStyle={{ flex: 0.8 }}
                        />
                        <AppInput
                          label="Unit"
                          value={it.unit}
                          onChangeText={(t) =>
                            updateItem(idx, { unit: t.toUpperCase() })
                          }
                          containerStyle={{ flex: 0.8 }}
                        />
                        <AppInput
                          label="Rate (Rs.)"
                          value={it.rate}
                          onChangeText={(t) => updateItem(idx, { rate: t }, true)}
                          keyboardType="decimal-pad"
                          containerStyle={{ flex: 1 }}
                        />
                        <AppInput
                          label="Amount (Rs.)"
                          required
                          value={it.amount}
                          onChangeText={(t) => updateItem(idx, { amount: t }, false)}
                          keyboardType="decimal-pad"
                          containerStyle={{ flex: 1.1 }}
                        />
                      </View>
                    </View>
                  ))}

                  <View style={[styles.totalStrip, { backgroundColor: c.primaryLight }]}>
                    <Text style={{ color: c.primary, fontWeight: '700' }}>
                      Added to Running Total
                    </Text>
                    <Text style={{ color: c.primary, fontWeight: '800', fontSize: 17 }}>
                      +{formatINR(batchTotal)}
                    </Text>
                  </View>

                  <AppInput
                    label="Notes (Optional)"
                    value={notes}
                    onChangeText={setNotes}
                    placeholder="Particulars / remarks"
                  />
                  <AppButton
                    title="Save Purchase"
                    variant="primary"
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
                  />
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
                    label="Notes"
                    value={notes}
                    onChangeText={setNotes}
                    placeholder="Payment notes"
                  />
                  <AppButton
                    title="Save Payment"
                    variant="accent"
                    onPress={handleSavePayment}
                  />
                </>
              )}
              <View style={{ height: 24 }} />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Catalog Picker */}
      <Modal visible={catalogIdx !== null} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: c.surface, height: '75%' }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.modalTitle, { color: c.text }]}>
                Pick Product
              </Text>
              <TouchableOpacity onPress={() => setCatalogIdx(null)}>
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
                { backgroundColor: c.inputBg, color: c.text, borderColor: c.border },
              ]}
            />
            <FlatList
              data={filteredProducts}
              keyExtractor={(p) => p.id}
              renderItem={({ item: p }) => (
                <TouchableOpacity
                  onPress={() => pickProduct(p)}
                  style={[styles.pickRow, { borderBottomColor: c.border }]}
                >
                  <View style={styles.rowBetween}>
                    <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>
                      {p.name}
                    </Text>
                    <Text style={{ color: c.primary, fontWeight: '800' }}>
                      {formatINR(p.sellingPrice)}/{p.unit}
                    </Text>
                  </View>
                </TouchableOpacity>
              )}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalsBox: {
    flexDirection: 'row',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  totCol: { flex: 1, alignItems: 'center' },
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
    maxHeight: '92%',
  },
  modalTitle: { fontSize: 17.5, fontWeight: '800', marginBottom: 8 },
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
  modalSearch: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
    marginVertical: 10,
  },
  pickRow: {
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
