import React, { useState } from 'react';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import {
  AppButton,
  AppCard,
  AppInput,
  StatePickerField,
} from '../../components/CommonUI';
import { findStateByCode } from '../../constants/indianStates';
import {
  normalizeGSTIN,
  validateEmail,
  validateGSTIN,
  validatePhone,
} from '../../utils/validators';
import { registerUserAndBusiness } from '../../db/repositories/authRepository';
import { isSupabaseConfigured } from '../../services/supabaseClient';
import { lookupGstinDetails } from '../../services/gstLookupService';
import { AuthStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<AuthStackParamList, 'Register'>;

export const RegisterScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useTheme();
  const { setSessionUser } = useApp();
  const c = theme.colors;

  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryPin, setRecoveryPin] = useState('');

  const [businessName, setBusinessName] = useState('');
  const [gstin, setGstin] = useState('');
  const [address, setAddress] = useState('');
  const [stateName, setStateName] = useState('Maharashtra');
  const [stateCode, setStateCode] = useState('27');
  const [invoicePrefix, setInvoicePrefix] = useState('INV');
  const [logoUri, setLogoUri] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const cloudEnabled = isSupabaseConfigured();

  const handleGstinChange = async (val: string) => {
    const clean = normalizeGSTIN(val);
    setGstin(clean);
    if (clean.length >= 2) {
      const code = clean.slice(0, 2);
      const matched = findStateByCode(code);
      if (matched) {
        setStateName(matched.name);
        setStateCode(matched.code);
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
  };

  const pickLogo = async (useCamera: boolean) => {
    try {
      const perm = useCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!perm.granted) {
        Alert.alert(
          'Permission Required',
          'Please allow camera or photo access to upload your business logo.'
        );
        return;
      }

      const result = useCamera
        ? await ImagePicker.launchCameraAsync({
            allowsEditing: true,
            aspect: [1, 1],
            quality: 0.7,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsEditing: true,
            aspect: [1, 1],
            quality: 0.7,
          });

      if (!result.canceled && result.assets[0]?.uri) {
        setLogoUri(result.assets[0].uri);
      }
    } catch {
      Alert.alert('Error', 'Could not select image.');
    }
  };

  const handleRegister = async () => {
    const nextErrors: Record<string, string> = {};
    if (!ownerName.trim()) nextErrors.ownerName = 'Owner name is required.';
    if (!businessName.trim())
      nextErrors.businessName = 'Business name is required.';
    if (!address.trim()) nextErrors.address = 'Business address is required.';
    if (!stateName || !stateCode)
      nextErrors.state = 'Please select business state.';

    const emailCheck = validateEmail(email, true);
    if (!emailCheck.valid) nextErrors.email = emailCheck.error!;

    const phoneCheck = validatePhone(phone, true);
    if (!phoneCheck.valid) nextErrors.phone = phoneCheck.error!;

    const gstCheck = validateGSTIN(gstin, false);
    if (!gstCheck.valid) nextErrors.gstin = gstCheck.error!;

    if (password.length < 8) {
      nextErrors.password = 'Password must be at least 8 characters.';
    }
    if (recoveryPin.trim().length < 4) {
      nextErrors.recoveryPin = 'Recovery PIN must be at least 4 characters (for offline reset).';
    }
    if (!invoicePrefix.trim()) {
      nextErrors.invoicePrefix = 'Invoice prefix is required (e.g. INV).';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setLoading(true);
    try {
      const { user, business, cloudStatus, cloudMessage } =
        await registerUserAndBusiness({
          email,
          password,
          recoveryPin,
          ownerName,
          phone: phoneCheck.normalized || phone,
          businessName,
          gstin,
          address,
          state: stateName,
          stateCode,
          businessPhone: phoneCheck.normalized || phone,
          businessEmail: email,
          logoUri,
          invoicePrefix,
        });
      await setSessionUser(user, business.id);
      if (cloudStatus === 'email_confirmation_required' && cloudMessage) {
        Alert.alert('Verify Your Email', cloudMessage);
      }
    } catch (err: any) {
      Alert.alert(
        'Registration Failed',
        err?.message || 'Could not create business account.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: c.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.headerRow}>
            <TouchableOpacity
              onPress={() => navigation.goBack()}
              style={styles.backBtn}
            >
              <Ionicons name="arrow-back" size={24} color={c.text} />
            </TouchableOpacity>
            <View>
              <Text style={[styles.title, { color: c.text }]}>
                Business Registration
              </Text>
              <Text style={{ color: c.textSecondary, fontSize: 13 }}>
                Setup your GST billing profile in 1 minute
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.modeBanner,
              { backgroundColor: cloudEnabled ? c.successBg : c.warningBg },
            ]}
          >
            <Ionicons
              name={cloudEnabled ? 'cloud-done-outline' : 'phone-portrait-outline'}
              size={18}
              color={cloudEnabled ? c.success : c.warning}
            />
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.modeTitle,
                  { color: cloudEnabled ? c.success : c.warning },
                ]}
              >
                {cloudEnabled
                  ? 'Cloud Account & Multi-Device Sync'
                  : 'Offline-Only Device Account'}
              </Text>
              <Text style={[styles.modeSub, { color: c.textSecondary }]}>
                {cloudEnabled
                  ? 'Your account and business profile sync to the cloud so you can sign in on other devices.'
                  : 'Cloud sync is not configured in this build. Your account and bills will be stored on this device only.'}
              </Text>
            </View>
          </View>

          <AppCard>
            <Text style={[styles.secTitle, { color: c.primary }]}>
              1. Owner & Login Details
            </Text>
            <AppInput
              label="Owner Name"
              required
              value={ownerName}
              onChangeText={setOwnerName}
              placeholder="e.g. Rajesh Sharma"
              error={errors.ownerName}
            />
            <AppInput
              label="Phone Number"
              required
              value={phone}
              onChangeText={setPhone}
              placeholder="10-digit mobile number"
              keyboardType="phone-pad"
              maxLength={13}
              error={errors.phone}
            />
            <AppInput
              label="Email Address"
              required
              value={email}
              onChangeText={setEmail}
              placeholder="shop@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              error={errors.email}
            />
            <AppInput
              label="Password"
              required
              value={password}
              onChangeText={setPassword}
              placeholder="Minimum 8 characters"
              secureTextEntry
              error={errors.password}
            />
            <AppInput
              label="Offline Recovery PIN"
              required
              value={recoveryPin}
              onChangeText={setRecoveryPin}
              placeholder="4 to 8 digit PIN for offline password reset"
              keyboardType="number-pad"
              maxLength={12}
              secureTextEntry
              error={errors.recoveryPin}
            />
          </AppCard>

          <AppCard>
            <Text style={[styles.secTitle, { color: c.primary }]}>
              2. Business & GST Profile
            </Text>
            <AppInput
              label="Business / Shop Name"
              required
              value={businessName}
              onChangeText={setBusinessName}
              placeholder="e.g. Shree Ganesh Traders"
              error={errors.businessName}
            />
            <AppInput
              label="GSTIN (Optional for Unregistered)"
              value={gstin}
              onChangeText={handleGstinChange}
              placeholder="e.g. 27ABCDE1234F1Z5"
              autoCapitalize="characters"
              maxLength={15}
              helper="Entering GSTIN auto-detects your State & State Code."
              error={errors.gstin}
            />
            <AppInput
              label="Business Address"
              required
              value={address}
              onChangeText={setAddress}
              placeholder="Shop No, Street, City, PIN"
              multiline
              error={errors.address}
            />
            <StatePickerField
              label="Business State & Code"
              required
              selectedState={stateName}
              selectedCode={stateCode}
              onSelect={(s) => {
                setStateName(s.name);
                setStateCode(s.code);
              }}
              error={errors.state}
            />
            <AppInput
              label="Default Invoice Prefix"
              required
              value={invoicePrefix}
              onChangeText={(t) => setInvoicePrefix(t.toUpperCase())}
              placeholder="e.g. INV or SGT"
              maxLength={10}
              helper="Invoices will be numbered like INV-0001, INV-0002..."
              error={errors.invoicePrefix}
            />

            <Text style={[styles.logoLabel, { color: c.textSecondary }]}>
              Business Logo (Optional)
            </Text>
            <View style={styles.logoRow}>
              {logoUri ? (
                <Image source={{ uri: logoUri }} style={styles.logoPreview} />
              ) : (
                <View
                  style={[
                    styles.logoPlaceholder,
                    { backgroundColor: c.surfaceAlt, borderColor: c.border },
                  ]}
                >
                  <Ionicons name="image-outline" size={26} color={c.textMuted} />
                </View>
              )}
              <View style={{ flex: 1, gap: 8 }}>
                <AppButton
                  title="Choose from Gallery"
                  icon="images-outline"
                  variant="outline"
                  compact
                  onPress={() => pickLogo(false)}
                />
                <AppButton
                  title="Take Photo"
                  icon="camera-outline"
                  variant="outline"
                  compact
                  onPress={() => pickLogo(true)}
                />
              </View>
            </View>
          </AppCard>

          <AppButton
            title="Create Business Account"
            icon="checkmark-circle-outline"
            variant="accent"
            loading={loading}
            onPress={handleRegister}
            style={{ marginBottom: 30 }}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 16 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  backBtn: { padding: 4 },
  title: { fontSize: 20, fontWeight: '800' },
  modeBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 12,
    borderRadius: 12,
    marginBottom: 14,
    gap: 10,
  },
  modeTitle: { fontSize: 13, fontWeight: '700', marginBottom: 2 },
  modeSub: { fontSize: 12, lineHeight: 16.5 },
  secTitle: { fontSize: 15, fontWeight: '700', marginBottom: 12 },
  logoLabel: { fontSize: 13, fontWeight: '600', marginBottom: 8 },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 8,
  },
  logoPreview: { width: 78, height: 78, borderRadius: 12 },
  logoPlaceholder: {
    width: 78,
    height: 78,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
