import React, { useState } from 'react';
import {
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { AppButton, AppCard, AppInput } from '../../components/CommonUI';
import {
  updateBusiness,
  updateBusinessSettings,
} from '../../db/repositories/businessRepository';
import { InvoiceTemplateType } from '../../types/models';
import { MainStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<MainStackParamList, 'InvoiceSettings'>;

export const InvoiceSettingsScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useTheme();
  const { user, activeBusiness, businessSettings, refreshBusinessData } = useApp();
  const c = theme.colors;

  const [prefix, setPrefix] = useState(activeBusiness?.invoicePrefix || 'INV');
  const [nextNum, setNextNum] = useState(
    String(activeBusiness?.nextInvoiceNumber || 1)
  );
  const [template, setTemplate] = useState<InvoiceTemplateType>(
    businessSettings?.invoiceTemplate ?? 'classic'
  );
  const [bankName, setBankName] = useState(businessSettings?.bankName || '');
  const [accountNumber, setAccountNumber] = useState(
    businessSettings?.accountNumber || ''
  );
  const [ifscCode, setIfscCode] = useState(businessSettings?.ifscCode || '');
  const [upiId, setUpiId] = useState(businessSettings?.upiId || '');
  const [paymentTerms, setPaymentTerms] = useState(
    businessSettings?.defaultPaymentTerms || 'Due on receipt'
  );
  const [terms, setTerms] = useState(
    businessSettings?.termsAndConditions || ''
  );
  const [signatureUri, setSignatureUri] = useState<string | null>(
    activeBusiness?.signatureUri ?? null
  );

  const pickSignature = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Required', 'Allow photo access to upload signature.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.7,
    });
    if (!res.canceled && res.assets[0]?.uri) {
      setSignatureUri(res.assets[0].uri);
    }
  };

  const handleSave = async () => {
    if (!activeBusiness || !user) return;
    const nextInt = parseInt(nextNum, 10);
    if (!prefix.trim()) {
      Alert.alert('Validation', 'Invoice prefix is required.');
      return;
    }
    if (Number.isNaN(nextInt) || nextInt < 1) {
      Alert.alert('Validation', 'Next invoice number must be >= 1.');
      return;
    }
    const cleanIfsc = ifscCode.trim().toUpperCase();
    if (cleanIfsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
      Alert.alert('Validation', 'Enter a valid 11-character IFSC code (e.g. SBIN0001234).');
      return;
    }
    const cleanUpi = upiId.trim();
    if (cleanUpi && !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(cleanUpi)) {
      Alert.alert('Validation', 'Enter a valid UPI ID (e.g. shop@upi).');
      return;
    }

    await updateBusiness(user.id, activeBusiness.id, {
      invoicePrefix: prefix,
      nextInvoiceNumber: nextInt,
      signatureUri,
    });

    await updateBusinessSettings(activeBusiness.id, {
      invoiceTemplate: template,
      bankName,
      accountNumber,
      ifscCode,
      upiId,
      defaultPaymentTerms: paymentTerms,
      termsAndConditions: terms,
    });

    await refreshBusinessData();
    Alert.alert('Saved', 'Invoice & bank settings updated.');
    navigation.goBack();
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={styles.scroll}
    >
      <AppCard>
        <Text style={[styles.secTitle, { color: c.primary }]}>
          Invoice Numbering & Template
        </Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <AppInput
            label="Invoice Prefix"
            value={prefix}
            onChangeText={(t) => setPrefix(t.toUpperCase())}
            containerStyle={{ flex: 1 }}
          />
          <AppInput
            label="Next Number"
            value={nextNum}
            onChangeText={setNextNum}
            keyboardType="number-pad"
            containerStyle={{ flex: 1 }}
          />
        </View>

        <Text style={{ color: c.textSecondary, fontWeight: '600', marginBottom: 6 }}>
          Default PDF Template
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(['classic', 'standard', 'modern', 'compact'] as InvoiceTemplateType[]).map(
            (tpl) => (
              <TouchableOpacity
                key={tpl}
                onPress={() => setTemplate(tpl)}
                style={[
                  styles.tplBtn,
                  {
                    backgroundColor:
                      template === tpl ? c.primary : c.surfaceAlt,
                    borderColor: template === tpl ? c.primary : c.border,
                  },
                ]}
              >
                <Text
                  style={{
                    color: template === tpl ? '#FFFFFF' : c.text,
                    fontWeight: '700',
                    textTransform: 'capitalize',
                  }}
                >
                  {tpl}
                </Text>
              </TouchableOpacity>
            )
          )}
        </View>
      </AppCard>

      <AppCard>
        <Text style={[styles.secTitle, { color: c.primary }]}>
          Bank & UPI Details (Optional on PDF)
        </Text>
        <AppInput
          label="Bank Name"
          value={bankName}
          onChangeText={setBankName}
          placeholder="e.g. State Bank of India"
        />
        <AppInput
          label="Account Number"
          value={accountNumber}
          onChangeText={setAccountNumber}
          keyboardType="number-pad"
        />
        <AppInput
          label="IFSC Code"
          value={ifscCode}
          onChangeText={(t) => setIfscCode(t.toUpperCase())}
          autoCapitalize="characters"
        />
        <AppInput
          label="UPI ID"
          value={upiId}
          onChangeText={setUpiId}
          placeholder="shop@upi"
          autoCapitalize="none"
        />
      </AppCard>

      <AppCard>
        <Text style={[styles.secTitle, { color: c.primary }]}>
          Authorized Signature & Terms
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          {signatureUri ? (
            <Image source={{ uri: signatureUri }} style={styles.sigPreview} />
          ) : null}
          <AppButton
            title={signatureUri ? 'Change Signature' : 'Upload Signature'}
            icon="create-outline"
            variant="outline"
            compact
            style={{ flex: 1 }}
            onPress={pickSignature}
          />
        </View>
        <AppInput
          label="Default Payment Terms"
          value={paymentTerms}
          onChangeText={setPaymentTerms}
        />
        <AppInput
          label="Terms & Conditions"
          value={terms}
          onChangeText={setTerms}
          multiline
        />
      </AppCard>

      <AppButton
        title="Save Invoice Settings"
        variant="accent"
        onPress={handleSave}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: { padding: 14, paddingBottom: 32 },
  secTitle: { fontSize: 15.5, fontWeight: '800', marginBottom: 10 },
  tplBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  sigPreview: {
    width: 110,
    height: 48,
    resizeMode: 'contain',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
  },
});
