import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { WebAlert as Alert } from '../../utils/webAlert';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { AppButton, AppCard, AppInput, StatusBadge } from '../../components/CommonUI';
import {
  deleteProduct,
  getInventoryTransactions,
  getProductById,
  recordProductReturn,
} from '../../db/repositories/productRepository';
import { InventoryTransaction, Product } from '../../types/models';
import { formatINR } from '../../utils/numberToWords';
import { formatDisplayDate } from '../../utils/dateUtils';
import { MainStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<MainStackParamList, 'ProductDetail'>;

export const ProductDetailScreen: React.FC<Props> = ({ navigation, route }) => {
  const { theme } = useTheme();
  const { activeBusiness, dataRevision, notifyDataChanged } = useApp();
  const c = theme.colors;
  const { productId } = route.params;

  const [product, setProduct] = useState<Product | null>(null);
  const [txs, setTxs] = useState<InventoryTransaction[]>([]);
  const [returnQty, setReturnQty] = useState('');

  useEffect(() => {
    let active = true;
    if (!activeBusiness) return;
    Promise.all([
      getProductById(activeBusiness.id, productId),
      getInventoryTransactions(activeBusiness.id, productId),
    ]).then(([p, hist]) => {
      if (!active) return;
      setProduct(p);
      setTxs(hist);
    });
    return () => {
      active = false;
    };
  }, [activeBusiness, productId, dataRevision]);

  const handleReturnStock = async () => {
    if (!activeBusiness || !product) return;
    const qty = Number(returnQty);
    if (!qty || qty <= 0) {
      Alert.alert('Invalid Quantity', 'Enter a return quantity greater than 0.');
      return;
    }
    try {
      await recordProductReturn(activeBusiness.id, product.id, qty);
      setReturnQty('');
      notifyDataChanged();
      Alert.alert('Stock Restored', `Added ${qty} ${product.unit} back to stock.`);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not process return.');
    }
  };

  const handleDelete = () => {
    if (!activeBusiness) return;
    Alert.alert('Delete Product', 'Remove this product from catalog?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteProduct(activeBusiness.id, productId);
          notifyDataChanged();
          navigation.goBack();
        },
      },
    ]);
  };

  if (!product) {
    return (
      <View style={[styles.center, { backgroundColor: c.background }]}>
        <Text style={{ color: c.textMuted }}>Loading product...</Text>
      </View>
    );
  }

  const isLow = product.stockQuantity <= product.lowStockThreshold;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={styles.scroll}
    >
      <AppCard>
        <View style={styles.topRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, { color: c.text }]}>{product.name}</Text>
            <Text style={{ color: c.textSecondary, marginTop: 2 }}>
              HSN/SAC: {product.hsnCode || '-'} &bull; Code: {product.productCode || '-'}
            </Text>
          </View>
          <StatusBadge
            label={isLow ? 'Low Stock' : 'In Stock'}
            tone={isLow ? 'warning' : 'success'}
          />
        </View>

        <View style={styles.grid}>
          <View style={styles.kv}>
            <Text style={{ color: c.textMuted, fontSize: 12 }}>Selling Price</Text>
            <Text style={{ color: c.primary, fontWeight: '800', fontSize: 16 }}>
              {formatINR(product.sellingPrice)}
            </Text>
          </View>
          <View style={styles.kv}>
            <Text style={{ color: c.textMuted, fontSize: 12 }}>GST Rate</Text>
            <Text style={{ color: c.text, fontWeight: '700', fontSize: 16 }}>
              {product.gstRate}% ({product.taxMode})
            </Text>
          </View>
          <View style={styles.kv}>
            <Text style={{ color: c.textMuted, fontSize: 12 }}>Available Stock</Text>
            <Text style={{ color: isLow ? c.warning : c.success, fontWeight: '800', fontSize: 16 }}>
              {product.stockQuantity} {product.unit}
            </Text>
          </View>
        </View>

        <View style={styles.btnRow}>
          <AppButton
            title="Edit Product"
            icon="create-outline"
            variant="outline"
            compact
            style={{ flex: 1 }}
            onPress={() =>
              navigation.navigate('ProductForm', { productId: product.id })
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

      <AppCard>
        <Text style={[styles.secTitle, { color: c.text }]}>
          Sales Return / Stock Restock
        </Text>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
          <AppInput
            label={`Return Quantity (${product.unit})`}
            value={returnQty}
            onChangeText={setReturnQty}
            keyboardType="decimal-pad"
            placeholder="0"
            containerStyle={{ flex: 1, marginBottom: 0 }}
          />
          <AppButton
            title="Add Return"
            variant="accent"
            compact
            onPress={handleReturnStock}
          />
        </View>
      </AppCard>

      <Text style={[styles.secTitle, { color: c.text, marginTop: 4 }]}>
        Inventory Ledger ({txs.length})
      </Text>
      {txs.length === 0 ? (
        <AppCard>
          <Text style={{ color: c.textMuted, textAlign: 'center' }}>
            No stock movements yet
          </Text>
        </AppCard>
      ) : (
        txs.map((tx) => (
          <AppCard key={tx.id}>
            <View style={styles.txRow}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontWeight: '700', textTransform: 'capitalize' }}>
                  {tx.transactionType.replace('_', ' ')}
                </Text>
                <Text style={{ color: c.textMuted, fontSize: 12 }}>
                  {formatDisplayDate(tx.createdAt)} &bull; {tx.notes}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text
                  style={{
                    color: tx.quantityChange >= 0 ? c.success : c.danger,
                    fontWeight: '800',
                  }}
                >
                  {tx.quantityChange >= 0 ? `+${tx.quantityChange}` : tx.quantityChange} {product.unit}
                </Text>
                <Text style={{ color: c.textMuted, fontSize: 11.5 }}>
                  Bal: {tx.balanceAfter} {product.unit}
                </Text>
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
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  name: { fontSize: 19, fontWeight: '800' },
  grid: { flexDirection: 'row', marginTop: 14, gap: 10 },
  kv: { flex: 1 },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  secTitle: { fontSize: 15.5, fontWeight: '800', marginBottom: 8 },
  txRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
