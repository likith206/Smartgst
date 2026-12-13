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
import { listProducts } from '../../db/repositories/productRepository';
import { Product } from '../../types/models';
import { formatINR } from '../../utils/numberToWords';
import { MainStackParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<MainStackParamList>;

export const ProductsScreen: React.FC = () => {
  const { theme } = useTheme();
  const { activeBusiness, dataRevision } = useApp();
  const navigation = useNavigation<Nav>();
  const c = theme.colors;

  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);

  useEffect(() => {
    let active = true;
    if (!activeBusiness) return;
    listProducts(activeBusiness.id, search, lowStockOnly).then((rows) => {
      if (active) setProducts(rows);
    });
    return () => {
      active = false;
    };
  }, [activeBusiness, search, lowStockOnly, dataRevision]);

  const lowCount = products.filter(
    (p) => p.stockQuantity <= p.lowStockThreshold
  ).length;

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
        <Text style={[styles.title, { color: c.text }]}>
          Products & Stock
        </Text>
        <TouchableOpacity
          onPress={() => navigation.navigate('ProductForm')}
          style={[styles.addBtn, { backgroundColor: c.accent }]}
        >
          <Ionicons name="add" size={20} color="#FFFFFF" />
          <Text style={styles.addBtnText}>Add</Text>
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
            placeholder="Search by product name, code, or HSN..."
            placeholderTextColor={c.textMuted}
            style={[styles.searchInput, { color: c.text }]}
          />
        </View>

        <View style={styles.filterRow}>
          <TouchableOpacity
            onPress={() => setLowStockOnly(false)}
            style={[
              styles.chip,
              {
                backgroundColor: !lowStockOnly ? c.primary : c.surface,
                borderColor: c.border,
              },
            ]}
          >
            <Text
              style={{
                color: !lowStockOnly ? '#FFFFFF' : c.textSecondary,
                fontWeight: '700',
                fontSize: 12.5,
              }}
            >
              All Items
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setLowStockOnly(true)}
            style={[
              styles.chip,
              {
                backgroundColor: lowStockOnly ? c.warning : c.surface,
                borderColor: c.border,
              },
            ]}
          >
            <Text
              style={{
                color: lowStockOnly ? '#FFFFFF' : c.warning,
                fontWeight: '700',
                fontSize: 12.5,
              }}
            >
              Low Stock ({lowCount})
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        data={products}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <EmptyState
            icon="cube-outline"
            title="No Products Yet"
            subtitle="Add your products or services with HSN/SAC codes and GST rates for 1-tap billing."
            actionTitle="Add Product"
            onAction={() => navigation.navigate('ProductForm')}
          />
        }
        renderItem={({ item }) => {
          const isLow = item.stockQuantity <= item.lowStockThreshold;
          return (
            <AppCard
              onPress={() =>
                navigation.navigate('ProductDetail', { productId: item.id })
              }
            >
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.name, { color: c.text }]}>
                    {item.name}
                  </Text>
                  <Text style={{ color: c.textSecondary, fontSize: 12.5 }}>
                    HSN: {item.hsnCode || '-'} &bull; GST: {item.gstRate}% ({item.taxMode})
                  </Text>
                  {item.productCode ? (
                    <Text style={{ color: c.textMuted, fontSize: 11.5 }}>
                      Code: {item.productCode}
                    </Text>
                  ) : null}
                </View>

                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={[styles.price, { color: c.primary }]}>
                    {formatINR(item.sellingPrice)}/{item.unit}
                  </Text>
                  <StatusBadge
                    label={`Stock: ${item.stockQuantity} ${item.unit}`}
                    tone={isLow ? 'warning' : 'success'}
                  />
                </View>
              </View>
            </AppCard>
          );
        }}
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
  filterRow: { flexDirection: 'row', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
    borderWidth: 1,
  },
  list: { padding: 12, paddingBottom: 28 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  name: { fontSize: 16, fontWeight: '700', marginBottom: 2 },
  price: { fontSize: 15, fontWeight: '800' },
});
