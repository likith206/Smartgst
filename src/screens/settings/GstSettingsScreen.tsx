import React, { useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { AppButton, AppCard, AppInput } from '../../components/CommonUI';
import { updateGstSettings } from '../../db/repositories/businessRepository';
import {
  GSTIN_API_KEY_STORAGE,
  GSTIN_PROVIDER_STORAGE,
  GstinApiProvider,
} from '../../services/gstLookupService';
import {
  deleteSecureItem,
  getMigratedSecureSecret,
  setSecureItem,
} from '../../services/secureSession';
import { TaxMode } from '../../types/models';
import { MainStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<MainStackParamList, 'GstSettings'>;

const ALL_SLABS = [0, 3, 5, 12, 18, 28];

export const GstSettingsScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useTheme();
  const { activeBusiness, gstSettings, refreshBusinessData } = useApp();
  const c = theme.colors;

  const [enabledRates, setEnabledRates] = useState<number[]>(
    gstSettings?.enabledRates ?? [0, 5, 12, 18, 28]
  );
  const [allowCustomRates, setAllowCustomRates] = useState(
    gstSettings?.allowCustomRates ?? true
  );
  const [maxCustomRate, setMaxCustomRate] = useState(
    String(gstSettings?.maxCustomRate ?? 100)
  );
  const [defaultTaxMode, setDefaultTaxMode] = useState<TaxMode>(
    gstSettings?.defaultTaxMode ?? 'exclusive'
  );
  const [enableRoundOff, setEnableRoundOff] = useState(
    gstSettings?.enableRoundOff ?? true
  );
  const [gstinApiKey, setGstinApiKey] = useState('');
  const [gstinProvider, setGstinProvider] =
    useState<GstinApiProvider>('gstinapi');

  useEffect(() => {
    Promise.all([
      getMigratedSecureSecret(GSTIN_API_KEY_STORAGE),
      AsyncStorage.getItem(GSTIN_PROVIDER_STORAGE),
    ]).then(([k, p]) => {
      if (k) setGstinApiKey(k);
      if (p === 'gstinapi' || p === 'gstincheck' || p === 'custom') {
        setGstinProvider(p);
      }
    });
  }, []);

  const toggleRate = (rate: number) => {
    setEnabledRates((prev) => {
      if (prev.includes(rate)) {
        if (prev.length === 1) return prev;
        return prev.filter((r) => r !== rate);
      }
      return [...prev, rate].sort((a, b) => a - b);
    });
  };

  const handleSave = async () => {
    if (!activeBusiness) return;
    const maxNum = Number(maxCustomRate);
    if (Number.isNaN(maxNum) || maxNum <= 0 || maxNum > 100) {
      Alert.alert('Validation', 'Maximum GST rate must be between 1 and 100%.');
      return;
    }
    await updateGstSettings(activeBusiness.id, {
      enabledRates,
      allowCustomRates,
      maxCustomRate: maxNum,
      defaultTaxMode,
      enableRoundOff,
    });
    const trimmedKey = gstinApiKey.trim();
    if (trimmedKey) {
      await setSecureItem(GSTIN_API_KEY_STORAGE, trimmedKey);
    } else {
      await deleteSecureItem(GSTIN_API_KEY_STORAGE);
    }
    await AsyncStorage.setItem(GSTIN_PROVIDER_STORAGE, gstinProvider);
    await refreshBusinessData();
    Alert.alert('Saved', 'GST configuration updated.');
    navigation.goBack();
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={styles.scroll}
    >
      <AppCard>
        <Text style={[styles.secTitle, { color: c.primary }]}>
          Enabled GST Slabs
        </Text>
        <View style={styles.chipsWrap}>
          {ALL_SLABS.map((r) => {
            const active = enabledRates.includes(r);
            return (
              <TouchableOpacity
                key={r}
                onPress={() => toggleRate(r)}
                style={[
                  styles.chip,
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

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.text, fontWeight: '700' }}>
              Allow Custom GST Rates
            </Text>
            <Text style={{ color: c.textMuted, fontSize: 12 }}>
              Permit entering non-standard rates like 1.5% or 7.5%
            </Text>
          </View>
          <Switch value={allowCustomRates} onValueChange={setAllowCustomRates} />
        </View>

        <AppInput
          label="Maximum Allowed Custom GST Rate (%)"
          value={maxCustomRate}
          onChangeText={setMaxCustomRate}
          keyboardType="decimal-pad"
        />

        <Text style={{ color: c.textSecondary, fontWeight: '600', marginBottom: 6 }}>
          Default Pricing Mode
        </Text>
        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
          {(['exclusive', 'inclusive'] as TaxMode[]).map((mode) => (
            <TouchableOpacity
              key={mode}
              onPress={() => setDefaultTaxMode(mode)}
              style={[
                styles.modeBtn,
                {
                  backgroundColor:
                    defaultTaxMode === mode ? c.accent : c.surfaceAlt,
                  borderColor:
                    defaultTaxMode === mode ? c.accent : c.border,
                },
              ]}
            >
              <Text
                style={{
                  color: defaultTaxMode === mode ? '#FFFFFF' : c.text,
                  fontWeight: '700',
                  textTransform: 'capitalize',
                }}
              >
                Tax {mode}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.text, fontWeight: '700' }}>
              Auto Round-Off Payable Amount
            </Text>
            <Text style={{ color: c.textMuted, fontSize: 12 }}>
              Round final invoice total to nearest rupee
            </Text>
          </View>
          <Switch value={enableRoundOff} onValueChange={setEnableRoundOff} />
        </View>
      </AppCard>

      <AppCard>
        <Text style={[styles.secTitle, { color: c.primary }]}>
          Company GSTIN Auto-Fill (Optional)
        </Text>
        <Text style={{ color: c.textMuted, fontSize: 12, marginBottom: 10 }}>
          Saved customers & past invoices auto-fill offline automatically. To auto-fill brand-new GSTINs with live company name & address, enter a free API key (e.g. gstinapi.in or gstincheck.co.in).
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
          {(
            [
              { key: 'gstinapi', label: 'GSTINAPI.in' },
              { key: 'gstincheck', label: 'GSTINCheck' },
            ] as const
          ).map((p) => (
            <TouchableOpacity
              key={p.key}
              onPress={() => setGstinProvider(p.key)}
              style={[
                styles.modeBtn,
                {
                  backgroundColor:
                    gstinProvider === p.key ? c.primary : c.surfaceAlt,
                  borderColor:
                    gstinProvider === p.key ? c.primary : c.border,
                },
              ]}
            >
              <Text
                style={{
                  color: gstinProvider === p.key ? '#FFFFFF' : c.text,
                  fontWeight: '700',
                  fontSize: 12.5,
                }}
              >
                {p.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <AppInput
          label="GSTIN API Key"
          value={gstinApiKey}
          onChangeText={setGstinApiKey}
          placeholder="Paste your API key here"
          autoCapitalize="none"
          autoCorrect={false}
        />
      </AppCard>

      <AppButton
        title="Save GST Settings"
        variant="accent"
        onPress={handleSave}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: { padding: 14, paddingBottom: 30 },
  secTitle: { fontSize: 15.5, fontWeight: '800', marginBottom: 10 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
});
