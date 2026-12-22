import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { WebAlert as Alert } from '../../utils/webAlert';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { AppButton, AppCard, AppInput } from '../../components/CommonUI';
import {
  createProduct,
  getProductById,
  updateProduct,
} from '../../db/repositories/productRepository';
import { PRODUCT_UNITS } from '../../constants/indianStates';
import { validateGstRate } from '../../utils/gstCalculator';
import { validateHsnSac } from '../../utils/validators';
import { TaxMode } from '../../types/models';
import { MainStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<MainStackParamList, 'ProductForm'>;

export const ProductFormScreen: React.FC<Props> = ({ navigation, route }) => {
  const { theme } = useTheme();
  const { activeBusiness, gstSettings, notifyDataChanged } = useApp();
  const c = theme.colors;
  const productId = route.params?.productId;

  const [name, setName] = useState('');
  const [productCode, setProductCode] = useState('');
  const [hsnCode, setHsnCode] = useState('');
  const [gstRate, setGstRate] = useState('18');
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('');
  const [stockQuantity, setStockQuantity] = useState('0');
  const [lowStockThreshold, setLowStockThreshold] = useState('5');
  const [unit, setUnit] = useState('PCS');
  const [taxMode, setTaxMode] = useState<TaxMode>(
    gstSettings?.defaultTaxMode ?? 'exclusive'
  );
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    navigation.setOptions({
      title: productId ? 'Edit Product' : 'Add Product',
    });
    if (productId && activeBusiness) {
      getProductById(activeBusiness.id, productId).then((prod) => {
        if (prod) {
          setName(prod.name);
          setProductCode(prod.productCode);
          setHsnCode(prod.hsnCode);
          setGstRate(String(prod.gstRate));
          setPurchasePrice(String(prod.purchasePrice));
          setSellingPrice(String(prod.sellingPrice));
          setStockQuantity(String(prod.stockQuantity));
          setLowStockThreshold(String(prod.lowStockThreshold));
          setUnit(prod.unit);
          setTaxMode(prod.taxMode);
        }
      });
    }
  }, [productId, activeBusiness, navigation]);

  const enabledRates = gstSettings?.enabledRates ?? [0, 5, 12, 18, 28];

  const handleSave = async () => {
    if (!activeBusiness) return;
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = 'Product name is required.';

    const hsnCheck = validateHsnSac(hsnCode, false);
    if (!hsnCheck.valid) nextErrors.hsnCode = hsnCheck.error!;

    const rateNum = Number(gstRate);
    const rateCheck = validateGstRate(rateNum, {
      enabledRates,
      allowCustomRates: gstSettings?.allowCustomRates ?? true,
      maxCustomRate: gstSettings?.maxCustomRate ?? 100,
      defaultTaxMode: gstSettings?.defaultTaxMode ?? 'exclusive',
      enableRoundOff: gstSettings?.enableRoundOff ?? true,
    });
    if (gstRate === '' || Number.isNaN(rateNum) || !rateCheck.valid) {
      nextErrors.gstRate = rateCheck.error || 'Enter a valid GST rate.';
    }

    const sellNum = Number(sellingPrice);
    if (sellingPrice === '' || Number.isNaN(sellNum) || sellNum < 0) {
      nextErrors.sellingPrice = 'Enter a valid selling price.';
    }

    const stockNum = Number(stockQuantity);
    if (Number.isNaN(stockNum) || stockNum < 0) {
      nextErrors.stockQuantity = 'Stock cannot be negative.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setLoading(true);
    try {
      const payload = {
        name,
        productCode,
        hsnCode,
        gstRate: rateNum,
        purchasePrice: Number(purchasePrice) || 0,
        sellingPrice: sellNum,
        stockQuantity: stockNum,
        lowStockThreshold: Number(lowStockThreshold) || 5,
        unit,
        taxMode,
      };
      if (productId) {
        await updateProduct(activeBusiness.id, productId, payload);
      } else {
        await createProduct(activeBusiness.id, payload);
      }
      notifyDataChanged();
      navigation.goBack();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save product.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: c.background }}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <AppCard>
          <AppInput
            label="Product / Service Name"
            required
            value={name}
            onChangeText={setName}
            placeholder="e.g. Asian Paints Apex 10L"
            error={errors.name}
          />
          <View style={styles.row2}>
            <AppInput
              label="Product Code / SKU"
              value={productCode}
              onChangeText={(t) => setProductCode(t.toUpperCase())}
              placeholder="e.g. AP-10L"
              containerStyle={{ flex: 1 }}
            />
            <AppInput
              label="HSN / SAC Code"
              value={hsnCode}
              onChangeText={setHsnCode}
              placeholder="e.g. 3209"
              keyboardType="number-pad"
              maxLength={8}
              error={errors.hsnCode}
              containerStyle={{ flex: 1 }}
            />
          </View>

          <Text style={[styles.label, { color: c.textSecondary }]}>
            GST Rate (%) *
          </Text>
          <View style={styles.chipsWrap}>
            {enabledRates.map((r) => {
              const active = Number(gstRate) === r;
              return (
                <TouchableOpacity
                  key={r}
                  onPress={() => setGstRate(String(r))}
                  style={[
                    styles.rateChip,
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
                    }}
                  >
                    {r}%
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {gstSettings?.allowCustomRates !== false ? (
            <AppInput
              label="Or Custom GST Rate (%)"
              value={gstRate}
              onChangeText={setGstRate}
              keyboardType="decimal-pad"
              placeholder="e.g. 3 or 18"
              error={errors.gstRate}
            />
          ) : null}

          <Text style={[styles.label, { color: c.textSecondary }]}>
            Pricing Tax Mode
          </Text>
          <View style={[styles.row2, { marginBottom: 12 }]}>
            {(['exclusive', 'inclusive'] as TaxMode[]).map((mode) => (
              <TouchableOpacity
                key={mode}
                onPress={() => setTaxMode(mode)}
                style={[
                  styles.modeBtn,
                  {
                    backgroundColor:
                      taxMode === mode ? c.primaryLight : c.surfaceAlt,
                    borderColor: taxMode === mode ? c.primary : c.border,
                  },
                ]}
              >
                <Text
                  style={{
                    color: taxMode === mode ? c.primary : c.textSecondary,
                    fontWeight: '700',
                    textTransform: 'capitalize',
                  }}
                >
                  Tax {mode}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.row2}>
            <AppInput
              label="Purchase Price (Rs.)"
              value={purchasePrice}
              onChangeText={setPurchasePrice}
              keyboardType="decimal-pad"
              containerStyle={{ flex: 1 }}
            />
            <AppInput
              label="Selling Price (Rs.)"
              required
              value={sellingPrice}
              onChangeText={setSellingPrice}
              keyboardType="decimal-pad"
              error={errors.sellingPrice}
              containerStyle={{ flex: 1 }}
            />
          </View>

          <View style={styles.row2}>
            <AppInput
              label="Available Stock"
              value={stockQuantity}
              onChangeText={setStockQuantity}
              keyboardType="decimal-pad"
              error={errors.stockQuantity}
              containerStyle={{ flex: 1 }}
            />
            <AppInput
              label="Low-Stock Alert At"
              value={lowStockThreshold}
              onChangeText={setLowStockThreshold}
              keyboardType="decimal-pad"
              containerStyle={{ flex: 1 }}
            />
          </View>

          <Text style={[styles.label, { color: c.textSecondary }]}>
            Unit of Measurement
          </Text>
          <View style={styles.chipsWrap}>
            {PRODUCT_UNITS.slice(0, 12).map((u) => {
              const active = unit === u;
              return (
                <TouchableOpacity
                  key={u}
                  onPress={() => setUnit(u)}
                  style={[
                    styles.rateChip,
                    {
                      backgroundColor: active ? c.accent : c.surfaceAlt,
                      borderColor: active ? c.accent : c.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? '#FFFFFF' : c.text,
                      fontWeight: '700',
                      fontSize: 12.5,
                    }}
                  >
                    {u}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </AppCard>

        <AppButton
          title={productId ? 'Update Product' : 'Save Product'}
          icon="checkmark-circle-outline"
          variant="accent"
          loading={loading}
          onPress={handleSave}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  scroll: { padding: 14, paddingBottom: 32 },
  row2: { flexDirection: 'row', gap: 10 },
  label: { fontSize: 13, fontWeight: '600', marginBottom: 6 },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  rateChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
  },
});
