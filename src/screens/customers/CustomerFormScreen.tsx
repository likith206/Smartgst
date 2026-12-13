import React, { useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import {
  AppButton,
  AppCard,
  AppInput,
  StatePickerField,
} from '../../components/CommonUI';
import { AddressAutocompleteField } from '../../components/AddressAutocompleteField';
import {
  createCustomer,
  getCustomerById,
  updateCustomer,
} from '../../db/repositories/customerRepository';
import { findStateByCode } from '../../constants/indianStates';
import {
  normalizeGSTIN,
  validateEmail,
  validateGSTIN,
  validatePhone,
} from '../../utils/validators';
import { lookupGstinDetails } from '../../services/gstLookupService';
import { MainStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<MainStackParamList, 'CustomerForm'>;

export const CustomerFormScreen: React.FC<Props> = ({ navigation, route }) => {
  const { theme } = useTheme();
  const { activeBusiness, notifyDataChanged } = useApp();
  const c = theme.colors;
  const customerId = route.params?.customerId;

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [stateName, setStateName] = useState(
    activeBusiness?.state || 'Maharashtra'
  );
  const [stateCode, setStateCode] = useState(
    activeBusiness?.stateCode || '27'
  );
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    navigation.setOptions({
      title: customerId ? 'Edit Customer' : 'Add Customer',
    });
    if (customerId && activeBusiness) {
      getCustomerById(activeBusiness.id, customerId).then((cust) => {
        if (cust) {
          setName(cust.name);
          setPhone(cust.phone);
          setGstin(cust.gstin);
          setBillingAddress(cust.billingAddress);
          setStateName(cust.state);
          setStateCode(cust.stateCode);
          setEmail(cust.email);
        }
      });
    }
  }, [customerId, activeBusiness, navigation]);

  const handleGstinChange = async (val: string) => {
    const clean = normalizeGSTIN(val);
    setGstin(clean);
    if (clean.length >= 2) {
      const matched = findStateByCode(clean.slice(0, 2));
      if (matched) {
        setStateName(matched.name);
        setStateCode(matched.code);
      }
    }
    if (clean.length === 15) {
      try {
        const info = await lookupGstinDetails(clean, activeBusiness?.id);
        if (info.companyName && !name.trim()) setName(info.companyName);
        if (info.address && !billingAddress.trim()) setBillingAddress(info.address);
        if (info.stateName && info.stateCode) {
          setStateName(info.stateName);
          setStateCode(info.stateCode);
        }
      } catch {
        // validation handled on save
      }
    }
  };

  const handleSave = async () => {
    if (!activeBusiness) return;
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = 'Customer name is required.';

    const phoneCheck = validatePhone(phone, false);
    if (!phoneCheck.valid) nextErrors.phone = phoneCheck.error!;

    const gstCheck = validateGSTIN(gstin, false);
    if (!gstCheck.valid) nextErrors.gstin = gstCheck.error!;

    const emailCheck = validateEmail(email, false);
    if (!emailCheck.valid) nextErrors.email = emailCheck.error!;

    if (!stateName || !stateCode) nextErrors.state = 'Select customer state.';

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setLoading(true);
    try {
      const payload = {
        name,
        phone: phoneCheck.normalized ?? phone.trim(),
        gstin: normalizeGSTIN(gstin),
        billingAddress,
        state: stateName,
        stateCode,
        email,
      };
      if (customerId) {
        await updateCustomer(activeBusiness.id, customerId, payload);
      } else {
        await createCustomer(activeBusiness.id, payload);
      }
      notifyDataChanged();
      navigation.goBack();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save customer.');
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
            label="Customer / Party Name"
            required
            value={name}
            onChangeText={setName}
            placeholder="e.g. Verma Hardware Store"
            error={errors.name}
          />
          <AppInput
            label="Mobile Number (Optional)"
            value={phone}
            onChangeText={setPhone}
            placeholder="10-digit phone number (optional)"
            keyboardType="phone-pad"
            maxLength={13}
            error={errors.phone}
          />
          <AppInput
            label="Customer GSTIN (Optional)"
            value={gstin}
            onChangeText={handleGstinChange}
            placeholder="e.g. 27ABCDE1234F1Z5"
            autoCapitalize="characters"
            maxLength={15}
            helper="Optional for B2C customers. Auto-fills state for B2B GSTIN."
            error={errors.gstin}
          />
          <StatePickerField
            label="State & Place of Supply"
            required
            selectedState={stateName}
            selectedCode={stateCode}
            onSelect={(s) => {
              setStateName(s.name);
              setStateCode(s.code);
            }}
            error={errors.state}
          />
          <AddressAutocompleteField
            label="Billing Address"
            value={billingAddress}
            onChangeText={setBillingAddress}
            onSelectSuggestion={(addr, matchedState) => {
              setBillingAddress(addr);
              if (matchedState) {
                setStateName(matchedState.name);
                setStateCode(matchedState.code);
              }
            }}
            placeholder="Search street, area, city, or PIN..."
          />
          <AppInput
            label="Email (Optional)"
            value={email}
            onChangeText={setEmail}
            placeholder="customer@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            error={errors.email}
          />
        </AppCard>

        <View style={{ marginTop: 4 }}>
          <AppButton
            title={customerId ? 'Update Customer' : 'Save Customer'}
            icon="checkmark-circle-outline"
            variant="accent"
            loading={loading}
            onPress={handleSave}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  scroll: { padding: 14, paddingBottom: 32 },
});
