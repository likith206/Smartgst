import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import {
  AppButton,
  AppCard,
  AppInput,
  StatePickerField,
  StatusBadge,
} from '../../components/CommonUI';
import { AddressAutocompleteField } from '../../components/AddressAutocompleteField';
import { listCustomers, getCustomerById } from '../../db/repositories/customerRepository';
import { listProducts } from '../../db/repositories/productRepository';
import {
  createInvoice,
  getInvoiceWithItems,
  getNextInvoiceNumber,
  updateInvoiceWithAudit,
} from '../../db/repositories/invoiceRepository';
import {
  calculateInvoice,
  GstCalculationConfig,
  InvoiceLineInput,
  round2,
  validateGstRate,
} from '../../utils/gstCalculator';
import { PRODUCT_UNITS } from '../../constants/indianStates';
import { formatDisplayDate, todayISO } from '../../utils/dateUtils';
import { amountInWordsINR, formatINR } from '../../utils/numberToWords';
import { normalizeGSTIN, validateGSTIN, validatePhone } from '../../utils/validators';
import {
  extractPanFromGstin,
  GST_PORTAL_SEARCH_URL,
  lookupGstinDetails,
} from '../../services/gstLookupService';
import { Customer, DiscountType, Product, TaxMode } from '../../types/models';
import { MainStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<MainStackParamList, 'CreateInvoice'>;

export const CreateInvoiceScreen: React.FC<Props> = ({ navigation, route }) => {
  const { theme } = useTheme();
  const {
    user,
    activeBusiness,
    businessSettings,
    gstSettings,
    notifyDataChanged,
  } = useApp();
  const c = theme.colors;

  const editInvoiceId = route.params?.editInvoiceId;
  const duplicateFromId = route.params?.duplicateFromId;
  const preselectedCustomerId = route.params?.preselectedCustomerId;

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerGstin, setCustomerGstin] = useState('');
  const [customerPan, setCustomerPan] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [placeOfSupply, setPlaceOfSupply] = useState(
    activeBusiness?.state || 'Maharashtra'
  );
  const [placeOfSupplyCode, setPlaceOfSupplyCode] = useState(
    activeBusiness?.stateCode || '27'
  );
  const [gstLookupLoading, setGstLookupLoading] = useState(false);
  const [gstLookupNote, setGstLookupNote] = useState('');

  // Consignee / Shipped To
  const [consigneeSameAsBuyer, setConsigneeSameAsBuyer] = useState(true);
  const [consigneeName, setConsigneeName] = useState('');
  const [consigneeAddress, setConsigneeAddress] = useState('');
  const [consigneePhone, setConsigneePhone] = useState('');
  const [consigneeGstin, setConsigneeGstin] = useState('');
  const [consigneeState, setConsigneeState] = useState(
    activeBusiness?.state || 'Maharashtra'
  );
  const [consigneeStateCode, setConsigneeStateCode] = useState(
    activeBusiness?.stateCode || '27'
  );

  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(todayISO());
  const [deliveryMode, setDeliveryMode] = useState('Self Pickup');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [ewayBillNumber, setEwayBillNumber] = useState('');
  const [notes, setNotes] = useState('');

  const [items, setItems] = useState<InvoiceLineInput[]>([]);

  // Modals
  const [custModal, setCustModal] = useState(false);
  const [custQuery, setCustQuery] = useState('');
  const [prodModal, setProdModal] = useState(false);
  const [prodQuery, setProdQuery] = useState('');
  const [itemModal, setItemModal] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [previewModal, setPreviewModal] = useState(false);
  const [saving, setSaving] = useState(false);

  // Item Editor State
  const [itemProductId, setItemProductId] = useState<string | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemHsn, setItemHsn] = useState('');
  const [itemQty, setItemQty] = useState('1');
  const [itemUnit, setItemUnit] = useState('PCS');
  const [itemPrice, setItemPrice] = useState('');
  const [itemDiscount, setItemDiscount] = useState('0');
  const [itemDiscountType, setItemDiscountType] =
    useState<DiscountType>('amount');
  const [itemGstRate, setItemGstRate] = useState('18');
  const [itemTaxMode, setItemTaxMode] = useState<TaxMode>(
    gstSettings?.defaultTaxMode ?? 'exclusive'
  );

  useEffect(() => {
    navigation.setOptions({
      title: editInvoiceId ? 'Edit Invoice' : 'Create GST Invoice',
    });
  }, [editInvoiceId, navigation]);

  const loadInitial = useCallback(async () => {
    if (!activeBusiness) return;
    const [custList, prodList] = await Promise.all([
      listCustomers(activeBusiness.id),
      listProducts(activeBusiness.id),
    ]);
    setCustomers(custList);
    setProducts(prodList);

    if (editInvoiceId || duplicateFromId) {
      const src = await getInvoiceWithItems(
        activeBusiness.id,
        editInvoiceId || duplicateFromId!
      );
      if (src) {
        setCustomerId(src.customerId);
        setCustomerName(src.customerName);
        setCustomerGstin(src.customerGstin);
        setCustomerPan(src.customerPan || extractPanFromGstin(src.customerGstin));
        setCustomerAddress(src.customerAddress);
        setCustomerPhone(src.customerPhone);
        setPlaceOfSupply(src.placeOfSupply);
        setPlaceOfSupplyCode(src.placeOfSupplyCode);
        setConsigneeSameAsBuyer(src.consigneeSameAsBuyer);
        setConsigneeName(src.consigneeName);
        setConsigneeAddress(src.consigneeAddress);
        setConsigneePhone(src.consigneePhone);
        setConsigneeGstin(src.consigneeGstin);
        setConsigneeState(src.consigneeState || src.placeOfSupply);
        setConsigneeStateCode(src.consigneeStateCode || src.placeOfSupplyCode);
        setDeliveryMode(src.deliveryMode || 'Self Pickup');
        setVehicleNumber(src.vehicleNumber || '');
        setEwayBillNumber(src.ewayBillNumber || '');
        setNotes(src.notes);
        setItems(
          src.items.map((it) => ({
            productId: it.productId,
            productName: it.productName,
            hsnSacCode: it.hsnSacCode,
            quantity: it.quantity,
            unit: it.unit,
            unitPrice: it.unitPrice,
            discount: it.discount,
            discountType: it.discountType,
            gstRate: it.gstRate,
            taxMode: it.taxMode,
          }))
        );
        if (editInvoiceId) {
          setInvoiceNumber(src.invoiceNumber);
          setInvoiceDate(src.invoiceDate);
        } else {
          setInvoiceNumber(await getNextInvoiceNumber(activeBusiness.id));
        }
        return;
      }
    }

    setInvoiceNumber(await getNextInvoiceNumber(activeBusiness.id));

    if (preselectedCustomerId) {
      const cust = await getCustomerById(activeBusiness.id, preselectedCustomerId);
      if (cust) {
        setCustomerId(cust.id);
        setCustomerName(cust.name);
        setCustomerGstin(cust.gstin);
        setCustomerPan(extractPanFromGstin(cust.gstin));
        setCustomerAddress(cust.billingAddress);
        setCustomerPhone(cust.phone);
        setPlaceOfSupply(cust.state);
        setPlaceOfSupplyCode(cust.stateCode);
      }
    }
  }, [activeBusiness, editInvoiceId, duplicateFromId, preselectedCustomerId]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!activeBusiness || !active) return;
      await loadInitial();
    })();
    return () => {
      active = false;
    };
  }, [activeBusiness, loadInitial]);

  const gstConfig: GstCalculationConfig = useMemo(
    () => ({
      enabledRates: gstSettings?.enabledRates ?? [0, 5, 12, 18, 28],
      allowCustomRates: gstSettings?.allowCustomRates ?? true,
      maxCustomRate: gstSettings?.maxCustomRate ?? 100,
      defaultTaxMode: gstSettings?.defaultTaxMode ?? 'exclusive',
      enableRoundOff: gstSettings?.enableRoundOff ?? true,
    }),
    [gstSettings]
  );

  const calc = useMemo(
    () =>
      calculateInvoice(
        items,
        activeBusiness?.stateCode || '27',
        placeOfSupplyCode,
        gstConfig
      ),
    [items, activeBusiness?.stateCode, placeOfSupplyCode, gstConfig]
  );

  const selectCustomer = (cust: Customer) => {
    setCustomerId(cust.id);
    setCustomerName(cust.name);
    setCustomerGstin(cust.gstin);
    setCustomerPan(extractPanFromGstin(cust.gstin));
    setCustomerAddress(cust.billingAddress);
    setCustomerPhone(cust.phone);
    setPlaceOfSupply(cust.state);
    setPlaceOfSupplyCode(cust.stateCode);
    setGstLookupNote('');
    setCustModal(false);
  };

  const runGstinFetch = async (gstVal: string) => {
    const clean = normalizeGSTIN(gstVal);
    if (clean.length !== 15) return;
    setGstLookupLoading(true);
    setGstLookupNote('');
    try {
      const info = await lookupGstinDetails(clean, activeBusiness?.id);
      if (info.pan) setCustomerPan(info.pan);
      if (info.stateName && info.stateCode) {
        setPlaceOfSupply(info.stateName);
        setPlaceOfSupplyCode(info.stateCode);
      }
      if (info.companyName) setCustomerName(info.companyName);
      if (info.address) setCustomerAddress(info.address);
      if (info.phone && !customerPhone) setCustomerPhone(info.phone);
      setGstLookupNote(info.message);
    } catch (err: any) {
      setGstLookupNote(err?.message || 'Invalid GSTIN');
    } finally {
      setGstLookupLoading(false);
    }
  };

  const handleCustomerGstinChange = (raw: string) => {
    const clean = normalizeGSTIN(raw);
    setCustomerGstin(clean);
    setGstLookupNote('');
    if (clean.length >= 12) {
      setCustomerPan(extractPanFromGstin(clean));
    }
    if (clean.length === 15) {
      runGstinFetch(clean);
    }
  };

  const openCustomItemEditor = (idx: number | null = null) => {
    setEditingIndex(idx);
    if (idx !== null && items[idx]) {
      const it = items[idx];
      setItemProductId(it.productId ?? null);
      setItemName(it.productName);
      setItemHsn(it.hsnSacCode);
      setItemQty(String(it.quantity));
      setItemUnit(it.unit);
      setItemPrice(String(it.unitPrice));
      setItemDiscount(String(it.discount));
      setItemDiscountType(it.discountType ?? 'amount');
      setItemGstRate(String(it.gstRate));
      setItemTaxMode(it.taxMode ?? gstConfig.defaultTaxMode);
    } else {
      setItemProductId(null);
      setItemName('');
      setItemHsn('');
      setItemQty('1');
      setItemUnit('PCS');
      setItemPrice('');
      setItemDiscount('0');
      setItemDiscountType('amount');
      setItemGstRate('18');
      setItemTaxMode(gstConfig.defaultTaxMode);
    }
    setItemModal(true);
  };

  const pickSavedProduct = (prod: Product) => {
    setProdModal(false);
    setEditingIndex(null);
    setItemProductId(prod.id);
    setItemName(prod.name);
    setItemHsn(prod.hsnCode);
    setItemQty('1');
    setItemUnit(prod.unit);
    setItemPrice(String(prod.sellingPrice));
    setItemDiscount('0');
    setItemDiscountType('amount');
    setItemGstRate(String(prod.gstRate));
    setItemTaxMode(prod.taxMode);
    setItemModal(true);
  };

  const saveLineItem = () => {
    const qty = Number(itemQty);
    const price = Number(itemPrice);
    const disc = Number(itemDiscount) || 0;
    const rate = Number(itemGstRate);

    if (!itemName.trim()) {
      Alert.alert('Validation', 'Enter product or service name.');
      return;
    }
    if (!qty || qty <= 0) {
      Alert.alert('Validation', 'Quantity must be greater than zero.');
      return;
    }
    if (Number.isNaN(price) || price < 0) {
      Alert.alert('Validation', 'Enter a valid price per unit.');
      return;
    }
    const rateCheck = validateGstRate(rate, gstConfig);
    if (!rateCheck.valid) {
      Alert.alert('Invalid GST Rate', rateCheck.error || 'Check GST rate.');
      return;
    }

    const line: InvoiceLineInput = {
      productId: itemProductId,
      productName: itemName.trim(),
      hsnSacCode: itemHsn.trim(),
      quantity: qty,
      unit: itemUnit || 'PCS',
      unitPrice: price,
      discount: disc,
      discountType: itemDiscountType,
      gstRate: rate,
      taxMode: itemTaxMode,
    };

    if (editingIndex !== null) {
      setItems((prev) => prev.map((it, i) => (i === editingIndex ? line : it)));
    } else {
      setItems((prev) => [...prev, line]);
    }
    setItemModal(false);
  };

  const validateBeforeSave = (): boolean => {
    if (!customerName.trim()) {
      Alert.alert('Missing Customer', 'Please enter or select a customer name.');
      return false;
    }
    const gstCheck = validateGSTIN(customerGstin, false);
    if (!gstCheck.valid) {
      Alert.alert('Invalid Customer GSTIN', gstCheck.error);
      return false;
    }
    const phoneCheck = validatePhone(customerPhone, false);
    if (!phoneCheck.valid) {
      Alert.alert('Invalid Customer Phone', phoneCheck.error);
      return false;
    }
    if (!consigneeSameAsBuyer) {
      const consigneeGstCheck = validateGSTIN(consigneeGstin, false);
      if (!consigneeGstCheck.valid) {
        Alert.alert('Invalid Consignee GSTIN', consigneeGstCheck.error);
        return false;
      }
      const consigneePhoneCheck = validatePhone(consigneePhone, false);
      if (!consigneePhoneCheck.valid) {
        Alert.alert('Invalid Consignee Phone', consigneePhoneCheck.error);
        return false;
      }
    }
    if (items.length === 0) {
      Alert.alert('No Items', 'Add at least one product or service to bill.');
      return false;
    }
    return true;
  };

  const handleSaveInvoice = async () => {
    if (!activeBusiness) return;
    if (!validateBeforeSave()) return;

    setSaving(true);
    try {
      let saved;
      if (editInvoiceId) {
        saved = await updateInvoiceWithAudit(
          activeBusiness.id,
          editInvoiceId,
          user?.id ?? null,
          {
            customerId,
            customerName,
            customerGstin,
            customerPan,
            customerAddress,
            customerPhone,
            consigneeSameAsBuyer,
            consigneeName,
            consigneeAddress,
            consigneePhone,
            consigneeGstin,
            consigneeState,
            consigneeStateCode,
            invoiceDate,
            dueDate: null,
            placeOfSupply,
            placeOfSupplyCode,
            deliveryMode,
            vehicleNumber,
            ewayBillNumber,
            paymentMode: 'Cash',
            notes,
            items,
          },
          'Invoice edited'
        );
      } else {
        saved = await createInvoice(activeBusiness.id, user?.id ?? null, {
          customerId,
          customerName,
          customerGstin,
          customerPan,
          customerAddress,
          customerPhone,
          consigneeSameAsBuyer,
          consigneeName,
          consigneeAddress,
          consigneePhone,
          consigneeGstin,
          consigneeState,
          consigneeStateCode,
          invoiceNumber,
          invoiceDate,
          dueDate: null,
          placeOfSupply,
          placeOfSupplyCode,
          deliveryMode,
          vehicleNumber,
          ewayBillNumber,
          paymentMode: 'Cash',
          initialPaidAmount: calc.finalAmount,
          notes,
          items,
        });
      }
      notifyDataChanged();
      setPreviewModal(false);
      navigation.replace('InvoiceDetail', { invoiceId: saved.id });
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not generate invoice.');
    } finally {
      setSaving(false);
    }
  };

  const filteredCustomers = customers.filter((cu) => {
    const q = custQuery.trim().toLowerCase();
    return (
      !q ||
      cu.name.toLowerCase().includes(q) ||
      cu.phone.includes(q) ||
      cu.gstin.toLowerCase().includes(q)
    );
  });

  const filteredProducts = products.filter((pr) => {
    const q = prodQuery.trim().toLowerCase();
    return (
      !q ||
      pr.name.toLowerCase().includes(q) ||
      pr.hsnCode.toLowerCase().includes(q) ||
      pr.productCode.toLowerCase().includes(q)
    );
  });

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: c.background }}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        {/* Business Header Strip */}
        <AppCard style={{ paddingVertical: 10 }}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '800', color: c.primary, fontSize: 15 }}>
                {activeBusiness?.businessName}
              </Text>
              <Text style={{ color: c.textSecondary, fontSize: 12 }}>
                GSTIN: {activeBusiness?.gstin || 'Unregistered'} &bull;{' '}
                {activeBusiness?.state} ({activeBusiness?.stateCode})
              </Text>
            </View>
            <StatusBadge
              label={
                calc.supplyType === 'intra_state'
                  ? 'CGST + SGST'
                  : 'IGST (Inter-State)'
              }
              tone={calc.supplyType === 'intra_state' ? 'info' : 'warning'}
            />
          </View>
        </AppCard>

        {/* Customer / Buyer Section */}
        <AppCard>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: c.text }]}>
              Details of Buyer (Billed To)
            </Text>
            <TouchableOpacity
              onPress={() => setCustModal(true)}
              style={[styles.pickChip, { backgroundColor: c.primaryLight }]}
            >
              <Ionicons name="people-outline" size={15} color={c.primary} />
              <Text style={{ color: c.primary, fontWeight: '700', fontSize: 12.5 }}>
                Select Saved
              </Text>
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
            <AppInput
              label="Buyer GSTIN (Optional - Auto-fetches)"
              value={customerGstin}
              onChangeText={handleCustomerGstinChange}
              autoCapitalize="characters"
              maxLength={15}
              placeholder="e.g. 29ALVPC5773E1ZN"
              containerStyle={{ flex: 1 }}
            />
            {customerGstin.length === 15 ? (
              <TouchableOpacity
                onPress={() => runGstinFetch(customerGstin)}
                style={[styles.fetchGstBtn, { backgroundColor: c.primary }]}
              >
                {gstLookupLoading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12 }}>
                    Fetch GST
                  </Text>
                )}
              </TouchableOpacity>
            ) : null}
          </View>

          {gstLookupNote ? (
            <View style={[styles.gstInfoBar, { backgroundColor: c.infoBg }]}>
              <Text style={{ color: c.info, fontSize: 11.5, flex: 1 }}>
                {gstLookupNote}
              </Text>
              <TouchableOpacity
                onPress={() => Linking.openURL(GST_PORTAL_SEARCH_URL)}
              >
                <Text
                  style={{
                    color: c.primary,
                    fontSize: 11.5,
                    fontWeight: '800',
                    textDecorationLine: 'underline',
                  }}
                >
                  Verify Portal
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <AppInput
            label="Buyer / Company Name"
            required
            value={customerName}
            onChangeText={(t) => {
              setCustomerName(t);
              if (customerId) setCustomerId(null);
            }}
            placeholder="Walk-in / Company Name"
          />
          <View style={styles.row2}>
            <AppInput
              label="Phone (Optional)"
              value={customerPhone}
              onChangeText={setCustomerPhone}
              keyboardType="phone-pad"
              placeholder="10-digit mobile (optional)"
              containerStyle={{ flex: 1 }}
            />
            <AppInput
              label="PAN (Auto from GSTIN)"
              value={customerPan}
              onChangeText={(t) => setCustomerPan(t.toUpperCase())}
              autoCapitalize="characters"
              maxLength={10}
              placeholder="e.g. ALVPC5773E"
              containerStyle={{ flex: 1 }}
            />
          </View>
          <AddressAutocompleteField
            label="Billing Address"
            value={customerAddress}
            onChangeText={setCustomerAddress}
            onSelectSuggestion={(addr, matchedState) => {
              setCustomerAddress(addr);
              if (matchedState) {
                setPlaceOfSupply(matchedState.name);
                setPlaceOfSupplyCode(matchedState.code);
              }
            }}
            placeholder="Search area, street, city, or PIN..."
          />
          <StatePickerField
            label="Place of Supply"
            required
            selectedState={placeOfSupply}
            selectedCode={placeOfSupplyCode}
            onSelect={(s) => {
              setPlaceOfSupply(s.name);
              setPlaceOfSupplyCode(s.code);
            }}
          />

          {/* Consignee / Shipped To Toggle */}
          <View style={[styles.consigneeToggleRow, { borderTopColor: c.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontWeight: '700', fontSize: 13.5 }}>
                Shipped To (Consignee) same as Buyer
              </Text>
              <Text style={{ color: c.textMuted, fontSize: 11.5 }}>
                Turn off if goods are delivered to a different site/person
              </Text>
            </View>
            <Switch
              value={consigneeSameAsBuyer}
              onValueChange={setConsigneeSameAsBuyer}
            />
          </View>

          {!consigneeSameAsBuyer ? (
            <View style={[styles.consigneeBox, { borderColor: c.border, backgroundColor: c.surfaceAlt }]}>
              <Text style={[styles.sectionTitle, { color: c.primary, marginBottom: 8 }]}>
                Details of Consignee (Shipped To)
              </Text>
              <AppInput
                label="Consignee / Receiver Name"
                value={consigneeName}
                onChangeText={setConsigneeName}
                placeholder="e.g. Ramdas"
              />
              <AddressAutocompleteField
                label="Shipping / Delivery Address"
                value={consigneeAddress}
                onChangeText={setConsigneeAddress}
                onSelectSuggestion={(addr, matchedState) => {
                  setConsigneeAddress(addr);
                  if (matchedState) {
                    setConsigneeState(matchedState.name);
                    setConsigneeStateCode(matchedState.code);
                  }
                }}
                placeholder="Search delivery site location..."
              />
              <View style={styles.row2}>
                <AppInput
                  label="Consignee Phone (Optional)"
                  value={consigneePhone}
                  onChangeText={setConsigneePhone}
                  keyboardType="phone-pad"
                  containerStyle={{ flex: 1 }}
                />
                <AppInput
                  label="Consignee GSTIN (Optional)"
                  value={consigneeGstin}
                  onChangeText={(t) => setConsigneeGstin(normalizeGSTIN(t))}
                  autoCapitalize="characters"
                  maxLength={15}
                  containerStyle={{ flex: 1 }}
                />
              </View>
              <StatePickerField
                label="Consignee State"
                selectedState={consigneeState}
                selectedCode={consigneeStateCode}
                onSelect={(s) => {
                  setConsigneeState(s.name);
                  setConsigneeStateCode(s.code);
                }}
              />
            </View>
          ) : null}
        </AppCard>

        {/* Invoice Metadata */}
        <AppCard>
          <Text style={[styles.sectionTitle, { color: c.text, marginBottom: 10 }]}>
            Invoice Details
          </Text>
          <View style={styles.row2}>
            <AppInput
              label="Invoice Number"
              required
              editable={!editInvoiceId}
              value={invoiceNumber}
              onChangeText={setInvoiceNumber}
              containerStyle={{ flex: 1 }}
            />
            <AppInput
              label="Invoice Date"
              required
              value={invoiceDate}
              onChangeText={setInvoiceDate}
              placeholder="YYYY-MM-DD"
              containerStyle={{ flex: 1 }}
            />
          </View>

          <Text style={[styles.subLabel, { color: c.textSecondary }]}>
            Delivery Mode
          </Text>
          <View style={styles.chipsWrap}>
            {['Self Pickup', 'Hand Delivery', 'Transport', 'Courier', 'Rail / Air'].map(
              (dm) => {
                const active = deliveryMode === dm;
                return (
                  <TouchableOpacity
                    key={dm}
                    onPress={() => setDeliveryMode(dm)}
                    style={[
                      styles.modeChip,
                      {
                        backgroundColor: active ? c.primary : c.surfaceAlt,
                        borderColor: active ? c.primary : c.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? '#FFFFFF' : c.text,
                        fontWeight: '700',
                        fontSize: 12,
                      }}
                    >
                      {dm}
                    </Text>
                  </TouchableOpacity>
                );
              }
            )}
          </View>
          <AppInput
            label="Custom Delivery Mode (or Edit)"
            value={deliveryMode}
            onChangeText={setDeliveryMode}
            placeholder="e.g. By Road / Transport Name"
          />

          <View style={styles.row2}>
            <AppInput
              label="Vehicle Number"
              value={vehicleNumber}
              onChangeText={(t) => setVehicleNumber(t.toUpperCase())}
              placeholder="e.g. MH12AB1234"
              autoCapitalize="characters"
              containerStyle={{ flex: 1 }}
            />
            <AppInput
              label="E-Way Bill Number"
              value={ewayBillNumber}
              onChangeText={(t) => setEwayBillNumber(t.toUpperCase())}
              placeholder="12-digit EWB No."
              autoCapitalize="characters"
              containerStyle={{ flex: 1 }}
            />
          </View>
        </AppCard>

        {/* Line Items */}
        <AppCard>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: c.text }]}>
              Products / Services ({items.length})
            </Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <TouchableOpacity
                onPress={() => setProdModal(true)}
                style={[styles.pickChip, { backgroundColor: c.accentLight }]}
              >
                <Ionicons name="cube-outline" size={15} color={c.accent} />
                <Text style={{ color: c.accent, fontWeight: '700', fontSize: 12 }}>
                  + Catalog
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => openCustomItemEditor(null)}
                style={[styles.pickChip, { backgroundColor: c.primaryLight }]}
              >
                <Ionicons name="add" size={15} color={c.primary} />
                <Text style={{ color: c.primary, fontWeight: '700', fontSize: 12 }}>
                  + Custom
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {calc.lines.length === 0 ? (
            <Text
              style={{
                color: c.textMuted,
                textAlign: 'center',
                paddingVertical: 16,
              }}
            >
              Tap &quot;+ Catalog&quot; or &quot;+ Custom&quot; to add items to this invoice.
            </Text>
          ) : (
            calc.lines.map((line, idx) => (
              <View
                key={`${line.productName}-${idx}`}
                style={[styles.itemBox, { borderColor: c.border }]}
              >
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text, fontWeight: '700', fontSize: 14.5 }}>
                      {idx + 1}. {line.productName}
                    </Text>
                    <Text style={{ color: c.textSecondary, fontSize: 12 }}>
                      {line.quantity} {line.unit} x {formatINR(line.unitPrice)}
                      {line.hsnSacCode ? ` • HSN ${line.hsnSacCode}` : ''}
                    </Text>
                    <Text style={{ color: c.textMuted, fontSize: 11.5 }}>
                      Taxable: {formatINR(line.taxableValue)} • GST {line.gstRate}% (
                      {calc.supplyType === 'intra_state'
                        ? `CGST ${formatINR(line.cgstAmount)} + SGST ${formatINR(line.sgstAmount)}`
                        : `IGST ${formatINR(line.igstAmount)}`}
                      )
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <Text style={{ color: c.primary, fontWeight: '800', fontSize: 14.5 }}>
                      {formatINR(line.lineTotal)}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <TouchableOpacity onPress={() => openCustomItemEditor(idx)}>
                        <Ionicons name="create-outline" size={18} color={c.primary} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() =>
                          setItems((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Ionicons name="trash-outline" size={18} color={c.danger} />
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              </View>
            ))
          )}
        </AppCard>

        {/* GST Summary & Totals */}
        <AppCard>
          <Text style={[styles.sectionTitle, { color: c.text, marginBottom: 8 }]}>
            Tax & Total Summary
          </Text>
          <View style={styles.totLine}>
            <Text style={{ color: c.textSecondary }}>Subtotal</Text>
            <Text style={{ color: c.text, fontWeight: '600' }}>
              {formatINR(calc.subtotal)}
            </Text>
          </View>
          {calc.totalDiscount > 0 ? (
            <View style={styles.totLine}>
              <Text style={{ color: c.textSecondary }}>Discount</Text>
              <Text style={{ color: c.danger, fontWeight: '600' }}>
                -{formatINR(calc.totalDiscount)}
              </Text>
            </View>
          ) : null}
          <View style={styles.totLine}>
            <Text style={{ color: c.textSecondary }}>Taxable Value</Text>
            <Text style={{ color: c.text, fontWeight: '700' }}>
              {formatINR(calc.taxableValue)}
            </Text>
          </View>
          {calc.supplyType === 'intra_state' ? (
            <>
              <View style={styles.totLine}>
                <Text style={{ color: c.textSecondary }}>CGST</Text>
                <Text style={{ color: c.text }}>{formatINR(calc.cgstTotal)}</Text>
              </View>
              <View style={styles.totLine}>
                <Text style={{ color: c.textSecondary }}>SGST</Text>
                <Text style={{ color: c.text }}>{formatINR(calc.sgstTotal)}</Text>
              </View>
            </>
          ) : (
            <View style={styles.totLine}>
              <Text style={{ color: c.textSecondary }}>IGST</Text>
              <Text style={{ color: c.text }}>{formatINR(calc.igstTotal)}</Text>
            </View>
          )}
          <View style={styles.totLine}>
            <Text style={{ color: c.textSecondary }}>Grand Total</Text>
            <Text style={{ color: c.text }}>{formatINR(calc.grandTotal)}</Text>
          </View>
          {calc.roundOff !== 0 ? (
            <View style={styles.totLine}>
              <Text style={{ color: c.textSecondary }}>Round Off</Text>
              <Text style={{ color: c.text }}>
                {calc.roundOff > 0 ? '+' : ''}
                {calc.roundOff.toFixed(2)}
              </Text>
            </View>
          ) : null}
          <View style={[styles.grandRow, { borderTopColor: c.border }]}>
            <Text style={[styles.grandLabel, { color: c.primary }]}>
              Final Payable
            </Text>
            <Text style={[styles.grandVal, { color: c.primary }]}>
              {formatINR(calc.finalAmount)}
            </Text>
          </View>
          <Text style={{ color: c.textMuted, fontSize: 11.5, marginTop: 4 }}>
            {amountInWordsINR(calc.finalAmount)}
          </Text>
        </AppCard>

        <AppCard>
          <AppInput
            label="Invoice Notes (Optional)"
            value={notes}
            onChangeText={setNotes}
            placeholder="Delivery remarks or reference..."
            multiline
          />
        </AppCard>

        <View style={styles.actionFooter}>
          <AppButton
            title="Preview Invoice"
            icon="eye-outline"
            variant="outline"
            style={{ flex: 1 }}
            onPress={() => {
              if (validateBeforeSave()) setPreviewModal(true);
            }}
          />
          <AppButton
            title={editInvoiceId ? 'Update Bill' : 'Generate Bill'}
            icon="checkmark-circle-outline"
            variant="accent"
            loading={saving}
            style={{ flex: 1.2 }}
            onPress={handleSaveInvoice}
          />
        </View>
      </ScrollView>

      {/* Customer Picker Modal */}
      <Modal visible={custModal} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: c.text }]}>
                Select Customer
              </Text>
              <TouchableOpacity onPress={() => setCustModal(false)}>
                <Ionicons name="close" size={24} color={c.text} />
              </TouchableOpacity>
            </View>
            <TextInput
              value={custQuery}
              onChangeText={setCustQuery}
              placeholder="Search customer..."
              placeholderTextColor={c.textMuted}
              style={[
                styles.modalSearch,
                { backgroundColor: c.inputBg, color: c.text, borderColor: c.border },
              ]}
            />
            <FlatList
              data={filteredCustomers}
              keyExtractor={(item) => item.id}
              ListEmptyComponent={
                <Text style={{ color: c.textMuted, textAlign: 'center', padding: 20 }}>
                  No saved customers found.
                </Text>
              }
              renderItem={({ item }) => (
                <TouchableOpacity
                  onPress={() => selectCustomer(item)}
                  style={[styles.pickRow, { borderBottomColor: c.border }]}
                >
                  <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>
                    {item.name}
                  </Text>
                  <Text style={{ color: c.textSecondary, fontSize: 12.5 }}>
                    {item.phone ? `${item.phone} • ` : ''}{item.state} ({item.stateCode})
                    {item.gstin ? ` • ${item.gstin}` : ''}
                  </Text>
                </TouchableOpacity>
              )}
            />
          </View>
        </View>
      </Modal>

      {/* Catalog Product Picker Modal */}
      <Modal visible={prodModal} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: c.text }]}>
                Select Product from Catalog
              </Text>
              <TouchableOpacity onPress={() => setProdModal(false)}>
                <Ionicons name="close" size={24} color={c.text} />
              </TouchableOpacity>
            </View>
            <TextInput
              value={prodQuery}
              onChangeText={setProdQuery}
              placeholder="Search product name or HSN..."
              placeholderTextColor={c.textMuted}
              style={[
                styles.modalSearch,
                { backgroundColor: c.inputBg, color: c.text, borderColor: c.border },
              ]}
            />
            <FlatList
              data={filteredProducts}
              keyExtractor={(item) => item.id}
              ListEmptyComponent={
                <Text style={{ color: c.textMuted, textAlign: 'center', padding: 20 }}>
                  No saved products found. Use &quot;+ Custom&quot; to bill an item directly.
                </Text>
              }
              renderItem={({ item }) => (
                <TouchableOpacity
                  onPress={() => pickSavedProduct(item)}
                  style={[styles.pickRow, { borderBottomColor: c.border }]}
                >
                  <View style={styles.rowBetween}>
                    <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>
                      {item.name}
                    </Text>
                    <Text style={{ color: c.primary, fontWeight: '800' }}>
                      {formatINR(item.sellingPrice)}/{item.unit}
                    </Text>
                  </View>
                  <Text style={{ color: c.textSecondary, fontSize: 12 }}>
                    GST {item.gstRate}% ({item.taxMode}) &bull; Stock: {item.stockQuantity} {item.unit}
                  </Text>
                </TouchableOpacity>
              )}
            />
          </View>
        </View>
      </Modal>

      {/* Item Editor Modal */}
      <Modal visible={itemModal} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: c.surface, height: '86%' },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: c.text }]}>
                {editingIndex !== null ? 'Edit Line Item' : 'Add Line Item'}
              </Text>
              <TouchableOpacity onPress={() => setItemModal(false)}>
                <Ionicons name="close" size={24} color={c.text} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              <AppInput
                label="Product / Service Name & Description"
                required
                value={itemName}
                onChangeText={setItemName}
                placeholder="e.g. 12/18 Wall tiles"
                multiline
              />
              <View style={styles.row2}>
                <AppInput
                  label="HSN / SAC Code"
                  value={itemHsn}
                  onChangeText={setItemHsn}
                  keyboardType="number-pad"
                  containerStyle={{ flex: 1 }}
                />
                <AppInput
                  label="Unit"
                  value={itemUnit}
                  onChangeText={(t) => setItemUnit(t.toUpperCase())}
                  placeholder="PCS"
                  containerStyle={{ flex: 1 }}
                />
              </View>
              <View style={styles.chipsWrap}>
                {PRODUCT_UNITS.slice(0, 7).map((u) => (
                  <TouchableOpacity
                    key={u}
                    onPress={() => setItemUnit(u)}
                    style={[
                      styles.smallChip,
                      {
                        backgroundColor:
                          itemUnit === u ? c.primary : c.surfaceAlt,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: itemUnit === u ? '#FFFFFF' : c.textSecondary,
                        fontSize: 11.5,
                        fontWeight: '700',
                      }}
                    >
                      {u}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.row2}>
                <AppInput
                  label="Quantity"
                  required
                  value={itemQty}
                  onChangeText={setItemQty}
                  keyboardType="decimal-pad"
                  containerStyle={{ flex: 1 }}
                />
                <AppInput
                  label="Price / Unit (Rs.)"
                  required
                  value={itemPrice}
                  onChangeText={setItemPrice}
                  keyboardType="decimal-pad"
                  containerStyle={{ flex: 1 }}
                />
              </View>

              <View style={styles.row2}>
                <AppInput
                  label={`Discount (${itemDiscountType === 'percent' ? '%' : 'Rs.'})`}
                  value={itemDiscount}
                  onChangeText={setItemDiscount}
                  keyboardType="decimal-pad"
                  containerStyle={{ flex: 1 }}
                />
                <View style={{ flex: 1, justifyContent: 'center' }}>
                  <Text style={[styles.subLabel, { color: c.textSecondary }]}>
                    Discount Type
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {(['amount', 'percent'] as DiscountType[]).map((dt) => (
                      <TouchableOpacity
                        key={dt}
                        onPress={() => setItemDiscountType(dt)}
                        style={[
                          styles.smallChip,
                          {
                            flex: 1,
                            alignItems: 'center',
                            backgroundColor:
                              itemDiscountType === dt
                                ? c.primary
                                : c.surfaceAlt,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color:
                              itemDiscountType === dt ? '#FFFFFF' : c.text,
                            fontWeight: '700',
                          }}
                        >
                          {dt === 'amount' ? 'Rs.' : '%'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              </View>

              <Text style={[styles.subLabel, { color: c.textSecondary }]}>
                GST Rate (%)
              </Text>
              <View style={styles.chipsWrap}>
                {gstConfig.enabledRates.map((r) => (
                  <TouchableOpacity
                    key={r}
                    onPress={() => setItemGstRate(String(r))}
                    style={[
                      styles.modeChip,
                      {
                        backgroundColor:
                          Number(itemGstRate) === r ? c.primary : c.surfaceAlt,
                        borderColor:
                          Number(itemGstRate) === r ? c.primary : c.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: Number(itemGstRate) === r ? '#FFFFFF' : c.text,
                        fontWeight: '700',
                      }}
                    >
                      {r}%
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {gstConfig.allowCustomRates ? (
                <AppInput
                  label="Custom GST Rate (%)"
                  value={itemGstRate}
                  onChangeText={setItemGstRate}
                  keyboardType="decimal-pad"
                />
              ) : null}

              <Text style={[styles.subLabel, { color: c.textSecondary }]}>
                Price Tax Type
              </Text>
              <View style={[styles.row2, { marginBottom: 14 }]}>
                {(['exclusive', 'inclusive'] as TaxMode[]).map((tm) => (
                  <TouchableOpacity
                    key={tm}
                    onPress={() => setItemTaxMode(tm)}
                    style={[
                      styles.modeChip,
                      {
                        flex: 1,
                        alignItems: 'center',
                        backgroundColor:
                          itemTaxMode === tm ? c.accent : c.surfaceAlt,
                        borderColor:
                          itemTaxMode === tm ? c.accent : c.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: itemTaxMode === tm ? '#FFFFFF' : c.text,
                        fontWeight: '700',
                        textTransform: 'capitalize',
                      }}
                    >
                      Tax {tm}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <AppButton
                title={editingIndex !== null ? 'Update Item' : 'Add to Invoice'}
                variant="accent"
                onPress={saveLineItem}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Pre-Generation Preview Modal */}
      <Modal visible={previewModal} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: c.surface, height: '88%' },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: c.text }]}>
                Invoice Preview (Draft)
              </Text>
              <TouchableOpacity onPress={() => setPreviewModal(false)}>
                <Ionicons name="close" size={24} color={c.text} />
              </TouchableOpacity>
            </View>
            <ScrollView>
              <View style={[styles.previewHeader, { backgroundColor: c.primary }]}>
                <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '800' }}>
                  {activeBusiness?.businessName}
                </Text>
                <Text style={{ color: '#CBD5E1', fontSize: 12 }}>
                  GSTIN: {activeBusiness?.gstin || 'Unregistered'} &bull;{' '}
                  {activeBusiness?.state} ({activeBusiness?.stateCode})
                </Text>
              </View>

              <View style={[styles.previewBox, { borderColor: c.border }]}>
                <Text style={{ fontWeight: '700', color: c.text }}>
                  Invoice: {invoiceNumber} | Date: {formatDisplayDate(invoiceDate)}
                </Text>
                <Text style={{ color: c.textSecondary, marginTop: 4 }}>
                  Bill To: {customerName} {customerGstin ? `(${customerGstin})` : ''}
                </Text>
                <Text style={{ color: c.textMuted, fontSize: 12 }}>
                  Place of Supply: {placeOfSupply} ({placeOfSupplyCode}) &bull;{' '}
                  {calc.supplyType === 'intra_state' ? 'CGST + SGST' : 'IGST'}
                </Text>
                {deliveryMode || vehicleNumber || ewayBillNumber ? (
                  <Text style={{ color: c.textSecondary, fontSize: 12, marginTop: 2 }}>
                    {deliveryMode ? `Delivery: ${deliveryMode}` : ''}
                    {vehicleNumber ? ` | Vehicle: ${vehicleNumber}` : ''}
                    {ewayBillNumber ? ` | E-Way Bill: ${ewayBillNumber}` : ''}
                  </Text>
                ) : null}
              </View>

              {calc.lines.map((l, idx) => (
                <View
                  key={idx}
                  style={[styles.previewItem, { borderBottomColor: c.border }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text, fontWeight: '700' }}>
                      {l.productName}
                    </Text>
                    <Text style={{ color: c.textMuted, fontSize: 12 }}>
                      {l.quantity} {l.unit} x {formatINR(l.unitPrice)} | GST {l.gstRate}%
                    </Text>
                  </View>
                  <Text style={{ color: c.text, fontWeight: '700' }}>
                    {formatINR(l.lineTotal)}
                  </Text>
                </View>
              ))}

              <View style={{ paddingVertical: 10 }}>
                <View style={styles.totLine}>
                  <Text style={{ color: c.textSecondary }}>Taxable Value</Text>
                  <Text style={{ color: c.text }}>{formatINR(calc.taxableValue)}</Text>
                </View>
                {calc.supplyType === 'intra_state' ? (
                  <>
                    <View style={styles.totLine}>
                      <Text style={{ color: c.textSecondary }}>CGST</Text>
                      <Text style={{ color: c.text }}>{formatINR(calc.cgstTotal)}</Text>
                    </View>
                    <View style={styles.totLine}>
                      <Text style={{ color: c.textSecondary }}>SGST</Text>
                      <Text style={{ color: c.text }}>{formatINR(calc.sgstTotal)}</Text>
                    </View>
                  </>
                ) : (
                  <View style={styles.totLine}>
                    <Text style={{ color: c.textSecondary }}>IGST</Text>
                    <Text style={{ color: c.text }}>{formatINR(calc.igstTotal)}</Text>
                  </View>
                )}
                <View style={[styles.grandRow, { borderTopColor: c.border }]}>
                  <Text style={[styles.grandLabel, { color: c.primary }]}>
                    Payable Total
                  </Text>
                  <Text style={[styles.grandVal, { color: c.primary }]}>
                    {formatINR(calc.finalAmount)}
                  </Text>
                </View>
                <Text style={{ color: c.textMuted, fontSize: 11.5 }}>
                  {amountInWordsINR(calc.finalAmount)}
                </Text>
                {businessSettings?.bankName ? (
                  <Text style={{ color: c.textSecondary, fontSize: 11.5, marginTop: 6 }}>
                    Bank: {businessSettings.bankName} | A/C: {businessSettings.accountNumber}
                  </Text>
                ) : null}
              </View>
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 10, paddingTop: 10 }}>
              <AppButton
                title="Back to Edit"
                variant="outline"
                style={{ flex: 1 }}
                onPress={() => setPreviewModal(false)}
              />
              <AppButton
                title="Confirm & Save"
                variant="accent"
                loading={saving}
                style={{ flex: 1 }}
                onPress={handleSaveInvoice}
              />
            </View>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  scroll: { padding: 14, paddingBottom: 34 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  row2: { flexDirection: 'row', gap: 10 },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 15.5, fontWeight: '800' },
  subLabel: { fontSize: 13, fontWeight: '600', marginBottom: 6 },
  pickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  modeChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  smallChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
  },
  itemBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
  },
  totLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  grandRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 8,
    marginTop: 6,
    borderTopWidth: 1,
  },
  grandLabel: { fontSize: 16, fontWeight: '800' },
  grandVal: { fontSize: 17, fontWeight: '800' },
  actionFooter: { flexDirection: 'row', gap: 10, marginTop: 4 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    height: '78%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  modalSearch: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 10,
  },
  pickRow: {
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  previewHeader: {
    padding: 12,
    borderRadius: 10,
    marginBottom: 10,
  },
  previewBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  previewItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  fetchGstBtn: {
    height: 46,
    paddingHorizontal: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  gstInfoBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 9,
    borderRadius: 8,
    marginBottom: 10,
  },
  consigneeToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  consigneeBox: {
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
});
