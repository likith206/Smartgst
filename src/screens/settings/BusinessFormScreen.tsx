import React, { useEffect, useState } from 'react';
import {
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import {
  AppButton,
  AppCard,
  AppInput,
  StatePickerField,
} from '../../components/CommonUI';
import {
  createBusiness,
  getBusinessById,
  updateBusiness,
} from '../../db/repositories/businessRepository';
import { findStateByCode } from '../../constants/indianStates';
import { lookupGstinDetails } from '../../services/gstLookupService';
import {
  normalizeGSTIN,
  validateEmail,
  validateGSTIN,
  validatePhone,
} from '../../utils/validators';
import { MainStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<MainStackParamList, 'BusinessForm'>;

export const BusinessFormScreen: React.FC<Props> = ({ navigation, route }) => {
  const { theme } = useTheme();
  const { user, refreshBusinessData, switchBusiness } = useApp();
  const c = theme.colors;
  const businessId = route.params?.businessId;

  const [businessName, setBusinessName] = useState('');
  const [ownerName, setOwnerName] = useState(user?.ownerName || '');
  const [gstin, setGstin] = useState('');
  const [address, setAddress] = useState('');
  const [stateName, setStateName] = useState('Maharashtra');
  const [stateCode, setStateCode] = useState('27');
  const [phone, setPhone] = useState(user?.phone || '');
  const [email, setEmail] = useState(user?.email || '');
  const [invoicePrefix, setInvoicePrefix] = useState('INV');
  const [logoUri, setLogoUri] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    navigation.setOptions({
      title: businessId ? 'Edit Business Profile' : 'Add Business Profile',
    });
    if (businessId && user) {
      getBusinessById(businessId, user.id).then((b) => {
        if (b) {
          setBusinessName(b.businessName);
          setOwnerName(b.ownerName);
          setGstin(b.gstin);
          setAddress(b.address);
          setStateName(b.state);
          setStateCode(b.stateCode);
          setPhone(b.phone);
          setEmail(b.email);
          setInvoicePrefix(b.invoicePrefix);
          setLogoUri(b.logoUri);
        }
      });
    }
  }, [businessId, user, navigation]);

  const pickLogo = async (camera: boolean) => {
    const perm = camera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Required', 'Allow access to upload business logo.');
      return;
    }
    const res = camera
      ? await ImagePicker.launchCameraAsync({ allowsEditing: true, aspect: [1, 1], quality: 0.7 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
    if (!res.canceled && res.assets[0]?.uri) {
      setLogoUri(res.assets[0].uri);
    }
  };

  const handleSave = async () => {
    if (!user) return;
    if (!businessName.trim() || !address.trim()) {
      Alert.alert('Validation', 'Business name and address are required.');
      return;
    }
    const gstCheck = validateGSTIN(gstin, false);
    if (!gstCheck.valid) {
      Alert.alert('Invalid GSTIN', gstCheck.error);
      return;
    }
    const phoneCheck = validatePhone(phone, true);
    if (!phoneCheck.valid) {
      Alert.alert('Invalid Phone', phoneCheck.error);
      return;
    }
    const emailCheck = validateEmail(email, false);
    if (!emailCheck.valid) {
      Alert.alert('Invalid Email', emailCheck.error);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        businessName,
        ownerName,
        gstin,
        address,
        state: stateName,
        stateCode,
        phone: phoneCheck.normalized || phone,
        email,
        logoUri,
        invoicePrefix: invoicePrefix || 'INV',
      };
      if (businessId) {
        await updateBusiness(user.id, businessId, payload);
        await refreshBusinessData();
      } else {
        const created = await createBusiness(user.id, payload);
        await switchBusiness(created.id);
      }
      navigation.goBack();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save business profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={styles.scroll}
    >
      <AppCard>
        <AppInput
          label="Business Name"
          required
          value={businessName}
          onChangeText={setBusinessName}
        />
        <AppInput
          label="Owner Name"
          required
          value={ownerName}
          onChangeText={setOwnerName}
        />
        <AppInput
          label="GSTIN"
          value={gstin}
          onChangeText={async (t) => {
            const clean = normalizeGSTIN(t);
            setGstin(clean);
            if (clean.length >= 2) {
              const st = findStateByCode(clean.slice(0, 2));
              if (st) {
                setStateName(st.name);
                setStateCode(st.code);
              }
            }
            if (clean.length === 15) {
              try {
                const info = await lookupGstinDetails(clean);
                if (info.companyName && !businessName.trim()) {
                  setBusinessName(info.companyName);
                }
                if (info.address && !address.trim()) {
                  setAddress(info.address);
                }
                if (info.stateName && info.stateCode) {
                  setStateName(info.stateName);
                  setStateCode(info.stateCode);
                }
              } catch {
                // Fallback silently to manual entry
              }
            }
          }}
          autoCapitalize="characters"
          maxLength={15}
        />
        <AppInput
          label="Business Address"
          required
          value={address}
          onChangeText={setAddress}
          multiline
        />
        <StatePickerField
          label="State & Code"
          required
          selectedState={stateName}
          selectedCode={stateCode}
          onSelect={(s) => {
            setStateName(s.name);
            setStateCode(s.code);
          }}
        />
        <AppInput
          label="Phone"
          required
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
        />
        <AppInput
          label="Email"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
        />
        <AppInput
          label="Invoice Prefix"
          required
          value={invoicePrefix}
          onChangeText={(t) => setInvoicePrefix(t.toUpperCase())}
        />

        <Text style={{ color: c.textSecondary, fontWeight: '600', marginBottom: 8 }}>
          Business Logo
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {logoUri ? (
            <Image source={{ uri: logoUri }} style={styles.logo} />
          ) : null}
          <View style={{ flex: 1, gap: 8 }}>
            <AppButton
              title="Upload Logo"
              icon="images-outline"
              variant="outline"
              compact
              onPress={() => pickLogo(false)}
            />
            <AppButton
              title="Camera"
              icon="camera-outline"
              variant="outline"
              compact
              onPress={() => pickLogo(true)}
            />
          </View>
        </View>
      </AppCard>

      <AppButton
        title="Save Business Profile"
        variant="accent"
        loading={saving}
        onPress={handleSave}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: { padding: 14, paddingBottom: 32 },
  logo: { width: 70, height: 70, borderRadius: 10 },
});
