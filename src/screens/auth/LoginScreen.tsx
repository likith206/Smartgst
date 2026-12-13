import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useTheme } from '../../context/ThemeContext';
import { useApp } from '../../context/AppContext';
import { AppButton, AppCard, AppInput } from '../../components/CommonUI';
import { loginUser } from '../../db/repositories/authRepository';
import { isSupabaseConfigured } from '../../services/supabaseClient';
import { validateEmail } from '../../utils/validators';
import { AuthStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<AuthStackParamList, 'Login'>;

export const LoginScreen: React.FC<Props> = ({ navigation }) => {
  const { theme, colorMode, toggleTheme } = useTheme();
  const { setSessionUser } = useApp();
  const c = theme.colors;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const cloudEnabled = isSupabaseConfigured();

  const handleLogin = async () => {
    setError('');
    const emailCheck = validateEmail(email, true);
    if (!emailCheck.valid) {
      setError(emailCheck.error || 'Invalid email');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    try {
      const user = await loginUser(email, password);
      await setSessionUser(user);
    } catch (err: any) {
      if (!cloudEnabled && err?.message === 'Invalid email or password.') {
        setError(
          'Invalid email or password on this device. (Offline-only mode is active—accounts do not sync across phones.)'
        );
      } else {
        setError(err?.message || 'Unable to sign in. Check your credentials.');
      }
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
          <View style={styles.topRow}>
            <View style={styles.brandRow}>
              <View style={[styles.logoBox, { backgroundColor: c.primary }]}>
                <Ionicons name="receipt-outline" size={26} color="#FFFFFF" />
              </View>
              <View>
                <Text style={[styles.appName, { color: c.primary }]}>
                  SmartGST
                </Text>
                <Text style={[styles.tagline, { color: c.textSecondary }]}>
                  GST Billing & Invoice Manager
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={toggleTheme}
              style={[styles.themeBtn, { borderColor: c.border, backgroundColor: c.surface }]}
            >
              <Ionicons
                name={colorMode === 'dark' ? 'sunny-outline' : 'moon-outline'}
                size={20}
                color={c.text}
              />
            </TouchableOpacity>
          </View>

          <AppCard style={styles.card}>
            <Text style={[styles.heading, { color: c.text }]}>
              Sign in to your business
            </Text>
            <Text style={[styles.sub, { color: c.textSecondary }]}>
              Create GST invoices, track payments, and work seamlessly offline.
            </Text>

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
                    ? 'Cloud Multi-Device Sync Active'
                    : 'Offline-Only Device Mode'}
                </Text>
                <Text style={[styles.modeSub, { color: c.textSecondary }]}>
                  {cloudEnabled
                    ? 'Sign in with your registered email & password to sync your business and bills on this phone.'
                    : 'Cloud sync is not configured in this build. Accounts stay on this phone only and cannot sync across devices.'}
                </Text>
              </View>
            </View>

            {error ? (
              <View style={[styles.errBox, { backgroundColor: c.dangerBg }]}>
                <Ionicons name="alert-circle" size={18} color={c.danger} />
                <Text style={[styles.errText, { color: c.danger }]}>{error}</Text>
              </View>
            ) : null}

            <AppInput
              label="Email Address"
              required
              value={email}
              onChangeText={setEmail}
              placeholder="owner@yourshop.in"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <View>
              <AppInput
                label="Password"
                required
                value={password}
                onChangeText={setPassword}
                placeholder="Enter your password"
                secureTextEntry={!showPassword}
              />
              <TouchableOpacity
                onPress={() => setShowPassword((v) => !v)}
                style={styles.eyeBtn}
              >
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={20}
                  color={c.textMuted}
                />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={() => navigation.navigate('ForgotPassword')}
              style={styles.forgotLink}
            >
              <Text style={{ color: c.primary, fontWeight: '600', fontSize: 13.5 }}>
                Forgot Password?
              </Text>
            </TouchableOpacity>

            <AppButton
              title="Login"
              icon="log-in-outline"
              onPress={handleLogin}
              loading={loading}
              variant="primary"
            />
          </AppCard>

          <View style={styles.footer}>
            <Text style={{ color: c.textSecondary, fontSize: 14 }}>
              New to SmartGST?{' '}
            </Text>
            <TouchableOpacity onPress={() => navigation.navigate('Register')}>
              <Text style={{ color: c.accent, fontWeight: '700', fontSize: 14.5 }}>
                Register Business
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flexGrow: 1, padding: 20, justifyContent: 'center' },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 22,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logoBox: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appName: { fontSize: 22, fontWeight: '800' },
  tagline: { fontSize: 12.5 },
  themeBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: { padding: 18 },
  heading: { fontSize: 20, fontWeight: '700', marginBottom: 4 },
  sub: { fontSize: 13.5, marginBottom: 16, lineHeight: 19 },
  errBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 10,
    marginBottom: 12,
    gap: 8,
  },
  modeBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 11,
    borderRadius: 10,
    marginBottom: 14,
    gap: 9,
  },
  modeTitle: { fontSize: 12.5, fontWeight: '700', marginBottom: 2 },
  modeSub: { fontSize: 12, lineHeight: 16.5 },
  errText: { fontSize: 13, fontWeight: '600', flex: 1 },
  eyeBtn: { position: 'absolute', right: 12, top: 36 },
  forgotLink: { alignSelf: 'flex-end', marginBottom: 16, marginTop: -2 },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 18,
  },
});
